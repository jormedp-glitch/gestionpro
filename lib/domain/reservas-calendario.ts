// lib/domain/reservas-calendario.ts
//
// Lógica pura del paso "Día y hora" del wizard público de reservas (Ronda 10,
// rediseño mobile-first). Un solo wizard para peluquería y profe.
//
// - Tira de días por semana calendario (lunes a domingo), 7 días por vez.
// - Estado de cada día: cerrado / pasado / fuera de rango se calculan sin base
//   (horarios + fechas); completo/sin lugar requiere la disponibilidad real.
// - Agrupación de horarios libres por franja (Mañana / Tarde / Noche).
// - Búsqueda del primer día con horarios libres.
// Reutiliza la lógica existente (agenda, horarios, turnos): sin duplicar.

import { diaDeSemana, sumarDias } from "./agenda";
import { esDiaCerrado, type Horarios } from "./horarios";
import { minutosDeHora } from "./turnos";

/** Días de una semana calendario que arranca en `inicioSemana` (lunes). */
export const DIAS_POR_SEMANA = 7;

/** Máximo de semanas que busca el día inicial (30 días ≈ 5 semanas). */
export const MAX_SEMANAS_BUSQUEDA = 5;

/** Lunes de la semana calendario que contiene `fecha` (YYYY-MM-DD). */
export function inicioSemanaReserva(fecha: string): string {
  const dia = diaDeSemana(fecha);
  if (dia === null) return fecha;
  // diaDeSemana: 0=domingo ... 6=sábado. Semana lunes..domingo.
  const offset = (dia + 6) % 7;
  return sumarDias(fecha, -offset);
}

/** Los 7 días (lunes a domingo) de la semana que arranca en `inicioSemana`. */
export function armarSemanaVisible(inicioSemana: string): string[] {
  if (diaDeSemana(inicioSemana) === null) return [];
  return Array.from({ length: DIAS_POR_SEMANA }, (_, indice) =>
    sumarDias(inicioSemana, indice),
  );
}

/** True si la tira puede retroceder: no está ya en la semana de `hoy`. */
export function puedeRetrocederSemana(
  inicioSemana: string,
  hoy: string,
): boolean {
  const inicioHoy = inicioSemanaReserva(hoy);
  const actual = inicioSemanaReserva(inicioSemana);
  return actual < inicioHoy;
}

/**
 * True si la tira puede avanzar: la semana siguiente tiene al menos un día
 * dentro de los 30 días (su lunes <= fechaMax).
 */
export function puedeAvanzarSemana(
  inicioSemana: string,
  fechaMax: string,
): boolean {
  return (
    sumarDias(inicioSemanaReserva(inicioSemana), DIAS_POR_SEMANA) <= fechaMax
  );
}

/**
 * Semanas (lunes de inicio) a recorrer para buscar el primer día con horarios
 * libres: desde la semana de `hoy` hasta `fechaMax`, como máximo 5 semanas.
 */
export function semanasDeBusqueda(
  hoy: string,
  fechaMax: string,
  maxSemanas: number = MAX_SEMANAS_BUSQUEDA,
): string[] {
  const inicioHoy = inicioSemanaReserva(hoy);
  if (diaDeSemana(hoy) === null || diaDeSemana(fechaMax) === null) return [];
  const semanas: string[] = [];
  let inicio = inicioHoy;
  while (semanas.length < maxSemanas && inicio <= fechaMax) {
    semanas.push(inicio);
    inicio = sumarDias(inicio, DIAS_POR_SEMANA);
  }
  return semanas;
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

/** "Enero 2027" para una fecha (YYYY-MM-DD), en hora local sin corrimiento. */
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

/**
 * Mes del encabezado de la tira: el del día seleccionado si está en la semana
 * visible; si no, el del primer día de la semana.
 */
export function etiquetaMesVisible(
  diasSemana: readonly string[],
  seleccionada: string | null,
): string {
  if (diasSemana.length === 0) return "";
  const base =
    seleccionada && diasSemana.includes(seleccionada)
      ? seleccionada
      : diasSemana[0];
  return etiquetaMesReserva(base);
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
