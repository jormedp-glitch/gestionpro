// lib/domain/caja.ts
//
// Dominio puro de la Caja: períodos Hoy/Semana/Mes, aritmética de fechas
// YYYY-MM-DD en UTC y filtros por rango. Sin DB ni Date.now(): el caller
// inyecta `hoy`/`ancla` (misma convención que agenda/cuotas). Las fechas
// visibles ya vienen calculadas en America/Argentina/Buenos_Aires.

import { diasDeLaSemana, sumarDias } from "@/lib/domain/agenda";
import { formatFecha } from "@/lib/domain/formato";

export type PeriodoCaja = "hoy" | "semana" | "mes";

export interface RangoCaja {
  desde: string;
  hasta: string;
  etiqueta: string;
}

const MESES = [
  "enero",
  "febrero",
  "marzo",
  "abril",
  "mayo",
  "junio",
  "julio",
  "agosto",
  "septiembre",
  "octubre",
  "noviembre",
  "diciembre",
] as const;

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

/** Primer día del mes de `fecha` (YYYY-MM-01); fecha inválida → "". */
export function primerDiaMes(fecha: string): string {
  const dias = aDiasUTC(fecha);
  if (dias === null) return "";
  const d = new Date(dias * MS_POR_DIA);
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(
    d.getUTCMonth() + 1,
  ).padStart(2, "0")}-01`;
}

/** Último día del mes de `fecha`; fecha inválida → "". */
export function ultimoDiaMes(fecha: string): string {
  const dias = aDiasUTC(fecha);
  if (dias === null) return "";
  const d = new Date(dias * MS_POR_DIA);
  const ultimo = new Date(
    Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(
    d.getUTCMonth() + 1,
  ).padStart(2, "0")}-${String(ultimo).padStart(2, "0")}`;
}

/** Suma `n` meses con clamp de fin de mes (31/01 + 1 → 28/02). */
export function sumarMeses(fecha: string, n: number): string {
  const dias = aDiasUTC(fecha);
  if (dias === null) return fecha;
  const d = new Date(dias * MS_POR_DIA);
  const anio = d.getUTCFullYear();
  const mes = d.getUTCMonth();
  const dia = d.getUTCDate();
  const destino = new Date(Date.UTC(anio, mes + n, 1));
  const ultimo = new Date(
    Date.UTC(destino.getUTCFullYear(), destino.getUTCMonth() + 1, 0),
  ).getUTCDate();
  return `${String(destino.getUTCFullYear()).padStart(4, "0")}-${String(
    destino.getUTCMonth() + 1,
  ).padStart(2, "0")}-${String(Math.min(dia, ultimo)).padStart(2, "0")}`;
}

/**
 * Rango visible para el período, con etiqueta en español. El ancla define el
 * día/semana/mes que se está mirando; las flechas la desplazan.
 */
export function rangoPeriodo(periodo: PeriodoCaja, ancla: string): RangoCaja {
  if (periodo === "hoy") {
    return {
      desde: ancla,
      hasta: ancla,
      etiqueta: `Hoy · ${formatFecha(ancla)}`,
    };
  }

  if (periodo === "semana") {
    const semana = diasDeLaSemana(ancla);
    if (semana.length === 0) {
      return { desde: ancla, hasta: ancla, etiqueta: ancla };
    }
    const desde = semana[0].fecha;
    const hasta = semana[6].fecha;
    // Compacto para mobile: el año se muestra una sola vez al final.
    const desdeCorto = `${desde.slice(8, 10)}/${desde.slice(5, 7)}`;
    return {
      desde,
      hasta,
      etiqueta: `Semana del ${desdeCorto} al ${formatFecha(hasta)}`,
    };
  }

  const desde = primerDiaMes(ancla);
  const hasta = ultimoDiaMes(ancla);
  if (!desde || !hasta) {
    return { desde: ancla, hasta: ancla, etiqueta: ancla };
  }
  const [anio, mes] = desde.split("-");
  const nombre = MESES[Number(mes) - 1] ?? "";
  const etiqueta = `${nombre} ${anio}`;
  return {
    desde,
    hasta,
    etiqueta: etiqueta.charAt(0).toUpperCase() + etiqueta.slice(1),
  };
}

/** Mueve el ancla del período: un día, una semana o un mes. */
export function desplazarAncla(
  periodo: PeriodoCaja,
  ancla: string,
  delta: number,
): string {
  if (periodo === "hoy") return sumarDias(ancla, delta);
  if (periodo === "semana") return sumarDias(ancla, delta * 7);
  return sumarMeses(ancla, delta);
}

/** True si `fecha` (YYYY-MM-DD) cae dentro del rango inclusivo. */
export function enRango(fecha: string, desde: string, hasta: string): boolean {
  return fecha >= desde && fecha <= hasta;
}

/** Suma los montos de los movimientos que caen en el rango. */
export function totalEnRango<
  T extends { fecha: string; monto: number | string | null | undefined },
