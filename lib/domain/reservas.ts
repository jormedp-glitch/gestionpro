// lib/domain/reservas.ts
//
// Núcleo GENÉRICO de reservas online (peluquería y profe). Lo que cambia por
// rubro es SOLO configuración (CONFIG_RESERVAS): pasos del wizard, si pide
// profesional, si usa puestos, servicios, fuentes de bloqueo y etiquetas.
// Dominio puro y determinista: sin Next ni Supabase.
//
// REGLA DE PARIDAD SQL: docs/ronda10-sql.md (reserva_evaluar_slot,
// reserva_recurso_bloqueado, disponibilidad_reservas, crear_reserva_online,
// cancelar_reserva_online) replica EXACTAMENTE estas reglas: duración 60 por
// defecto, ignora estado='cancelado', un turno legacy con profesional_id null
// bloquea a todos, un puesto solo se consume si el servicio tiene puesto_tipo
// y hay puestos activos, y las clases grupales activas bloquean por todos sus
// días (dias_semana con fallback a dia_semana). SI CAMBIA UNA, CAMBIA LA OTRA.
//
// Toda comparación de fecha/hora (anticipación, ventana máxima, cancelación)
// se hace en hora de Tucumán (America/Argentina/Tucuman), nunca con la hora
// del servidor (UTC). En SQL: `now() at time zone 'America/Argentina/Tucuman'`.

import { diaDeSemana, diasEntreFechas } from "./agenda";
import { diasDeClase } from "./clases";
import {
  esDiaCerrado,
  FRANJA_DEFAULT,
  horasDisponibles,
  type Horarios,
} from "./horarios";
import {
  primerPuestoLibreDeTipo,
  type TipoPuesto,
  type TurnoConPuesto,
} from "./puestos";
import {
  fechaConChoque,
  minutosDeHora,
  profesionalLibre,
  seSolapanHorarios,
} from "./turnos";

// ---------------------------------------------------------------------------
// Constantes del motor (espejo de las constantes del SQL)
// ---------------------------------------------------------------------------

/** Zona horaria de todas las comparaciones del motor de reservas. */
export const ZONA_HORARIA_RESERVAS = "America/Argentina/Tucuman";

/** Anticipación mínima para reservar (2 horas). */
export const ANTICIPACION_MINIMA_MIN = 120;

/** Máximo de días a futuro que se puede reservar (30 días). */
export const DIAS_MAXIMOS_RESERVA = 30;

/** Anticipación mínima para que el cliente cancele desde "Tu turno". */
export const HORAS_MIN_CANCELACION = 3;

/** Tope de turnos futuros activos por teléfono dentro del negocio. */
export const MAX_TURNOS_FUTUROS_POR_TELEFONO = 3;

/** Tope de reservas online creadas por negocio en la última hora. */
export const MAX_RESERVAS_ONLINE_POR_HORA = 20;

/** Largo mínimo y máximo del nombre del cliente en una reserva online. */
export const NOMBRE_RESERVA_MIN = 2;
export const NOMBRE_RESERVA_MAX = 80;

// ---------------------------------------------------------------------------
// Configuración por rubro (la ÚNICA parte que cambia entre peluquería y profe)
// ---------------------------------------------------------------------------

export const PASOS_RESERVA = [
  "servicio",
  "profesional",
  "dia_hora",
  "datos",
] as const;

export type PasoReserva = (typeof PASOS_RESERVA)[number];

/** Fuentes de bloqueo componibles: cada rubro activa las que necesita. */
export interface FuentesBloqueoReserva {
  horarios: boolean;
  turnos: boolean;
  puestos: boolean;
  clases: boolean;
}

