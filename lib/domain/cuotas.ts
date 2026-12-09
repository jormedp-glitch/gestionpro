// lib/domain/cuotas.ts
//
// Reglas de vencimiento de cuotas (issue #78). Dominio puro y determinista:
// fechas YYYY-MM-DD, matemática en UTC (sin corrimientos de zona horaria) y
// `hoy` siempre inyectado por el caller — nada de Date.now() interno.
//
// El estado del cliente NO se lee de la columna `estado`: se deriva del
// `vence` al leer (features/clientes/data/clientes.ts), fuente única para
// badges, KPIs y alertas de cobro.

export type EstadoCuota = "activo" | "vence_pronto" | "vencido";

/** Días (inclusive) a partir de los cuales el vencimiento es "pronto". */
const DIAS_VENCE_PRONTO = 7;

const MS_POR_DIA = 86_400_000;

/** Convierte YYYY-MM-DD a días desde epoch UTC; null si no es una fecha real. */
function aDiasUTC(fecha: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(fecha);
  if (!match) return null;
  const anio = Number(match[1]);
  const mes = Number(match[2]);
  const dia = Number(match[3]);
  const ms = Date.UTC(anio, mes - 1, dia);
  const fechaUTC = new Date(ms);
  // Round-trip: descarta fechas imposibles (p. ej. 2026-02-30).
  if (
    fechaUTC.getUTCFullYear() !== anio ||
    fechaUTC.getUTCMonth() !== mes - 1 ||
    fechaUTC.getUTCDate() !== dia
  ) {
    return null;
  }
  return ms / MS_POR_DIA;
}

/** Formatea días desde epoch UTC como YYYY-MM-DD. */
function aFechaISO(dias: number): string {
  const fecha = new Date(dias * MS_POR_DIA);
  const anio = String(fecha.getUTCFullYear()).padStart(4, "0");
  const mes = String(fecha.getUTCMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getUTCDate()).padStart(2, "0");
  return `${anio}-${mes}-${dia}`;
}

/** Suma 1 mes con clamp de fin de mes (31/01 → 28/02 o 29/02 bisiesto). */
function sumarUnMes(dias: number): number {
  const fecha = new Date(dias * MS_POR_DIA);
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth();
  const dia = fecha.getUTCDate();
  // Día 0 del mes siguiente al destino = último día del mes destino.
  const ultimoDiaDestino = new Date(Date.UTC(anio, mes + 2, 0)).getUTCDate();
  return Date.UTC(anio, mes + 1, Math.min(dia, ultimoDiaDestino)) / MS_POR_DIA;
}

/**
 * Estado derivado del vencimiento (regla acordada 2026-09-14):
 * "vencido" si ya pasó · "vence_pronto" si vence en ≤ 7 días (incluye hoy) ·
 * "activo" si falta más de 7 días. `vence` null, vacío o inválido → "activo".
 */
export function estadoPorVencimiento(
  vence: string | null | undefined,
  hoy: string,
): EstadoCuota {
  const diasVence = aDiasUTC(vence ?? "");
  const diasHoy = aDiasUTC(hoy);
  if (diasVence === null || diasHoy === null) return "activo";
  const diferencia = diasVence - diasHoy;
  if (diferencia < 0) return "vencido";
  if (diferencia <= DIAS_VENCE_PRONTO) return "vence_pronto";
  return "activo";
}

/** Unidades de frecuencia de membresía (migración 0011). */
export type FrecuenciaUnidad = "dia" | "semana" | "mes" | "anio";

/** Suma `anios` años con clamp de fin de mes (29/02 → 28/02 no bisiesto). */
function sumarAnios(dias: number, anios: number): number {
  const fecha = new Date(dias * MS_POR_DIA);
  const anio = fecha.getUTCFullYear() + anios;
  const mes = fecha.getUTCMonth();
  const dia = fecha.getUTCDate();
  const ultimoDiaDestino = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return Date.UTC(anio, mes, Math.min(dia, ultimoDiaDestino)) / MS_POR_DIA;
}

/**
 * Próximo vencimiento al registrar el pago según la frecuencia de la
 * membresía (profesor/gimnasio). Si el `vence` ya pasó (o es
 * null/vacío/inválido) la base es hoy; si no, el `vence` actual. `intervalo`
 * es la cantidad de unidades a sumar (mínimo 1). Mismo criterio honesto de
 * fechas que el resto del módulo (UTC, sin Date.now()).
 */
