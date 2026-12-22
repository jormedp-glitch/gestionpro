// lib/domain/horarios.ts
//
// Horarios de atención por negocio (Ronda 9). Viven en `negocios.config.horarios`
// (JSONB) y definen, por día de la semana (0=domingo ... 6=sábado), si el
// negocio atiende, la franja y un corte opcional (mediodía).
//
// Dominio puro y determinista: sin Next ni Supabase. El día de la semana se
// calcula sobre la fecha YYYY-MM-DD con `diaDeSemana` (UTC puro, sin
// corrimientos de zona horaria). Sin horarios configurados todo se comporta
// como antes: franja 08:00-20:00 todos los días y sin validación.

import { z } from "zod";
import { diaDeSemana } from "./agenda";

/** Claves de día usadas en `horarios.dias` (0=domingo ... 6=sábado). */
export type ClaveDia = "0" | "1" | "2" | "3" | "4" | "5" | "6";

/** Corte opcional dentro de la franja (p. ej. mediodía). */
export interface HorarioCorte {
  desde: string;
  hasta: string;
}

/** Horario de un día: abierto con franja (y corte opcional) o cerrado. */
export interface HorarioDia {
  abierto: boolean;
  desde?: string;
  hasta?: string;
  corte?: HorarioCorte;
}

/** Horarios completos del negocio (los 7 días). */
export interface Horarios {
  dias: Record<ClaveDia, HorarioDia>;
}

/** Motivo por el cual un turno queda fuera del horario configurado. */
export type MotivoFueraDeHorario =
  "cerrado ese día" | "fuera de la franja" | "dentro del corte";

/** Resultado de validar un horario: válido o motivo del rechazo. */
export interface ResultadoHorario {
  ok: boolean;
  motivo?: MotivoFueraDeHorario;
}

/** Franja por defecto cuando el negocio no cargó horarios (comportamiento actual). */
export const FRANJA_DEFAULT = { desde: "08:00", hasta: "20:00" } as const;

/** Horas de hoy/legado: 08:00 a 20:00 de a 30 min (lista histórica del modal). */
const HORAS_LEGADO: readonly string[] = Array.from(
  { length: 25 },
  (_, indice) => minutosAHora(8 * 60 + indice * 30),
);

/** Nombres cortos de día (0=domingo) para el resumen para clientes. */
const DIA_CORTO = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"] as const;

/** Nombres cortos en minúscula para los mensajes de error. */
const DIA_MINUSCULA = [
  "dom",
  "lun",
  "mar",
  "mié",
  "jue",
  "vie",
  "sáb",
] as const;

/** Orden semanal del resumen: lunes a domingo. */
const ORDEN_SEMANA: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

const HORA_REGEX = /^([01]\d|2[0-3]):[0-5]\d$/;

const horaSchema = z
  .string()
  .regex(HORA_REGEX, "La hora debe tener formato HH:MM.");

const corteSchema = z.object({
  desde: horaSchema,
  hasta: horaSchema,
});

/**
 * Validación zod de un día: abierto exige desde/hasta HH:MM con desde < hasta;
 * el corte (si existe) debe quedar dentro de la franja y con desde < hasta.
 */
export const horarioDiaSchema = z
  .object({
    abierto: z.boolean(),
    desde: horaSchema.optional(),
    hasta: horaSchema.optional(),
    corte: corteSchema.optional(),
  })
  .superRefine((dia, ctx) => {
    if (!dia.abierto) return;
    if (!dia.desde || !dia.hasta) {
      ctx.addIssue({
        code: "custom",
        path: ["desde"],
        message: "Completá el horario de apertura y cierre.",
      });
      return;
    }
    if (dia.desde >= dia.hasta) {
      ctx.addIssue({
        code: "custom",
        path: ["desde"],
        message: "La apertura debe ser anterior al cierre.",
      });
    }
    if (dia.corte) {
      if (dia.corte.desde >= dia.corte.hasta) {
        ctx.addIssue({
          code: "custom",
          path: ["corte"],
          message: "El corte debe terminar después de empezar.",
        });
      }
      if (dia.corte.desde < dia.desde || dia.corte.hasta > dia.hasta) {
        ctx.addIssue({
          code: "custom",
          path: ["corte"],
          message: "El corte debe estar dentro del horario de atención.",
        });
      }
    }
  });