export interface ConfigReservasRubro {
  /** Pasos que muestra el wizard, en orden. */
  pasos: readonly PasoReserva[];
  /** Si el wizard pide elegir profesional (peluquería sí, profe no). */
  pideProfesional: boolean;
  /** Si el paso de profesional ofrece "Me da igual" (lo asigna el servidor). */
  permiteMeDaIgual: boolean;
  /** Si el rubro usa puestos físicos (silla/lavatorio). */
  usaPuestos: boolean;
  /** Si el rubro usa el catálogo `servicios` (ronda 10: también profe). */
  usaServicios: boolean;
  /** Fuentes de bloqueo que este rubro evalúa en la disponibilidad. */
  bloqueos: FuentesBloqueoReserva;
  /** Título del paso 1 (profe: "Tipo de sesión"; peluquería: "Servicio"). */
  etiquetaServicio: string;
  /** Etiqueta singular/plural del recurso reservable (texto de UI). */
  etiquetaRecurso: string;
  etiquetaRecursoPlural: string;
  /** Anticipación mínima en minutos. */
  anticipacionMin: number;
  /** Días máximos a futuro. */
  diasMax: number;
  /** Si la reserva queda confirmada sin aprobación del negocio. */
  confirmacionAutomatica: boolean;
  /** Topes antiabuso (espejo de los del SQL). */
  maxTurnosFuturosPorTelefono: number;
  maxReservasOnlinePorHora: number;
  /** Anticipación mínima de cancelación del cliente, en horas. */
  horasMinCancelacion: number;
}

/** Rubros que tienen reservas online. Taller NO aplica (sin /reservar). */
export type RubroConReservas = "peluqueria" | "profesor";

export const CONFIG_RESERVAS: Record<RubroConReservas, ConfigReservasRubro> = {
  peluqueria: {
    pasos: ["servicio", "profesional", "dia_hora", "datos"],
    pideProfesional: true,
    permiteMeDaIgual: true,
    usaPuestos: true,
    usaServicios: true,
    bloqueos: { horarios: true, turnos: true, puestos: true, clases: false },
    etiquetaServicio: "Servicio",
    etiquetaRecurso: "Estilista",
    etiquetaRecursoPlural: "Estilistas",
    anticipacionMin: ANTICIPACION_MINIMA_MIN,
    diasMax: DIAS_MAXIMOS_RESERVA,
    confirmacionAutomatica: true,
    maxTurnosFuturosPorTelefono: MAX_TURNOS_FUTUROS_POR_TELEFONO,
    maxReservasOnlinePorHora: MAX_RESERVAS_ONLINE_POR_HORA,
    horasMinCancelacion: HORAS_MIN_CANCELACION,
  },
  profesor: {
    pasos: ["servicio", "dia_hora", "datos"],
    pideProfesional: false,
    permiteMeDaIgual: false,
    usaPuestos: false,
    usaServicios: true,
    bloqueos: { horarios: true, turnos: true, puestos: false, clases: true },
    etiquetaServicio: "Tipo de sesión",
    etiquetaRecurso: "Profe",
    etiquetaRecursoPlural: "Profes",
    anticipacionMin: ANTICIPACION_MINIMA_MIN,
    diasMax: DIAS_MAXIMOS_RESERVA,
    confirmacionAutomatica: true,
    maxTurnosFuturosPorTelefono: MAX_TURNOS_FUTUROS_POR_TELEFONO,
    maxReservasOnlinePorHora: MAX_RESERVAS_ONLINE_POR_HORA,
    horasMinCancelacion: HORAS_MIN_CANCELACION,
  },
};

/** Config del rubro o null si el rubro no tiene reservas online (taller, etc.). */
export function configReservas(rubro: string): ConfigReservasRubro | null {
  return (
    (CONFIG_RESERVAS as Record<string, ConfigReservasRubro | undefined>)[
      rubro
    ] ?? null
  );
}

export function esRubroConReservas(rubro: string): rubro is RubroConReservas {
  return configReservas(rubro) !== null;
}

/**
 * Flag genérico "este rubro usa el catálogo de servicios" (ronda 10: se
 * habilita también para profe, donde el servicio es el tipo de sesión).
 */
const RUBROS_CON_SERVICIOS = [
  "peluqueria",
  "servicio_tecnico",
  "profesor",
] as const;

export function rubroUsaServicios(rubro: string): boolean {
  return (RUBROS_CON_SERVICIOS as readonly string[]).includes(rubro);
}

