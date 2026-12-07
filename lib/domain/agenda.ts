// lib/domain/agenda.ts
//
// Agenda: ventana de planificación del dashboard (issue #187: próximos 7 días
// agrupados por día) y semana navegable de la agenda (issue #189). Dominio
// puro y determinista, con la misma convención de fechas que
// lib/domain/cuotas.ts: strings YYYY-MM-DD, matemática en UTC (sin
// corrimientos de zona horaria) y `hoy` inyectado por el caller — nada de
// Date.now() interno.

/** Días que cubre la ventana por defecto del dashboard (hoy incluido). */
const DIAS_VENTANA = 7;

const MS_POR_DIA = 86_400_000;

/** Nombres de día en español, indexados por getUTCDay() (0 = domingo). */
const DIAS_SEMANA = [
  "Domingo",
  "Lunes",
  "Martes",
  "Miércoles",
  "Jueves",
  "Viernes",
  "Sábado",
] as const;

/** Etiquetas cortas del strip semanal, mismo índice que DIAS_SEMANA. */
const DIAS_SEMANA_CORTOS = [
  "DOM",
  "LUN",
  "MAR",
  "MIÉ",
  "JUE",
  "VIE",
  "SÁB",
] as const;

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

/** Suma días a una fecha YYYY-MM-DD; null si la base no es una fecha real. */
function sumarDiasUTC(fecha: string, dias: number): string | null {
  const base = aDiasUTC(fecha);
  return base === null ? null : aFechaISO(base + dias);
}

/**
 * Suma (o resta, con `n` negativo) días a una fecha YYYY-MM-DD con aritmética
 * UTC pura (issue #189: navegación semanal de la agenda). Una fecha base
 * inválida no tiene cálculo posible: se devuelve tal cual, mismo criterio
 * defensivo que `proximoVencimiento` de cuotas.
 */
export function sumarDias(fecha: string, n: number): string {
  return sumarDiasUTC(fecha, n) ?? fecha;
}

/**
 * Diferencia en días entre dos fechas YYYY-MM-DD (`hasta - desde`).
 * Aritmética UTC pura, sin depender del huso del servidor. Si alguna fecha es
 * inválida devuelve 0 (mismo criterio defensivo que el resto del módulo).
 */
export function diasEntreFechas(desde: string, hasta: string): number {
  const a = aDiasUTC(desde);
  const b = aDiasUTC(hasta);
  if (a === null || b === null) return 0;
  return b - a;
}

/** Máximo de repeticiones semanales permitidas en un alta (≈1 año). */
export const MAX_REPETICIONES = 60;

/**
 * Fechas de una serie semanal: [fecha, fecha+7d, fecha+14d, ...] (veces
 * fechas). Devuelve [] si `veces` no es un entero positivo o si `fecha` no es
 * una fecha real (YYYY-MM-DD).
 *
 * OJO: no se usa `sumarDias` para esto — devuelve la misma fecha cuando la
 * base es inválida y duplicaría turnos en el mismo día.
 */
export function fechasRecurrentes(fecha: string, veces: number): string[] {
  if (!Number.isInteger(veces) || veces <= 0) return [];
  if (aDiasUTC(fecha) === null) return [];
  if (veces === 1) return [fecha];
  const fechas: string[] = [];
  for (let i = 0; i < veces; i++) {
    const dia = sumarDiasUTC(fecha, i * 7);
    // Con base válida nunca falla; el guard evita fechas incompletas.
    if (dia === null) return [];
    fechas.push(dia);
  }
  return fechas;
}

/**
 * Día de la semana (0=domingo, 1=lunes, ... 6=sábado) de una fecha
 * YYYY-MM-DD; null si la fecha no es real.
 */
export function diaDeSemana(fecha: string): number | null {
  const dias = aDiasUTC(fecha);
  if (dias === null) return null;
  return new Date(dias * MS_POR_DIA).getUTCDay();
}

/** Días 1..6 (lunes..sábado) únicos y ordenados; descarta valores inválidos. */
function diasValidos(dias: readonly number[]): number[] {
  return [...new Set(dias)]
    .filter((d) => Number.isInteger(d) && d >= 1 && d <= 6)
    .sort((a, b) => a - b);
}

/**
 * Fechas de las próximas `semanas` semanas en los días elegidos (1=lunes ...
 * 6=sábado). Incluye solo fechas >= `fechaInicio`, así una serie que arranca
 * a mitad de semana no genera días anteriores. Sin días válidos devuelve [].
 */
