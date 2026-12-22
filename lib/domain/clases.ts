// lib/domain/clases.ts
//
// Clases grupales del gimnasio (Fase 4 + Ronda 9 multi-día). Dominio puro y
// determinista: sin Next ni Supabase. Una clase es una actividad semanal con
// uno o varios días (0=domingo ... 6=sábado), hora y cupo; sus inscriptos se
// cuentan contra el cupo. `dia_semana` se conserva como el PRIMER día (orden
// lunes..domingo) por compatibilidad; `dias_semana` es la lista completa.
// La misma convención de fechas YYYY-MM-DD y `hoy` inyectado que agenda.ts.

import { diaDeSemana } from "./agenda";
import {
  dentroDeHorarioDia,
  franjaHorariaDeDia,
  type Horarios,
} from "./horarios";

/** Nombres de día en español, indexados por `dia_semana` (0 = domingo). */
export const DIAS_SEMANA = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
] as const;

/** Nombres cortos de día, indexados por `dia_semana` (0 = domingo). */
export const DIAS_SEMANA_CORTOS = [
  "Dom",
  "Lun",
  "Mar",
  "Mié",
  "Jue",
  "Vie",
  "Sáb",
] as const;

/** Orden de presentación semanal: lunes a domingo. */
export const ORDEN_DIAS_SEMANA: readonly number[] = [1, 2, 3, 4, 5, 6, 0];

/** True si el valor es un entero en 0..6 (día de la semana válido). */
export function esDiaSemana(v: number): boolean {
  return Number.isInteger(v) && v >= 0 && v <= 6;
}

/** Etiqueta del día ("Domingo".."Sábado"); "" si el día es inválido. */
export function etiquetaDiaSemana(dia: number): string {
  return esDiaSemana(dia) ? DIAS_SEMANA[dia] : "";
}

/**
 * Normaliza una lista de días: descarta valores inválidos, quita repetidos y
 * ordena lunes..domingo. No muta la entrada.
 */
export function normalizarDiasSemana(dias: readonly number[]): number[] {
  const unicos = [...new Set(dias.filter(esDiaSemana))];
  return unicos.sort(
    (a, b) => ORDEN_DIAS_SEMANA.indexOf(a) - ORDEN_DIAS_SEMANA.indexOf(b),
  );
}

/**
 * Días de una clase: `dias_semana` si existe y no está vacío; si no (clase
 * vieja o columna ausente), `[dia_semana]`. Ordenado lunes..domingo, sin
 * repetidos. Un `dia_semana` inválido devuelve [].
 */
export function diasDeClase(clase: {
  dia_semana: number;
  dias_semana?: readonly number[] | null;
}): number[] {
  if (Array.isArray(clase.dias_semana)) {
    const propios = normalizarDiasSemana(clase.dias_semana);
    if (propios.length > 0) return propios;
  }
  return esDiaSemana(clase.dia_semana) ? [clase.dia_semana] : [];
}

/** True si la fecha ISO (YYYY-MM-DD) cae en alguno de los días de la clase. */
export function claseEsHoy(
  clase: { dia_semana: number; dias_semana?: readonly number[] | null },
  fechaISO: string,
): boolean {
  const dia = diaDeSemana(fechaISO);
  if (dia === null) return false;
  return diasDeClase(clase).includes(dia);
}

/**
 * Etiqueta legible de una lista de días:
 * - 7 días -> "Todos los días"
 * - lunes a viernes -> "Lun a Vie"
 * - uno -> "Sáb"
 * - dos -> "Mar y Jue"
 * - tres o más -> "Lun, Mié y Vie"
 */
export function etiquetaDias(dias: readonly number[]): string {
  const ordenados = normalizarDiasSemana(dias);
  if (ordenados.length === 0) return "";
  if (ordenados.length === 7) return "Todos los días";
  if (ordenados.join(",") === "1,2,3,4,5") return "Lun a Vie";
  const etiquetas = ordenados.map((dia) => DIAS_SEMANA_CORTOS[dia]);
  if (etiquetas.length === 1) return etiquetas[0];
  if (etiquetas.length === 2) return `${etiquetas[0]} y ${etiquetas[1]}`;
  return `${etiquetas.slice(0, -1).join(", ")} y ${etiquetas[etiquetas.length - 1]}`;
}

/**
 * Días de la clase (o de la selección del formulario) que caen fuera del
 * horario de atención configurado para ESE día. Sin horarios cargados -> [].
 */
export function diasFueraDeHorario(
  dias: readonly number[],
  hora: string,
  duracionMin: number,
  horarios: Horarios | null | undefined,
): number[] {
  if (!horarios) return [];
  return normalizarDiasSemana(dias).filter(
    (dia) => !dentroDeHorarioDia(horarios, dia, hora, duracionMin).ok,
  );
}

/**
 * Aviso (no bloqueante) con los días fuera del horario de atención y la franja
 * de cada uno: "⚠️ Fuera del horario el sábado (9:00-13:00)". Si hay varios,
 * se listan todos separados por coma. Null si no hay días fuera o no hay
 * horarios configurados.
 */
export function avisoFueraDeHorario(
  dias: readonly number[],
  hora: string,
  duracionMin: number,
  horarios: Horarios | null | undefined,
): string | null {
  if (!horarios) return null;
  const fuera = diasFueraDeHorario(dias, hora, duracionMin, horarios);
  if (fuera.length === 0) return null;
  const detalle = fuera
    .map(
      (dia) =>
        `el ${etiquetaDiaSemana(dia).toLowerCase()} (${franjaHorariaDeDia(horarios, dia)})`,
    )
    .join(", ");
  return `⚠️ Fuera del horario ${detalle}`;
}

/**
 * True si el mensaje de error de PostgREST indica que la columna `dias_semana`
 * todavía no existe (SQL de la Ronda 9 sin correr). Permite degradar a
 * `dia_semana` como único día.
 */
export function faltaColumnaDias(mensaje: string | null | undefined): boolean {
  const texto = (mensaje ?? "").toLowerCase();
  return (
    texto.includes("dias_semana") &&
    (texto.includes("does not exist") || texto.includes("schema cache"))
  );
}

/** Lugares libres de una clase: nunca negativo. */
export function cupoDisponible(cupo: number, inscriptos: number): number {
  return Math.max(0, cupo - inscriptos);
}

/** True si la clase ya no tiene lugares (cupo agotado o sin cupo). */
export function claseLlena(cupo: number, inscriptos: number): boolean {
  return cupoDisponible(cupo, inscriptos) === 0;
}

/**
 * Copia ordenada por día de la semana y luego por hora (comparación de strings
 * HH:MM). No muta la entrada.
 */
export function clasesOrdenadas<T extends { dia_semana: number; hora: string }>(
  clases: readonly T[],
): T[] {
  return [...clases].sort(
    (a, b) => a.dia_semana - b.dia_semana || a.hora.localeCompare(b.hora),
  );
}

/**
 * Clases que se dictan el día de `hoy` (YYYY-MM-DD), respetando `dias_semana`
 * con fallback a `dia_semana`. Una fecha inválida no tiene día de semana
 * calculable: devuelve [] (mismo criterio defensivo que el resto del dominio).
 */
export function clasesDeHoy<
  T extends { dia_semana: number; dias_semana?: readonly number[] | null },
>(clases: readonly T[], hoy: string): T[] {
  const dia = diaDeSemana(hoy);
  if (dia === null) return [];
  return clases.filter((clase) => diasDeClase(clase).includes(dia));
}