// ---------------------------------------------------------------------------
// Interruptor "Reservas online" + habilitación en Config
// ---------------------------------------------------------------------------

export type MotivoNoHabilitable =
  "rubro_no_habilitado" | "sin_horarios" | "sin_servicios";

export type ResultadoHabilitacionReservas =
  { ok: true } | { ok: false; motivo: MotivoNoHabilitable; mensaje: string };

/**
 * Valida si el negocio puede encender "Reservas online": solo rubros con
 * reservas, con horarios de atención configurados y al menos un servicio
 * activo. El mensaje explica el motivo para mostrar en Config.
 */
export function puedeActivarReservasOnline(entrada: {
  rubro: string;
  horarios: Horarios | null | undefined;
  serviciosActivos: number;
}): ResultadoHabilitacionReservas {
  if (!esRubroConReservas(entrada.rubro)) {
    return {
      ok: false,
      motivo: "rubro_no_habilitado",
      mensaje:
        "Las reservas online están disponibles solo para peluquería y profe.",
    };
  }
  if (!entrada.horarios) {
    return {
      ok: false,
      motivo: "sin_horarios",
      mensaje:
        "Configurá los horarios de atención antes de activar las reservas online.",
    };
  }
  if (!(Number(entrada.serviciosActivos) > 0)) {
    return {
      ok: false,
      motivo: "sin_servicios",
      mensaje:
        "Cargá al menos un servicio activo antes de activar las reservas online.",
    };
  }
  return { ok: true };
}

/**
 * Lee `negocios.config.reservas_online` (apagado por defecto). Solo un
 * booleano JSON real (`true`) enciende el interruptor: la action de Config
 * debe guardar `true`/`false`, NUNCA texto (`"true"`). Espejo SQL:
 * `coalesce((config -> 'reservas_online') = 'true'::jsonb, false)`.
 */
export function reservasOnlineActivas(config: unknown): boolean {
  if (!config || typeof config !== "object") return false;
  return (config as { reservas_online?: unknown }).reservas_online === true;
}

/**
 * Lee `negocios.config.reservas_vistas_hasta` (timestamp ISO del último visto
 * del contador "Reservas nuevas"). Null si no existe o es inválido.
 */
export function reservasVistasHasta(config: unknown): string | null {
  if (!config || typeof config !== "object") return null;
  const valor = (config as { reservas_vistas_hasta?: unknown })
    .reservas_vistas_hasta;
  if (typeof valor !== "string" || !valor.trim()) return null;
  return Number.isFinite(Date.parse(valor)) ? valor : null;
}

// ---------------------------------------------------------------------------
// Tiempo en hora de Tucumán
// ---------------------------------------------------------------------------

export interface FechaHoraTucuman {
  /** Fecha local YYYY-MM-DD. */
  fecha: string;
  /** Hora local HH:MM. */
  hora: string;
  /** Minutos desde las 00:00 locales. */
  minutos: number;
}

/**
 * Fecha/hora local en America/Argentina/Tucuman para un instante dado.
 * `ahora` es inyectable para tests deterministas (nunca Date.now() interno).
 */
export function fechaHoraTucuman(ahora: Date = new Date()): FechaHoraTucuman {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: ZONA_HORARIA_RESERVAS,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const get = (tipo: string) =>
    partes.find((parte) => parte.type === tipo)?.value ?? "";
  const anio = get("year");
  const mes = get("month");
  const dia = get("day");
  const hh = get("hour").padStart(2, "0");
  const mm = get("minute").padStart(2, "0");
  const fecha = `${anio}-${mes}-${dia}`;
  const hora = `${hh}:${mm}`;
  return { fecha, hora, minutos: Number(hh) * 60 + Number(mm) };
}

/** Minutos entre `ahora` (instante) y la fecha/hora local del turno. */
function minutosHastaTurno(
  fecha: string,
  hora: string,
  ahora: Date,
): number | null {
  if (diaDeSemana(fecha) === null) return null;
  const minutosHora = minutosDeHora(hora);
  if (minutosHora === null) return null;
  const local = fechaHoraTucuman(ahora);
  const dias = diasEntreFechas(local.fecha, fecha);
  return dias * 1440 + minutosHora - local.minutos;
}

