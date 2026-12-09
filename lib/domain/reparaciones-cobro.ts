// lib/domain/reparaciones-cobro.ts
//
// Reglas de cobro de reparaciones (sin DB nueva): el saldo de un equipo es
// `presupuesto - suma de cobros imputados a ese equipo_id` (todos scopeados al
// negocio por el caller). Vive en el dominio para que la UI y las Server
// Actions usen EXACTAMENTE el mismo cálculo y nadie pueda saltear la regla de
// entrega por un camino distinto.

/** Cobro mínimo que participa del cálculo (monto ya numérico). */
export interface CobroMonto {
  monto: number;
}

export interface SaldoReparacion {
  /** Presupuesto normalizado (0 si es null/vacío/negativo). */
  presupuesto: number;
  /** Suma de cobros imputados al equipo. */
  pagado: number;
  /** Deuda pendiente (nunca negativa; un sobrepago se muestra como 0). */
  saldo: number;
}

/** Normaliza un monto a número no negativo (null/NaN → 0). */
function monto(valor: number | null | undefined): number {
  const n = Number(valor ?? 0);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/**
 * Calcula el saldo de una reparación a partir de su presupuesto y de los
 * cobros con su `equipo_id`. Un presupuesto null/vacío o $0 deja saldo 0.
 */
export function calcularSaldoReparacion({
  presupuesto,
  cobros,
}: {
  presupuesto: number | null | undefined;
  cobros: ReadonlyArray<CobroMonto>;
}): SaldoReparacion {
  const total = monto(presupuesto);
  const pagado = cobros.reduce((acumulado, cobro) => {
    return acumulado + monto(cobro.monto);
  }, 0);
  return {
    presupuesto: total,
    pagado,
    saldo: Math.max(0, total - pagado),
  };
}

/**
 * Regla única de entrega: se puede entregar si no hay saldo o si el dueño
 * confirmó explícitamente entregar con deuda.
 */
export function puedeEntregarConSaldo(
  saldo: number,
  conDeuda: boolean,
): boolean {
  return monto(saldo) <= 0 || conDeuda;
}

export type EstadoCobroReparacion =
  "sin_presupuesto" | "pendiente" | "sena" | "cobrado";

/**
 * Estado visible de cobro: sin presupuesto, pendiente (nada cobrado), seña
 * (algo cobrado con saldo) o cobrado (saldo 0).
 */
export function estadoCobroReparacion({
  presupuesto,
  pagado,
  saldo,
}: SaldoReparacion): EstadoCobroReparacion {
  if (presupuesto <= 0 && pagado <= 0) return "sin_presupuesto";
  if (saldo <= 0) return "cobrado";
  if (pagado > 0) return "sena";
  return "pendiente";
}

/** Concepto uniforme de los cobros imputados a una reparación. */
export function conceptoReparacion(numeroOrden: string): string {
  return `Reparación N° ${numeroOrden}`;
}

/**
 * Estados iniciales en los que un equipo sin presupuesto se puede cobrar como
 * "revisión" (monto libre). La revisión cuenta como seña: se imputa al equipo
 * y `calcularSaldoReparacion` la resta si después se carga un presupuesto.
 */
export const ESTADOS_REVISION = [
  "recibido",
  "en_diagnostico",
  "sin_reparacion",
] as const;

/** True si el estado permite cobrar la revisión (equipo sin presupuesto). */
export function esEstadoRevision(estado: string | null | undefined): boolean {
  return (
    estado != null && (ESTADOS_REVISION as readonly string[]).includes(estado)
  );
}

/**
 * True si el equipo no tiene presupuesto (null o $0) y está en un estado donde
 * se cobra la revisión. Es la condición única para mostrar/habilitar "Cobrar
 * revisión" y para que las Server Actions acepten ese cobro sin cap de saldo.
 */
export function puedeCobrarRevision(
  presupuesto: number | null | undefined,
  estado: string | null | undefined,
): boolean {
  const total = Number(presupuesto ?? 0);
  return (presupuesto == null || total <= 0) && esEstadoRevision(estado);
}

/** Concepto uniforme del cobro de una revisión. */
export function conceptoRevision(numeroOrden: string): string {
  return `Revisión N° ${numeroOrden}`;
}