export function proximoVencimientoPorFrecuencia(
  vence: string | null | undefined,
  hoy: string,
  unidad: FrecuenciaUnidad = "mes",
  intervalo = 1,
): string {
  const diasHoy = aDiasUTC(hoy);
  // Sin ancla válida no hay cálculo posible: se devuelve `hoy` sin cambios.
  if (diasHoy === null) return hoy;
  const diasVence = aDiasUTC(vence ?? "");
  const base = diasVence === null || diasVence < diasHoy ? diasHoy : diasVence;
  const paso = Math.max(1, Math.trunc(intervalo) || 1);

  if (unidad === "dia") return aFechaISO(base + paso);
  if (unidad === "semana") return aFechaISO(base + paso * 7);
  if (unidad === "anio") return aFechaISO(sumarAnios(base, paso));

  // Mes: se aplica `paso` veces el clamp de fin de mes.
  let dias = base;
  for (let i = 0; i < paso; i += 1) dias = sumarUnMes(dias);
  return aFechaISO(dias);
}

/**
 * Próximo vencimiento mensual (compatibilidad v1): el comportamiento previo
 * del pago de cuota. Delega en la frecuencia con unidad mes / intervalo 1.
 */
export function proximoVencimiento(
  vence: string | null | undefined,
  hoy: string,
): string {
  return proximoVencimientoPorFrecuencia(vence, hoy, "mes", 1);
}

/** Resta `meses` meses a una fecha en días UTC, con clamp de fin de mes. */
function restarMeses(dias: number, meses: number): number {
  const fecha = new Date(dias * MS_POR_DIA);
  const anio = fecha.getUTCFullYear();
  const mes = fecha.getUTCMonth();
  const dia = fecha.getUTCDate();
  const destino = new Date(Date.UTC(anio, mes - meses, 1));
  const ultimoDia = new Date(
    Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return (
    Date.UTC(
      destino.getUTCFullYear(),
      destino.getUTCMonth(),
      Math.min(dia, ultimoDia),
    ) / MS_POR_DIA
  );
}

/** Resta `anios` años a una fecha en días UTC, con clamp (29/02 → 28/02). */
function restarAnios(dias: number, anios: number): number {
  const fecha = new Date(dias * MS_POR_DIA);
  const anio = fecha.getUTCFullYear() - anios;
  const mes = fecha.getUTCMonth();
  const dia = fecha.getUTCDate();
  const ultimoDia = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate();
  return Date.UTC(anio, mes, Math.min(dia, ultimoDia)) / MS_POR_DIA;
}

/**
 * Inicio del período de la cuota que termina en `vence`, según la frecuencia
 * (un mes antes para "mes" 1, etc.). null si `vence` no es una fecha real.
 */
export function inicioPeriodoCuota(
  vence: string,
  unidad: FrecuenciaUnidad = "mes",
  intervalo = 1,
): string | null {
  const diasVence = aDiasUTC(vence);
  if (diasVence === null) return null;
  const paso = Math.max(1, Math.trunc(intervalo) || 1);
  if (unidad === "dia") return aFechaISO(diasVence - paso);
  if (unidad === "semana") return aFechaISO(diasVence - paso * 7);
  if (unidad === "anio") return aFechaISO(restarAnios(diasVence, paso));
  return aFechaISO(restarMeses(diasVence, paso));
}

export interface ProgresoCuota {
  /** 0..100 del período transcurrido. */
  porcentaje: number;
  estado: "al_dia" | "cerca" | "vencida";
  /** Días que faltan para el vence (negativo si ya venció). */
  diasRestantes: number;
  diasTranscurridos: number;
  diasPeriodo: number;
}

/**
 * Progreso del período de una cuota (para la barra del portal): días
 * transcurridos vs. días del período hasta el vencimiento. Verde al día,
 * amarillo a ≤7 días y rojo si venció. null sin vence válido.
 */
export function progresoCuota({
  vence,
  hoy,
  unidad = "mes",
  intervalo = 1,
}: {
  vence: string | null | undefined;
  hoy: string;
  unidad?: FrecuenciaUnidad;
  intervalo?: number;
}): ProgresoCuota | null {
  if (!vence) return null;
  const inicio = inicioPeriodoCuota(vence, unidad, intervalo);
  const diasVence = aDiasUTC(vence);
  const diasHoy = aDiasUTC(hoy);
  const diasInicio = inicio === null ? null : aDiasUTC(inicio);
  if (diasVence === null || diasHoy === null || diasInicio === null)
    return null;

  const diasPeriodo = Math.max(1, diasVence - diasInicio);
  const diasRestantes = diasVence - diasHoy;
  const transcurridos = Math.min(
    Math.max(diasHoy - diasInicio, 0),
    diasPeriodo,
  );
  const porcentaje = Math.min(
    100,
    Math.max(0, Math.round((transcurridos / diasPeriodo) * 100)),
  );
  const estado: ProgresoCuota["estado"] =
    diasRestantes < 0 ? "vencida" : diasRestantes <= 7 ? "cerca" : "al_dia";
  return {
    porcentaje,
    estado,
    diasRestantes,
    diasTranscurridos: transcurridos,
    diasPeriodo,
  };
}