>(movimientos: readonly T[], desde: string, hasta: string): number {
  return movimientos
    .filter((m) => enRango(m.fecha, desde, hasta))
    .reduce((total, m) => total + Number(m.monto || 0), 0);
}

/** Categorías de gasto que ofrece la Caja (D). */
export const CATEGORIAS_GASTO = [
  "Insumos",
  "Alquiler",
  "Sueldos",
  "Servicios",
  "Otros",
] as const;

export type CategoriaGasto = (typeof CATEGORIAS_GASTO)[number];

export type TipoMovimientoCaja = "ingreso" | "gasto";

/** Movimiento unificado que consume la lista de Caja. */
export interface MovimientoCaja {
  tipo: TipoMovimientoCaja;
  id: string;
  fecha: string;
  descripcion: string;
  monto: number;
  medioPago: string | null;
  creado: string | null;
  categoria: CategoriaGasto | null;
  icono: string;
}

const ETIQUETAS_MEDIO_PAGO: Record<string, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  mercadopago: "Mercado Pago",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

/** Etiqueta visible del medio de pago; desconocido → capitalizado. */
export function etiquetaMedioPago(medio: string | null | undefined): string {
  if (!medio) return "";
  return (
    ETIQUETAS_MEDIO_PAGO[medio] ??
    medio.charAt(0).toUpperCase() + medio.slice(1)
  );
}

/**
 * Normaliza la categoría del gasto. Si la columna viene vacía (filas viejas),
 * intenta inferirla del prefijo de la descripción; si no, cae en "Otros".
 */
export function normalizarCategoriaGasto(
  categoria: string | null | undefined,
  descripcion: string,
): CategoriaGasto {
  const normalizada = CATEGORIAS_GASTO.find(
    (c) => c.toLowerCase() === (categoria ?? "").trim().toLowerCase(),
  );
  if (normalizada) return normalizada;

  const texto = descripcion.trim().toLowerCase();
  const prefijo = CATEGORIAS_GASTO.find((c) =>
    texto.startsWith(c.toLowerCase()),
  );
  return prefijo ?? "Otros";
}

/** Ícono de la categoría de gasto. */
export function iconoCategoriaGasto(
  categoria: string | null | undefined,
): string {
  switch (categoria) {
    case "Insumos":
      return "📦";
    case "Alquiler":
      return "🏠";
    case "Sueldos":
      return "👥";
    case "Servicios":
      return "💡";
    default:
      return "🧾";
  }
}

/** Ícono del ingreso según su concepto (sin categoría en cobros). */
export function iconoIngreso(concepto: string | null | undefined): string {
  const texto = (concepto ?? "").toLowerCase();
  if (texto.includes("reparaci")) return "🔧";
  if (texto.includes("cuota")) return "🎓";
  if (
    texto.includes("color") ||
    texto.includes("corte") ||
    texto.includes("peinado")
  ) {
    return "✂️";
  }
  return "💵";
}

/**
 * Mezcla cobros + gastos en una lista única, con descripción/ícono/medio de
 * pago y orden por fecha descendente (desempate por created_at). Los importes
 * quedan como números para que la lista y los KPIs sumen exactamente igual.
 */
export function construirMovimientos(
  cobros: readonly {
    id: string;
    fecha: string;
    monto: number | string | null | undefined;
    concepto: string | null;
    medio_pago: string;
    created_at: string;
  }[],
  gastos: readonly {
    id: string;
    fecha: string;
    monto: number | string | null | undefined;
    descripcion: string;
    medio_pago?: string | null;
    categoria?: string | null;
    created_at?: string | null;
  }[],
): MovimientoCaja[] {
  const ingresos: MovimientoCaja[] = cobros.map((c) => ({
    tipo: "ingreso",
    id: c.id,
    fecha: c.fecha,
    descripcion: c.concepto?.trim() || "Cobro",
    monto: Number(c.monto || 0),
    medioPago: c.medio_pago || null,
    creado: c.created_at || null,
    categoria: null,
    icono: iconoIngreso(c.concepto),
  }));

  const egresos: MovimientoCaja[] = gastos.map((g) => {
    const categoria = normalizarCategoriaGasto(g.categoria, g.descripcion);
    return {
      tipo: "gasto",
      id: g.id,
      fecha: g.fecha,
      descripcion: g.descripcion,
      monto: Number(g.monto || 0),
      medioPago: g.medio_pago || null,
      creado: g.created_at || null,
      categoria,
      icono: iconoCategoriaGasto(categoria),
    };
  });

  return [...ingresos, ...egresos].sort((a, b) => {
    const fecha = b.fecha.localeCompare(a.fecha);
    if (fecha !== 0) return fecha;
    return (b.creado ?? "").localeCompare(a.creado ?? "");
  });
}

/** Fecha ISO date-only válida (para defensas de UI). */
export function esFechaISO(fecha: string): boolean {
  return aDiasUTC(fecha) !== null;
}

/** Utilidad interna exportada para tests deterministas. */
export function fechaDesdeDias(dias: number): string {
  return aFechaISO(dias);
}
