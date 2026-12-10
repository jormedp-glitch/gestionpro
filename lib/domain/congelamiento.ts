// lib/domain/congelamiento.ts
//
// Reglas del congelamiento de cuota (Fase 4). Dominio puro y determinista: sin
// Next ni Supabase. Congelar pausa el vencimiento; descongelar corre el
// vencimiento por los días que estuvo congelada (los períodos pagados no se
// pierden). Una cuota congelada nunca se lee como vencida.

import { diasEntreFechas, sumarDias } from "./agenda";
import { estadoPorVencimiento } from "./cuotas";

export type EstadoAlumno =
  "congelada" | "activo" | "vence_pronto" | "vencido" | "sin_vencimiento";

/**
 * Estado del alumno: el congelamiento tiene precedencia sobre el vencimiento
 * (una cuota congelada no se alerta como vencida). Sin `vence` cae en
 * "sin_vencimiento"; si hay vence, delega en `estadoPorVencimiento`.
 */
export function estadoAlumno(
  {
    vence,
    congelado_desde,
  }: {
    vence: string | null | undefined;
    congelado_desde: string | null | undefined;
  },
  hoy: string,
): EstadoAlumno {
  if (congelado_desde) return "congelada";
  if (!vence) return "sin_vencimiento";
  return estadoPorVencimiento(vence, hoy);
}

/**
 * Días congelados entre `desde` y `hasta` (hasta - desde), nunca negativos.
 * Mismo día → 0. Fechas inválidas → 0 (criterio defensivo de agenda).
 */
export function diasCongelados(desde: string, hasta: string): number {
  return Math.max(0, diasEntreFechas(desde, hasta));
}

/** Nuevo vencimiento al descongelar: suma los días congelados al vence actual. */
export function nuevoVencimientoCongelado(
  vence: string | null,
  dias: number,
): string | null {
  return vence ? sumarDias(vence, dias) : null;
}
