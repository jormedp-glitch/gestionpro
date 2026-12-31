// lib/domain/reservas-calendario.ts
//
// Lógica pura del paso "Día y hora" del wizard público de reservas (Ronda 10,
// rediseño mobile-first). Un solo wizard para peluquería y profe.
//
// - Tira de días en ventanas corridas de 7 días desde hoy (hoy..hoy+6, etc.).
// - Estado de cada día: cerrado / pasado / fuera de rango se calculan sin base
//   (horarios + fechas); completo/sin lugar requiere la disponibilidad real.
// - Agrupación de horarios libres por franja (Mañana / Tarde / Noche).
// - Búsqueda del primer día con horarios libres.
// Reutiliza la lógica existente (agenda, horarios, turnos): sin duplicar.

import { diaDeSemana, diasEntreFechas, sumarDias } from "./agenda";
import { esDiaCerrado, type Horarios } from "./horarios";
import { minutosDeHora } from "./turnos";

/** Días que muestra cada ventana corrida de la tira (7 días desde hoy). */
export const DIAS_POR_SEMANA = 7;

/** Máximo de ventanas de 7 días que busca el día inicial (30 días ≈ 5). */
export const MAX_SEMANAS_BUSQUEDA = 5;

/**
 * Primer día de la ventana de 7 días (múltiplo de 7 desde `hoy`) que contiene
 * `fecha`. Las ventanas son corridas desde hoy: hoy..hoy+6, hoy+7..hoy+13...
 * Una fecha anterior a hoy cae en la ventana que arranca hoy.
 */
export function inicioVentanaReserva(fecha: string, hoy: string): string {
  if (diaDeSemana(fecha) === null || diaDeSemana(hoy) === null) return hoy;
  const dias = diasEntreFechas(hoy, fecha);
  if (dias <= 0) return hoy;
  return sumarDias(hoy, Math.floor(dias / DIAS_POR_SEMANA) * DIAS_POR_SEMANA);
}

/** Los 7 días corridos de la ventana que arranca en `inicioVentana`. */
export function armarSemanaVisible(inicioVentana: string): string[] {
  if (diaDeSemana(inicioVentana) === null) return [];
  return Array.from({ length: DIAS_POR_SEMANA }, (_, indice) =>
    sumarDias(inicioVentana, indice),
  );
}

/**
 * True si la tira puede retroceder 7 días sin pasar de hoy: deshabilitada
 * cuando la ventana ya arranca hoy (o antes).
 */
export function puedeRetrocederSemana(
  inicioVentana: string,
  hoy: string,
): boolean {
  if (diaDeSemana(inicioVentana) === null || diaDeSemana(hoy) === null) {
    return false;
  }
  return sumarDias(inicioVentana, -DIAS_POR_SEMANA) >= hoy;
}

/**
 * True si la tira puede avanzar 7 días: la ventana siguiente tiene al menos
 * un día dentro de los 30 días (su primer día <= fechaMax).
 */
export function puedeAvanzarSemana(
  inicioVentana: string,
  fechaMax: string,
): boolean {
  if (diaDeSemana(inicioVentana) === null || diaDeSemana(fechaMax) === null) {
    return false;
  }
  return sumarDias(inicioVentana, DIAS_POR_SEMANA) <= fechaMax;
}

/**
 * Ventanas de 7 días (inicio de cada una) a recorrer para buscar el primer
 * día con horarios libres: desde hoy hasta `fechaMax`, como máximo 5 ventanas
 * (5 × 7 = 35 días cubre los 30 días completos).
 */
export function semanasDeBusqueda(
  hoy: string,
  fechaMax: string,
  maxSemanas: number = MAX_SEMANAS_BUSQUEDA,
): string[] {
  if (diaDeSemana(hoy) === null || diaDeSemana(fechaMax) === null) return [];
  const ventanas: string[] = [];
  let inicio = hoy;
  while (ventanas.length < maxSemanas && inicio <= fechaMax) {
    ventanas.push(inicio);
    inicio = sumarDias(inicio, DIAS_POR_SEMANA);
  }
  return ventanas;
}

const DIAS_CORTOS = ["Dom", "Lun", "Mar", "Mié", "Jue", "Vie", "Sáb"] as const;

/** "Mie"/"Jue" en minúscula para textos y aria-labels. */
function diaCorto(fecha: string): string {
  const dia = diaDeSemana(fecha);
  if (dia === null) return "";
  return DIAS_CORTOS[dia].toLowerCase();
}

/** Partes de la celda de día: "Mié" + "30" (sin cero inicial). */
export function partesDiaCorto(fecha: string): {
  diaSemana: string;
  numeroDia: string;
} {
  const dia = diaDeSemana(fecha);
  const partes = fecha.split("-");
  return {
    diaSemana: dia === null ? "" : DIAS_CORTOS[dia],
    numeroDia: partes[2] ? String(Number(partes[2])) : "",
  };
}