export type MotivoVentanaReserva = "anticipacion" | "fuera_de_rango";

export type ResultadoVentanaReserva =
  { ok: true } | { ok: false; motivo: MotivoVentanaReserva };

/**
 * Ventana de reserva: fecha dentro de [hoy, hoy + diasMax] en Tucumán y
 * arranque a >= ahora + anticipacionMin. Espejo en SQL: `p_fecha` contra
 * `(now() at time zone 'America/Argentina/Tucuman')::date` y
 * `(p_fecha + p_hora)` contra `v_ahora + interval '2 hours'`.
 */
export function reservaDentroDeVentana(
  fecha: string,
  hora: string,
  ahora: Date,
  anticipacionMin: number = ANTICIPACION_MINIMA_MIN,
  diasMax: number = DIAS_MAXIMOS_RESERVA,
): ResultadoVentanaReserva {
  const diffMin = minutosHastaTurno(fecha, hora, ahora);
  if (diffMin === null) return { ok: false, motivo: "fuera_de_rango" };
  const local = fechaHoraTucuman(ahora);
  const diffDias = diasEntreFechas(local.fecha, fecha);
  if (diffDias < 0 || diffDias > diasMax) {
    return { ok: false, motivo: "fuera_de_rango" };
  }
  if (diffMin < anticipacionMin) {
    return { ok: false, motivo: "anticipacion" };
  }
  return { ok: true };
}

/**
 * True si el cliente puede cancelar desde "Tu turno": al menos
 * `horasMin` horas antes del inicio, en hora de Tucumán. Vale para cualquier
 * turno con token (online o manual). Espejo SQL: `cancelar_reserva_online`.
 */
export function puedeCancelarReserva(
  fecha: string,
  hora: string,
  ahora: Date,
  horasMin: number = HORAS_MIN_CANCELACION,
): boolean {
  const diffMin = minutosHastaTurno(fecha, hora, ahora);
  if (diffMin === null) return false;
  return diffMin >= horasMin * 60;
}

// ---------------------------------------------------------------------------
// Validaciones de datos del cliente (antiabuso)
// ---------------------------------------------------------------------------

export type ResultadoTelefonoReserva =
  | { ok: true; nacional: string; normalizado: string }
  | { ok: false; motivo: "telefono_invalido" };

/**
 * Normaliza y valida un teléfono argentino: queda el número nacional de 10
 * dígitos. Recortes en orden: 54 (país), 0 inicial (trunk), prefijo "15"
 * (área de 3 dígitos = dígitos 4-5 de 12; área de 4 = dígitos 5-6 de 12) y
 * 9 móvil inicial (11 dígitos). `normalizado` = "54" + nacional.
 * Espejo SQL en `crear_reserva_online` (regexp_replace + recortes).
 */
export function normalizarTelefonoReserva(
  tel: string | null | undefined,
): ResultadoTelefonoReserva {
  let digitos = (tel ?? "").replace(/\D/g, "");
  if (digitos.startsWith("54") && digitos.length > 2) {
    digitos = digitos.slice(2);
  }
  if (digitos.startsWith("0")) digitos = digitos.slice(1);
  if (digitos.length === 12 && digitos.slice(3, 5) === "15") {
    // Área de 3 dígitos: "381 15 5123456" -> "3815123456".
    digitos = digitos.slice(0, 3) + digitos.slice(5);
  } else if (digitos.length === 12 && digitos.slice(4, 6) === "15") {
    // Área de 4 dígitos: "3865 15 123456" -> "3865123456".
    digitos = digitos.slice(0, 4) + digitos.slice(6);
  }
  if (digitos.length === 11 && digitos.startsWith("9")) {
    digitos = digitos.slice(1);
  }
  if (!/^\d{10}$/.test(digitos) || digitos.startsWith("0")) {
    return { ok: false, motivo: "telefono_invalido" };
  }
  return {
    ok: true,
    nacional: digitos,
    normalizado: `54${digitos}`,
  };
}