export function fechasSemanalesPorDias(
  fechaInicio: string,
  dias: readonly number[],
  semanas: number,
): string[] {
  if (!Number.isInteger(semanas) || semanas <= 0) return [];
  const seleccionados = diasValidos(dias);
  if (seleccionados.length === 0) return [];
  const inicio = aDiasUTC(fechaInicio);
  if (inicio === null) return [];
  const diaInicio = new Date(inicio * MS_POR_DIA).getUTCDay();
  const lunes = inicio - ((diaInicio + 6) % 7);
  const fechas: string[] = [];
  for (let semana = 0; semana < semanas; semana += 1) {
    for (const dia of seleccionados) {
      const fecha = aFechaISO(lunes + semana * 7 + (dia - 1));
      if (fecha >= fechaInicio) fechas.push(fecha);
    }
  }
  return [...new Set(fechas)].sort();
}

/**
 * Fechas desde `fechaInicio` hasta `hasta` (inclusive) en los días elegidos.
 * Pensado para "hasta fin de mes"; no genera fechas fuera del rango.
 */
export function fechasHastaPorDias(
  fechaInicio: string,
  dias: readonly number[],
  hasta: string,
): string[] {
  const inicio = aDiasUTC(fechaInicio);
  const fin = aDiasUTC(hasta);
  if (inicio === null || fin === null || fin < inicio) return [];
  const diaInicio = new Date(inicio * MS_POR_DIA).getUTCDay();
  const lunes = inicio - ((diaInicio + 6) % 7);
  const semanas = Math.floor((fin - lunes) / 7) + 1;
  return fechasSemanalesPorDias(fechaInicio, dias, semanas).filter(
    (fecha) => fecha <= hasta,
  );
}

/**
 * Los 7 días de la semana (lunes a domingo) que contiene `fecha`, con etiqueta
 * corta en español y número de día (issue #189: strip semanal de la agenda).
 * Una fecha inválida no tiene semana calculable: devuelve [].
 */
export function diasDeLaSemana(
  fecha: string,
): Array<{ fecha: string; etiqueta: string; numeroDia: string }> {
  const dias = aDiasUTC(fecha);
  if (dias === null) return [];
  // getUTCDay() usa 0 = domingo; se corre para que la semana arranque lunes.
  const diaSemana = new Date(dias * MS_POR_DIA).getUTCDay();
  const lunes = sumarDias(fecha, -((diaSemana + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => {
    const dia = sumarDias(lunes, i);
    return {
      fecha: dia,
      etiqueta: DIAS_SEMANA_CORTOS[(i + 1) % 7],
      numeroDia: dia.slice(8, 10),
    };
  });
}

/**
 * Etiqueta del grupo de un día: "Hoy", "Mañana" o "Miércoles 30/09".
 * Una fecha inválida se muestra tal cual (no hay día de semana calculable).
 */
function etiquetaDia(fecha: string, hoy: string): string {
  if (fecha === hoy) return "Hoy";
  if (fecha === sumarDiasUTC(hoy, 1)) return "Mañana";
  const dias = aDiasUTC(fecha);
  if (dias === null) return fecha;
  const nombre = DIAS_SEMANA[new Date(dias * MS_POR_DIA).getUTCDay()];
  return `${nombre} ${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`;
}

/**
 * Turnos dentro de la ventana [hoy, hoy + dias - 1] (comparación de strings
 * YYYY-MM-DD, sin timezone), ordenados por fecha y luego por hora. Con `hoy`
 * inválido no hay ventana calculable: devuelve [] (mismo criterio defensivo
 * que las cuotas). No muta la entrada.
 */
export function proximosTurnos<T extends { fecha: string; hora: string }>(
  turnos: readonly T[],
  hoy: string,
  dias = DIAS_VENTANA,
): T[] {
  const fin = sumarDiasUTC(hoy, dias - 1);
  if (fin === null) return [];
  return [...turnos]
    .filter((t) => t.fecha >= hoy && t.fecha <= fin)
    .sort(
      (a, b) => a.fecha.localeCompare(b.fecha) || a.hora.localeCompare(b.hora),
    );
}

/**
 * Agrupa los turnos por fecha presente, con los grupos en orden ascendente.
 * Conserva el orden interno de cada grupo (el caller ya los ordena por hora
 * con `proximosTurnos`). La etiqueta de cada grupo sale de `etiquetaDia`.
 */
export function agruparTurnosPorDia<T extends { fecha: string }>(
  turnos: readonly T[],
  hoy: string,
): Array<{ fecha: string; etiqueta: string; turnos: T[] }> {
  const porFecha = new Map<string, T[]>();
  for (const turno of turnos) {
    const grupo = porFecha.get(turno.fecha);
    if (grupo) {
      grupo.push(turno);
    } else {
      porFecha.set(turno.fecha, [turno]);
    }
  }
  return [...porFecha.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([fecha, turnosDelDia]) => ({
      fecha,
      etiqueta: etiquetaDia(fecha, hoy),
      turnos: turnosDelDia,
    }));
}