/** Etiqueta corta para el atajo/aria: "mié 30/12". */
export function etiquetaDiaCorta(fecha: string): string {
  const partes = fecha.split("-");
  if (partes.length !== 3) return fecha;
  const nombre = diaCorto(fecha);
  return nombre
    ? `${nombre} ${partes[2]}/${partes[1]}`
    : `${partes[2]}/${partes[1]}`;
}

const MESES_CORTOS = [
  "Ene",
  "Feb",
  "Mar",
  "Abr",
  "May",
  "Jun",
  "Jul",
  "Ago",
  "Sep",
  "Oct",
  "Nov",
  "Dic",
] as const;

/** "Enero 2027" (nombre completo) para una fecha (YYYY-MM-DD). */
export function etiquetaMesReserva(fecha: string): string {
  const partes = fecha.split("-").map(Number);
  if (partes.length !== 3 || partes.some((n) => !Number.isFinite(n))) {
    return "";
  }
  const [anio, mes] = partes;
  const referencia = new Date(Date.UTC(anio, mes - 1, 15, 12));
  const nombreMes = new Intl.DateTimeFormat("es-AR", {
    month: "long",
    timeZone: "UTC",
  }).format(referencia);
  const anioTexto = new Intl.DateTimeFormat("es-AR", {
    year: "numeric",
    timeZone: "UTC",
  }).format(referencia);
  const nombre = `${nombreMes} ${anioTexto}`;
  return nombre.charAt(0).toUpperCase() + nombre.slice(1);
}

/** "Dic 2026" abreviado para la etiqueta de rango de meses. */
function etiquetaMesCorto(fecha: string): string {
  const partes = fecha.split("-").map(Number);
  if (partes.length !== 3 || partes.some((n) => !Number.isFinite(n))) {
    return "";
  }
  const [anio, mes] = partes;
  const nombreMes = MESES_CORTOS[mes - 1];
  if (!nombreMes) return "";
  return `${nombreMes} ${anio}`;
}

/**
 * Etiqueta del mes de la ventana visible: un solo mes → "Enero 2027"; si la
 * ventana cruza dos meses → "Dic 2026 – Ene 2027".
 */
export function etiquetaMesVisible(diasVentana: readonly string[]): string {
  if (diasVentana.length === 0) return "";
  const primero = diasVentana[0];
  const ultimo = diasVentana[diasVentana.length - 1];
  const mesPrimero = primero.slice(0, 7);
  const mesUltimo = ultimo.slice(0, 7);
  if (mesPrimero === mesUltimo) return etiquetaMesReserva(primero);
  return `${etiquetaMesCorto(primero)} – ${etiquetaMesCorto(ultimo)}`;
}

export type MotivoDiaDeshabilitado =
  "pasado" | "fuera_de_rango" | "cerrado" | "sin_lugar";

export type EstadoDiaReserva =
  | { estado: "habilitado"; motivo?: undefined; etiqueta?: undefined }
  | { estado: "cargando"; motivo?: undefined; etiqueta?: undefined }
  | {
      estado: "deshabilitado";
      motivo: MotivoDiaDeshabilitado;
      etiqueta: string;
    };

export const ETIQUETAS_MOTIVO_DIA: Record<MotivoDiaDeshabilitado, string> = {
  pasado: "pasado",
  fuera_de_rango: "fuera de rango",
  cerrado: "cerrado",
  sin_lugar: "completo",
};

export type HorariosDiaReserva = ReadonlyArray<{
  hora: string;
  libre: boolean;
}>;

/**
 * Estado de un día de la tira.
 * - `disponibilidad` undefined = todavía no consultada (cargando) si el día
 *   es base-apto (no pasado / no fuera de rango / abierto).
 * - Base sin consultar: pasado, fuera de rango y cerrado salen sin base.
 * - Con base real: habilitado si hay al menos un horario libre; si no,
 *   deshabilitado con motivo "sin_lugar" (etiqueta "completo").
 */
export function estadoDiaReserva(entrada: {
  fecha: string;
  hoy: string;
  fechaMax: string;
  horarios: Horarios | null | undefined;
  disponibilidad?: HorariosDiaReserva | undefined;
}): EstadoDiaReserva {
  const { fecha, hoy, fechaMax, horarios, disponibilidad } = entrada;
  if (diaDeSemana(fecha) === null) {
    return {
      estado: "deshabilitado",
      motivo: "fuera_de_rango",
      etiqueta: ETIQUETAS_MOTIVO_DIA.fuera_de_rango,
    };
  }
  if (fecha < hoy) {
    return {
      estado: "deshabilitado",
      motivo: "pasado",
      etiqueta: ETIQUETAS_MOTIVO_DIA.pasado,
    };
  }
  if (fecha > fechaMax) {
    return {
      estado: "deshabilitado",
      motivo: "fuera_de_rango",
      etiqueta: ETIQUETAS_MOTIVO_DIA.fuera_de_rango,
    };
  }
  if (esDiaCerrado(horarios, fecha)) {
    return {
      estado: "deshabilitado",
      motivo: "cerrado",
      etiqueta: ETIQUETAS_MOTIVO_DIA.cerrado,
    };
  }
  if (disponibilidad === undefined) {
    return { estado: "cargando" };
  }
  const tieneLibre = disponibilidad.some((slot) => slot.libre);
  if (tieneLibre) return { estado: "habilitado" };
  return {
    estado: "deshabilitado",
    motivo: "sin_lugar",
    etiqueta: ETIQUETAS_MOTIVO_DIA.sin_lugar,
  };
}