/**
 * Clave de los últimos 10 dígitos para buscar clientes/turnos existentes del
 * negocio sin importar el formato guardado. Null si el teléfono es inválido.
 */
export function telefonoClave(tel: string | null | undefined): string | null {
  const resultado = normalizarTelefonoReserva(tel);
  return resultado.ok ? resultado.nacional : null;
}

export type ResultadoNombreReserva =
  { ok: true; nombre: string } | { ok: false; motivo: "nombre_invalido" };

/** Valida y recorta el nombre del cliente (2..80 caracteres). */
export function validarNombreReserva(
  nombre: string | null | undefined,
): ResultadoNombreReserva {
  const limpio = (nombre ?? "").trim();
  if (
    limpio.length < NOMBRE_RESERVA_MIN ||
    limpio.length > NOMBRE_RESERVA_MAX
  ) {
    return { ok: false, motivo: "nombre_invalido" };
  }
  return { ok: true, nombre: limpio };
}

/** Honeypot oculto del formulario: si llegó con contenido, es un bot. */
export function honeypotLleno(valor: unknown): boolean {
  return typeof valor === "string" && valor.trim().length > 0;
}

export type MotivoRechazoReserva =
  | "apagada"
  | "no_disponible"
  | "ocupado"
  | "fuera_de_horario"
  | "anticipacion"
  | "fuera_de_rango"
  | "demasiadas"
  | "tope_telefono"
  | "bloqueado"
  | "datos_invalidos"
  | "no_cancelable"
  | "muy_tarde";

const MENSAJES_RECHAZO_RESERVA: Record<MotivoRechazoReserva, string> = {
  apagada: "Este negocio todavía no recibe reservas online.",
  no_disponible: "Este negocio todavía no recibe reservas online.",
  ocupado: "Ese horario se acaba de ocupar, elegí otro.",
  fuera_de_horario: "Ese horario está fuera del horario de atención.",
  anticipacion: "Elegí un horario con al menos 2 horas de anticipación.",
  fuera_de_rango: "Elegí una fecha dentro de los próximos 30 días.",
  demasiadas: "Probá de nuevo en un rato.",
  tope_telefono:
    "Ya hay 3 turnos a futuro con ese teléfono. Si necesitás otro, escribile al negocio.",
  // Ronda 12: el negocio bloqueó ese teléfono. Mensaje genérico a propósito:
  // nunca se revela que está bloqueado.
  bloqueado: "No pudimos tomar esa reserva. Escribile al negocio por WhatsApp.",
  datos_invalidos:
    "Revisá el nombre y el teléfono (sin 0 ni 15, ej: 3815123456).",
  no_cancelable: "Este turno ya no se puede cancelar.",
  muy_tarde:
    "Ya no se puede cancelar online: faltan menos de 3 horas. Escribile al negocio.",
};

/** Mensaje único para cada motivo de rechazo del motor de reservas. */
export function mensajeRechazoReserva(
  motivo: string | null | undefined,
): string {
  if (motivo && motivo in MENSAJES_RECHAZO_RESERVA) {
    return MENSAJES_RECHAZO_RESERVA[motivo as MotivoRechazoReserva];
  }
  return "No se pudo completar la reserva. Probá de nuevo.";
}

// ---------------------------------------------------------------------------
// Disponibilidad genérica (turnos + puestos + clases) — espejo del SQL
// ---------------------------------------------------------------------------

/** Turno existente tal como lo necesitan el cálculo y el SQL. */
export interface TurnoOcupadoReserva extends TurnoConPuesto {
  id?: string;
  fecha: string;
  hora: string;
  duracion?: number | null;
  estado?: string | null;
  profesional_id?: string | null;
  puesto_id?: string | null;
}

/** Clase grupal: bloquea por todos sus días mientras esté activa. */
export interface ClaseReserva {
  activo?: boolean | null;
  dia_semana: number;
  dias_semana?: readonly number[] | null;
  hora: string;
  duracion_min: number;
  profesional_id?: string | null;
}