/** Validación zod de los horarios completos (los 7 días). */
export const horariosSchema = z.object({
  dias: z.object({
    "0": horarioDiaSchema,
    "1": horarioDiaSchema,
    "2": horarioDiaSchema,
    "3": horarioDiaSchema,
    "4": horarioDiaSchema,
    "5": horarioDiaSchema,
    "6": horarioDiaSchema,
  }),
});

/** Normaliza/valida horarios crudos; null si no hay datos válidos. */
export function normalizarHorarios(crudo: unknown): Horarios | null {
  if (!crudo || typeof crudo !== "object") return null;
  const parsed = horariosSchema.safeParse(crudo);
  return parsed.success ? parsed.data : null;
}

/** Extrae `config.horarios` de un `negocios.config` crudo (validado). */
export function leerHorariosDeConfig(config: unknown): Horarios | null {
  if (!config || typeof config !== "object") return null;
  return normalizarHorarios((config as { horarios?: unknown }).horarios);
}

/** "HH:MM" o "HH:MM:SS" a minutos desde 00:00; null si no es válida. */
function aMinutos(hora: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(hora.trim());
  if (!match) return null;
  const horas = Number(match[1]);
  const minutos = Number(match[2]);
  if (horas < 0 || horas > 23 || minutos < 0 || minutos > 59) return null;
  return horas * 60 + minutos;
}

/** Minutos desde 00:00 a "HH:MM" (con cero a la izquierda). */
function minutosAHora(minutos: number): string {
  const horas = Math.floor(minutos / 60);
  const resto = minutos % 60;
  return `${String(horas).padStart(2, "0")}:${String(resto).padStart(2, "0")}`;
}

/** Duración saneada: entero >= 0; valores inválidos cuentan como 0. */
function duracionSegura(duracionMin: number): number {
  return Number.isFinite(duracionMin)
    ? Math.max(0, Math.floor(duracionMin))
    : 0;
}

/** "09:00" -> "9:00"; "13:30" -> "13:30". Para textos cortos. */
function horaCorta(hora: string): string {
  const [horas, minutos] = hora.split(":");
  if (horas === undefined || minutos === undefined) return hora;
  return `${Number(horas)}:${minutos}`;
}

/** "9:00-19:00" (o con corte: "9:00-13:00 y 15:00-19:00"). */
function etiquetaFranja(
  desde: string,
  hasta: string,
  corte?: HorarioCorte,
): string {
  if (corte) {
    return `${horaCorta(desde)}-${horaCorta(corte.desde)} y ${horaCorta(corte.hasta)}-${horaCorta(hasta)}`;
  }
  return `${horaCorta(desde)}-${horaCorta(hasta)}`;
}

type DiaEfectivo =
  | { configurado: false }
  | { configurado: true; abierto: false }
  | {
      configurado: true;
      abierto: true;
      desde: string;
      hasta: string;
      corte?: HorarioCorte;
    };

/**
 * Estado efectivo de un día. Sin horarios cargados devuelve
 * `{ configurado: false }` (el caller decide el default histórico).
 */
function diaEfectivo(
  horarios: Horarios | null | undefined,
  dia: number,
): DiaEfectivo {
  if (!horarios) return { configurado: false };
  const clave = String(dia) as ClaveDia;
  const entrada = horarios.dias?.[clave];
  if (!entrada || !entrada.abierto) {
    return { configurado: true, abierto: false };
  }
  if (!entrada.desde || !entrada.hasta) {
    return { configurado: true, abierto: false };
  }
  return {
    configurado: true,
    abierto: true,
    desde: entrada.desde,
    hasta: entrada.hasta,
    corte: entrada.corte,
  };
}