/** Horarios libres (ordenados) de la disponibilidad de un día. */
export function horasLibresDe(
  disponibilidad: HorariosDiaReserva | undefined,
): string[] {
  if (!disponibilidad) return [];
  return disponibilidad
    .filter((slot) => slot.libre && minutosDeHora(slot.hora) !== null)
    .map((slot) => slot.hora)
    .sort((a, b) => (minutosDeHora(a) ?? 0) - (minutosDeHora(b) ?? 0));
}

export type FranjaReserva = "manana" | "tarde" | "noche";

export interface GrupoHorariosReserva {
  franja: FranjaReserva;
  etiqueta: "Mañana" | "Tarde" | "Noche";
  horas: string[];
}

const FRANJAS: ReadonlyArray<{
  franja: FranjaReserva;
  etiqueta: "Mañana" | "Tarde" | "Noche";
  desde: number;
  hasta: number;
}> = [
  { franja: "manana", etiqueta: "Mañana", desde: 0, hasta: 12 * 60 },
  { franja: "tarde", etiqueta: "Tarde", desde: 12 * 60, hasta: 20 * 60 },
  { franja: "noche", etiqueta: "Noche", desde: 20 * 60, hasta: 24 * 60 },
];

/**
 * Agrupa horarios libres en Mañana (antes de 12:00), Tarde (12:00 a 19:59) y
 * Noche (20:00 o después). Omite grupos vacíos y horas inválidas. Ordena cada
 * grupo por hora ascendente. Formato 24 hs, sin duplicados.
 */
export function agruparHorariosPorFranja(
  horas: readonly string[],
): GrupoHorariosReserva[] {
  const validas = [...new Set(horas)].filter(
    (hora) => minutosDeHora(hora) !== null,
  );
  const grupos: GrupoHorariosReserva[] = [];
  for (const franja of FRANJAS) {
    const delGrupo = validas
      .filter((hora) => {
        const minutos = minutosDeHora(hora) ?? -1;
        return minutos >= franja.desde && minutos < franja.hasta;
      })
      .sort((a, b) => (minutosDeHora(a) ?? 0) - (minutosDeHora(b) ?? 0));
    if (delGrupo.length > 0) {
      grupos.push({
        franja: franja.franja,
        etiqueta: franja.etiqueta,
        horas: delGrupo,
      });
    }
  }
  return grupos;
}

/** Primer horario libre de una disponibilidad (o null). */
export function primerHorarioLibre(
  disponibilidad: HorariosDiaReserva | undefined,
): string | null {
  return horasLibresDe(disponibilidad)[0] ?? null;
}

/**
 * Primer día (en el orden de `fechas`) que está habilitado y tiene al menos
 * un horario libre, junto con su primer horario libre. Null si no hay ninguno.
 * Los días sin disponibilidad consultada (undefined) se saltean.
 */
export function primerDiaConHorarioLibre(entrada: {
  fechas: readonly string[];
  disponibilidadPorFecha: Readonly<
    Record<string, HorariosDiaReserva | undefined>
  >;
  hoy: string;
  fechaMax: string;
  horarios: Horarios | null | undefined;
}): { fecha: string; hora: string } | null {
  const { fechas, disponibilidadPorFecha, hoy, fechaMax, horarios } = entrada;
  for (const fecha of fechas) {
    const disponibilidad = disponibilidadPorFecha[fecha];
    if (disponibilidad === undefined) continue;
    const estado = estadoDiaReserva({
      fecha,
      hoy,
      fechaMax,
      horarios,
      disponibilidad,
    });
    if (estado.estado !== "habilitado") continue;
    const hora = primerHorarioLibre(disponibilidad);
    if (hora) return { fecha, hora };
  }
  return null;
}

/** Días base-aptos a consultar (abiertos, en rango y no pasados). */
export function esDiaConsultable(
  fecha: string,
  hoy: string,
  fechaMax: string,
  horarios: Horarios | null | undefined,
): boolean {
  return (
    estadoDiaReserva({
      fecha,
      hoy,
      fechaMax,
      horarios,
      disponibilidad: undefined,
    }).estado === "cargando"
  );
}