/** Puesto físico activo del negocio. */
export interface PuestoReserva {
  id: string;
  tipo: TipoPuesto;
  activo?: boolean;
  nombre?: string;
}

/** Recurso reservable: un profesional activo (o el negocio si no hay). */
export interface RecursoReserva {
  id: string;
  nombre?: string;
}

export interface ContextoSlotReserva {
  fecha: string;
  hora: string;
  duracionMin?: number | null;
  /** `servicios.puesto_tipo` del servicio elegido (null = no consume puesto). */
  tipoPuesto?: TipoPuesto | null;
  config: ConfigReservasRubro;
  turnos: readonly TurnoOcupadoReserva[];
  clases: readonly ClaseReserva[];
  puestos: readonly PuestoReserva[];
  /** Profesionales activos del negocio, en el orden de asignación (nombre). */
  profesionales: readonly RecursoReserva[];
  /** Profesional elegido; null = "me da igual" / profe sin elección. */
  profesionalId?: string | null;
  excluirTurnoId?: string;
}

export interface ResultadoSlotReserva {
  disponible: boolean;
  motivo?: "ocupado" | "puesto";
  /** Profesional que se asignaría (null si el negocio no tiene equipo). */
  profesionalId: string | null;
  /** Puesto que se reservaría (null si el servicio no consume puesto). */
  puestoId: string | null;
}

/**
 * True si una clase grupal activa bloquea el horario candidato.
 * - Considera TODOS los días de la clase (`dias_semana`, fallback legado
 *   `dia_semana`).
 * - Solape por `[hora, hora + duracion_min)`.
 * - `profesional_id` null bloquea todo el negocio; si tiene profesional,
 *   bloquea solo ese recurso. Sin profesionales activos, el negocio tiene un
 *   único recurso (mismo criterio legacy que `fechaConChoque`).
 */
export function claseBloqueaReserva(
  clase: ClaseReserva,
  fecha: string,
  candidato: { hora: string; duracion?: number | null },
  recursoId: string | null,
  hayProfesionales: boolean,
): boolean {
  if (clase.activo === false) return false;
  const dia = diaDeSemana(fecha);
  if (dia === null || !diasDeClase(clase).includes(dia)) return false;
  const inicioClase = minutosDeHora(clase.hora);
  const inicio = minutosDeHora(candidato.hora);
  if (inicioClase === null || inicio === null) return false;
  const fin = inicio + Math.max(1, Number(candidato.duracion ?? 60));
  const finClase = inicioClase + Math.max(1, Number(clase.duracion_min ?? 60));
  if (!seSolapanHorarios(inicio, fin, inicioClase, finClase)) return false;
  if (!hayProfesionales) return true;
  if (clase.profesional_id == null) return true;
  return recursoId !== null && clase.profesional_id === recursoId;
}

/**
 * Evalúa un slot: ¿hay recurso (profesional o negocio) y, si el servicio lo
 * pide, puesto libre? Replica las reglas de `lib/domain/turnos.ts` y
 * `lib/domain/puestos.ts` (ver comentario de paridad arriba).
 */