/**
 * Horas disponibles para un turno de `duracionMin` en `fecha` (YYYY-MM-DD):
 * cada 30 min desde la apertura, solo si el turno TERMINA dentro de la franja
 * (hora + duración <= hasta) y no se superpone con el corte.
 *
 * Sin horarios cargados devuelve la lista histórica 08:00-20:00 (todos los
 * días) sin filtrar por duración: el comportamiento no cambia para esos
 * negocios. Día cerrado -> [].
 */
export function horasDisponibles(
  horarios: Horarios | null | undefined,
  fecha: string,
  duracionMin: number,
): string[] {
  if (!horarios) return [...HORAS_LEGADO];
  const dia = diaDeSemana(fecha);
  if (dia === null) return [];
  const efectivo = diaEfectivo(horarios, dia);
  if (!efectivo.configurado || !efectivo.abierto) return [];

  const desde = aMinutos(efectivo.desde);
  const hasta = aMinutos(efectivo.hasta);
  if (desde === null || hasta === null) return [];

  const duracion = duracionSegura(duracionMin);
  const horas: string[] = [];
  for (let inicio = desde; inicio + duracion <= hasta; inicio += 30) {
    const hora = minutosAHora(inicio);
    if (dentroDeHorarioDia(horarios, dia, hora, duracion).ok) {
      horas.push(hora);
    }
  }
  return horas;
}

/**
 * Valida un turno contra el horario configurado de un día de la semana
 * (0=domingo ... 6=sábado). Sin horarios cargados -> siempre válido.
 */
export function dentroDeHorarioDia(
  horarios: Horarios | null | undefined,
  dia: number,
  hora: string,
  duracionMin: number,
): ResultadoHorario {
  if (!horarios) return { ok: true };
  const efectivo = diaEfectivo(horarios, dia);
  if (!efectivo.configurado || !efectivo.abierto) {
    return { ok: false, motivo: "cerrado ese día" };
  }

  const inicio = aMinutos(hora);
  const desde = aMinutos(efectivo.desde);
  const hasta = aMinutos(efectivo.hasta);
  if (inicio === null || desde === null || hasta === null) {
    return { ok: false, motivo: "fuera de la franja" };
  }

  const duracion = duracionSegura(duracionMin);
  if (inicio < desde || inicio + duracion > hasta) {
    return { ok: false, motivo: "fuera de la franja" };
  }

  if (efectivo.corte) {
    const corteDesde = aMinutos(efectivo.corte.desde);
    const corteHasta = aMinutos(efectivo.corte.hasta);
    if (
      corteDesde !== null &&
      corteHasta !== null &&
      inicio < corteHasta &&
      inicio + duracion > corteDesde
    ) {
      return { ok: false, motivo: "dentro del corte" };
    }
  }

  return { ok: true };
}

/**
 * Valida un turno contra el horario del negocio en una fecha YYYY-MM-DD.
 * Sin horarios cargados -> siempre válido (sin validación en servidor).
 */
export function dentroDeHorario(
  horarios: Horarios | null | undefined,
  fecha: string,
  hora: string,
  duracionMin: number,
): ResultadoHorario {
  if (!horarios) return { ok: true };
  const dia = diaDeSemana(fecha);
  if (dia === null) return { ok: false, motivo: "fuera de la franja" };
  return dentroDeHorarioDia(horarios, dia, hora, duracionMin);
}

/**
 * Texto corto de atención para clientes, agrupando días consecutivos con la
 * misma franja: "Lun a Vie 9:00-19:00 · Sáb 9:00-13:00". Sin horarios
 * devuelve el resumen del default (Lun a Dom 8:00-20:00).
 */
