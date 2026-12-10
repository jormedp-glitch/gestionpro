// lib/domain/clases.ts
//
// Clases grupales del gimnasio (Fase 4). Dominio puro y determinista: sin Next
// ni Supabase. Una clase es una actividad semanal con día fijo (0=domingo ...
// 6=sábado), hora y cupo; sus inscriptos se cuentan contra el cupo. La misma
// convención de fechas YYYY-MM-DD y `hoy` inyectado que lib/domain/agenda.ts.

import { diaDeSemana } from "./agenda";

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

/** True si el valor es un entero en 0..6 (día de la semana válido). */
export function esDiaSemana(v: number): boolean {
  return Number.isInteger(v) && v >= 0 && v <= 6;
}

/** Etiqueta del día ("Domingo".."Sábado"); "" si el día es inválido. */
export function etiquetaDiaSemana(dia: number): string {
  return esDiaSemana(dia) ? DIAS_SEMANA[dia] : "";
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
 * Clases que se dictan el día de `hoy` (YYYY-MM-DD). Una fecha inválida no
 * tiene día de semana calculable: devuelve [] (mismo criterio defensivo que el
 * resto del dominio).
 */
export function clasesDeHoy<T extends { dia_semana: number }>(
  clases: readonly T[],
  hoy: string,
): T[] {
  const dia = diaDeSemana(hoy);
  if (dia === null) return [];
  return clases.filter((clase) => clase.dia_semana === dia);
}