export function evaluarSlotReserva(
  ctx: ContextoSlotReserva,
): ResultadoSlotReserva {
  const duracion = Math.max(1, Math.floor(Number(ctx.duracionMin ?? 60) || 60));
  const candidato = { fecha: ctx.fecha, hora: ctx.hora, duracion };
  const hayProfesionales = ctx.profesionales.length > 0;
  const turnosDelDia = ctx.turnos.filter(
    (turno) => turno.fecha === ctx.fecha && turno.estado !== "cancelado",
  );

  // Puestos: solo si la config lo pide, el servicio exige tipo y el negocio
  // tiene puestos activos (misma regla que lib/domain/puestos.ts).
  let puestoId: string | null = null;
  const puestosActivos = ctx.puestos.filter((p) => p.activo !== false);
  if (
    ctx.config.bloqueos.puestos &&
    ctx.tipoPuesto &&
    puestosActivos.length > 0
  ) {
    puestoId = primerPuestoLibreDeTipo(
      puestosActivos,
      ctx.tipoPuesto,
      candidato,
      turnosDelDia,
      ctx.excluirTurnoId,
    );
    if (!puestoId) {
      return {
        disponible: false,
        motivo: "puesto",
        profesionalId: null,
        puestoId: null,
      };
    }
  }

  // Candidatos a recurso: el elegido, todos los activos ("me da igual") o el
  // recurso único implícito del negocio cuando no hay profesionales.
  const candidatos: Array<RecursoReserva | null> = ctx.profesionalId
    ? ctx.profesionales.filter((p) => p.id === ctx.profesionalId)
    : hayProfesionales
      ? [...ctx.profesionales]
      : [null];
  if (ctx.profesionalId && candidatos.length === 0) {
    return {
      disponible: false,
      motivo: "ocupado",
      profesionalId: null,
      puestoId,
    };
  }

  for (const recurso of candidatos) {
    const profesionalId = recurso?.id ?? null;
    const libreTurnos = hayProfesionales
      ? profesionalId !== null &&
        profesionalLibre(
          candidato,
          turnosDelDia,
          profesionalId,
          ctx.excluirTurnoId,
        )
      : fechaConChoque(candidato, turnosDelDia, ctx.excluirTurnoId) === null;
    if (!libreTurnos) continue;
    const bloqueaClases =
      ctx.config.bloqueos.clases &&
      ctx.clases.some((clase) =>
        claseBloqueaReserva(
          clase,
          ctx.fecha,
          candidato,
          profesionalId,
          hayProfesionales,
        ),
      );
    if (bloqueaClases) continue;
    return { disponible: true, profesionalId, puestoId };
  }

  return {
    disponible: false,
    motivo: "ocupado",
    profesionalId: null,
    puestoId,
  };
}