export function resumenHorarios(horarios: Horarios | null | undefined): string {
  const porDia = new Map<number, string>();
  for (const dia of ORDEN_SEMANA) {
    if (!horarios) {
      porDia.set(
        dia,
        etiquetaFranja(FRANJA_DEFAULT.desde, FRANJA_DEFAULT.hasta),
      );
      continue;
    }
    const efectivo = diaEfectivo(horarios, dia);
    if (!efectivo.configurado || !efectivo.abierto) continue;
    porDia.set(
      dia,
      etiquetaFranja(efectivo.desde, efectivo.hasta, efectivo.corte),
    );
  }

  const grupos: Array<{ inicio: number; fin: number; texto: string }> = [];
  for (const dia of ORDEN_SEMANA) {
    const texto = porDia.get(dia);
    if (texto === undefined) continue;
    const ultimo = grupos[grupos.length - 1];
    const indiceActual = ORDEN_SEMANA.indexOf(dia);
    const diaPrevio = ORDEN_SEMANA[indiceActual - 1];
    if (ultimo && ultimo.fin === diaPrevio && ultimo.texto === texto) {
      ultimo.fin = dia;
    } else {
      grupos.push({ inicio: dia, fin: dia, texto });
    }
  }

  if (grupos.length === 0) return "Cerrado";

  return grupos
    .map((grupo) => {
      const nombreInicio = DIA_CORTO[grupo.inicio];
      if (grupo.inicio === grupo.fin) {
        return `${nombreInicio} ${grupo.texto}`;
      }
      return `${nombreInicio} a ${DIA_CORTO[grupo.fin]} ${grupo.texto}`;
    })
    .join(" · ");
}

/** True si el día de `fecha` está cerrado según los horarios configurados. */
export function esDiaCerrado(
  horarios: Horarios | null | undefined,
  fecha: string,
): boolean {
  if (!horarios) return false;
  const dia = diaDeSemana(fecha);
  if (dia === null) return true;
  const efectivo = diaEfectivo(horarios, dia);
  return !efectivo.configurado || !efectivo.abierto;
}

/**
 * Franja de atención de un día de la semana (0=domingo ... 6=sábado):
 * "9:00-19:00" o "cerrado". Sin horarios -> default 08:00-20:00.
 */
export function franjaHorariaDeDia(
  horarios: Horarios | null | undefined,
  dia: number,
): string {
  if (!horarios) {
    return etiquetaFranja(FRANJA_DEFAULT.desde, FRANJA_DEFAULT.hasta);
  }
  const efectivo = diaEfectivo(horarios, dia);
  if (!efectivo.configurado || !efectivo.abierto) return "cerrado";
  return etiquetaFranja(efectivo.desde, efectivo.hasta);
}

/**
 * Descripción corta de un día de la semana (0=domingo ... 6=sábado) para los
 * mensajes de error: "lun 9:00-19:00" o "dom cerrado". Sin horarios -> default
 * 08:00-20:00.
 */
export function descripcionHorarioDeDia(
  horarios: Horarios | null | undefined,
  dia: number,
): string {
  const nombre = DIA_MINUSCULA[dia] ?? "";
  if (!nombre) return "";
  return `${nombre} ${franjaHorariaDeDia(horarios, dia)}`;
}

/**
 * Descripción corta del día de una fecha para los mensajes de error:
 * "lun 9:00-19:00" o "dom cerrado". Sin horarios -> default 08:00-20:00.
 */
export function descripcionHorarioDia(
  horarios: Horarios | null | undefined,
  fecha: string,
): string {
  const dia = diaDeSemana(fecha);
  if (dia === null) return "";
  return descripcionHorarioDeDia(horarios, dia);
}

/**
 * Minutos disponibles de un día para calcular ocupación (franja menos corte).
 * `null` si el día está cerrado. Sin horarios devuelve null (el dashboard usa
 * su propia constante histórica).
 */
export function minutosDisponiblesDelDia(
  horarios: Horarios | null | undefined,
  dia: number,
): number | null {
  if (!horarios) return null;
  const efectivo = diaEfectivo(horarios, dia);
  if (!efectivo.configurado || !efectivo.abierto) return null;
  const desde = aMinutos(efectivo.desde);
  const hasta = aMinutos(efectivo.hasta);
  if (desde === null || hasta === null || hasta <= desde) return 0;
  let minutos = hasta - desde;
  if (efectivo.corte) {
    const corteDesde = aMinutos(efectivo.corte.desde);
    const corteHasta = aMinutos(efectivo.corte.hasta);
    if (corteDesde !== null && corteHasta !== null && corteHasta > corteDesde) {
      minutos -= corteHasta - corteDesde;
    }
  }
  return Math.max(0, minutos);
}