/** "HH:MM" desde minutos de 00:00 (con cero a la izquierda). */
function horaDesdeMinutos(minutos: number): string {
  const h = Math.floor(minutos / 60);
  const m = minutos % 60;
  return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}`;
}

/**
 * Horarios candidatos (cada 30 min) para un servicio en una fecha: cada
 * inicio debe terminar dentro de la franja y no pisar el corte. Sin horarios
 * configurados usa la franja histórica 08:00–20:00 (espejo de
 * `horasDisponibles` y de `reserva_horario_dia` en el SQL).
 */
export function slotsDelDiaReserva(
  horarios: Horarios | null | undefined,
  fecha: string,
  duracionMin: number | null | undefined,
): string[] {
  // Duración NULL/ausente = 60 (paridad con `servicios.duracion_min` nullable
  // y `coalesce(duracion_min, 60)` en el SQL).
  const numero = Number(duracionMin ?? 60);
  const duracion = Math.max(
    1,
    Number.isFinite(numero) ? Math.floor(numero) : 60,
  );
  if (horarios) return horasDisponibles(horarios, fecha, duracion);

  const desde = minutosDeHora(FRANJA_DEFAULT.desde);
  const hasta = minutosDeHora(FRANJA_DEFAULT.hasta);
  if (desde === null || hasta === null) return [];
  const slots: string[] = [];
  for (let minuto = desde; minuto + duracion <= hasta; minuto += 30) {
    slots.push(horaDesdeMinutos(minuto));
  }
  return slots;
}

/** Por qué un día no tiene ningún horario disponible para reservar online. */
export type MotivoSinHorariosReserva =
  "hoy_anticipacion" | "dia_cerrado" | "dia_completo";

/**
 * Distingue el motivo de una lista de horarios vacía (reusa la hora de
 * Tucumán y `esDiaCerrado` de horarios):
 * - hoy (Tucumán) con el día abierto → ya no entran por la anticipación de 2 h
 *   (o porque pasó el horario de hoy);
 * - día cerrado en horarios de atención → el local no atiende;
 * - cualquier otro caso → el día está completo.
 * Mismos textos para todos los rubros.
 */
export function motivoSinHorariosReserva(
  fecha: string,
  horarios: Horarios | null | undefined,
  ahora: Date = new Date(),
): MotivoSinHorariosReserva {
  const hoy = fechaHoraTucuman(ahora).fecha;
  const cerrado = esDiaCerrado(horarios, fecha);
  if (fecha === hoy && !cerrado) return "hoy_anticipacion";
  if (cerrado) return "dia_cerrado";
  return "dia_completo";
}

const MENSAJES_SIN_HORARIOS: Record<MotivoSinHorariosReserva, string> = {
  hoy_anticipacion:
    "Hoy ya no quedan horarios disponibles. Para que podamos prepararnos, las reservas online se hacen con al menos 2 horas de anticipación. Probá con mañana u otro día.",
  dia_cerrado: "Ese día el local no atiende. Elegí otro día.",
  dia_completo: "Ese día ya no quedan horarios libres. Probá con otra fecha.",
};

/** Texto de UI cuando la disponibilidad del día elegido viene vacía. */
export function mensajeSinHorariosReserva(
  motivo: MotivoSinHorariosReserva,
): string {
  return MENSAJES_SIN_HORARIOS[motivo];
}

export interface EntradaDisponibilidadReserva extends Omit<
  ContextoSlotReserva,
  "hora"
> {
  horarios: Horarios | null | undefined;
  ahora: Date;
}

/**
 * Disponibilidad pública de un día: SOLO `{ hora, libre }`, sin nombres,
 * teléfonos ni ids. Aplica ventana (anticipación 2 h, máximo 30 días) y todas
 * las fuentes de bloqueo de la config del rubro.
 */
export function disponibilidadReserva(
  entrada: EntradaDisponibilidadReserva,
): Array<{ hora: string; libre: boolean }> {
  const { horarios, ahora, ...contexto } = entrada;
  return slotsDelDiaReserva(horarios, entrada.fecha, entrada.duracionMin ?? 60)
    .filter(
      (hora) =>
        reservaDentroDeVentana(
          entrada.fecha,
          hora,
          ahora,
          entrada.config.anticipacionMin,
          entrada.config.diasMax,
        ).ok,
    )
    .map((hora) => ({
      hora,
      libre: evaluarSlotReserva({ ...contexto, hora }).disponible,
    }));
}

// ---------------------------------------------------------------------------
// "Reservas nuevas" (marca online + contador del dashboard)
// ---------------------------------------------------------------------------

export interface TurnoReservasNuevas {
  origen?: string | null;
  estado?: string | null;
  created_at?: string | null;
}

/** True si el turno se creó por la página pública de reservas. */
export function esTurnoOnline(turno: { origen?: string | null }): boolean {
  return turno.origen === "online";
}

/**
 * True si el turno es futuro (fecha >= hoy, hora argentina) y no está
 * cancelado. Lo usan la anulación en lote y el bloqueo de teléfono (Ronda 12).
 */
export function esTurnoFuturoNoCancelado(
  turno: { fecha: string; estado?: string | null },
  hoy: string,
): boolean {
  return turno.fecha >= hoy && (turno.estado ?? "") !== "cancelado";
}

/**
 * Contador de "Reservas nuevas": turnos con origen 'online', estado
 * 'confirmado' y created_at posterior a `reservas_vistas_hasta` (ISO,
 * timestamptz — la comparación es por instante, independiente del huso).
 * Sin `vistasHasta` (nunca abrió la sección) cuenta todas las online
 * confirmadas.
 */
export function contarReservasNuevas(
  turnos: readonly TurnoReservasNuevas[],
  vistasHasta: string | null | undefined,
): number {
  const limite = vistasHasta ? Date.parse(vistasHasta) : Number.NaN;
  return turnos.filter((turno) => {
    if (turno.origen !== "online" || turno.estado !== "confirmado") {
      return false;
    }
    if (!Number.isFinite(limite)) return true;
    const creado = turno.created_at ? Date.parse(turno.created_at) : Number.NaN;
    return Number.isFinite(creado) && creado > limite;
  }).length;
}
