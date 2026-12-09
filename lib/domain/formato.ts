// lib/domain/formato.ts
//
// Formatos de dinero (ARS) y fechas en español argentino. Extraídos de los
// helpers inline duplicados en los pages (spec R4 / plan maestro Fase 2):
// el comportamiento de salida se conserva tal cual.

/** Monto en pesos argentinos: `$1.234` (toLocaleString es-AR). */
export function formatARS(n: number): string {
  return `$${Number(n || 0).toLocaleString("es-AR")}`;
}

/** Fecha ISO (yyyy-mm-dd o datetime) a dd/mm/aaaa. Vacío si no hay fecha. */
export function formatFecha(iso: string): string {
  if (!iso) return "";
  const [y, m, dd] = iso.split("T")[0].split("-");
  return `${dd}/${m}/${y}`;
}

/**
 * Hora "HH:MM" a partir de "HH:MM" o "HH:MM:SS". La columna `turnos.hora` es
 * `time` y Supabase la devuelve con segundos ("14:00:00"); la agenda y el
 * dashboard solo muestran horas y minutos. Un valor que no empieza con HH:MM se
 * devuelve tal cual para no romper la vista.
 */
export function formatHora(hora: string): string {
  if (!hora) return "";
  const match = /^(\d{1,2}):(\d{2})/.exec(hora.trim());
  if (!match) return hora;
  return `${match[1].padStart(2, "0")}:${match[2]}`;
}

/**
 * Fecha de hoy en America/Argentina/Buenos_Aires como YYYY-MM-DD.
 * `toISOString()` usa UTC: después de las 21:00 locales devuelve el día
 * siguiente y corre "Hoy"/"Mañana" y las ventanas de 7 días. Este helper evita
 * ese corrimiento sin tocar la aritmética de fechas del dominio (que trabaja
 * sobre strings YYYY-MM-DD).
 */
function fechaArgentinaDesdeDate(fecha: Date): string {
  const partes = new Intl.DateTimeFormat("en-CA", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(fecha);
  const anio = partes.find((p) => p.type === "year")?.value ?? "";
  const mes = partes.find((p) => p.type === "month")?.value ?? "";
  const dia = partes.find((p) => p.type === "day")?.value ?? "";
  return `${anio}-${mes}-${dia}`;
}

/** Fecha de hoy en America/Argentina/Buenos_Aires como YYYY-MM-DD. */
export function hoyArgentina(): string {
  return fechaArgentinaDesdeDate(new Date());
}

/**
 * Hora actual en America/Argentina/Buenos_Aires como "HH:MM". Se usa para
 * deshabilitar las franjas de hoy que ya pasaron, sin depender del huso del
 * navegador. `ahora` es inyectable para tests deterministas.
 */
export function horaArgentina(ahora: Date = new Date()): string {
  const partes = new Intl.DateTimeFormat("en-GB", {
    timeZone: "America/Argentina/Buenos_Aires",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(ahora);
  const hh = partes.find((p) => p.type === "hour")?.value ?? "00";
  const mm = partes.find((p) => p.type === "minute")?.value ?? "00";
  return `${hh.padStart(2, "0")}:${mm.padStart(2, "0")}`;
}

/**
 * Convierte un timestamp ISO a fecha YYYY-MM-DD en America/Argentina/Buenos_Aires.
 * Las fechas date-only (YYYY-MM-DD) se devuelven tal cual: no tienen hora y
 * convertirlas las correría un día. Un valor inválido devuelve "".
 */
export function fechaArgentina(iso: string): string {
  if (!iso) return "";
  if (/^\d{4}-\d{2}-\d{2}$/.test(iso)) return iso;
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  return fechaArgentinaDesdeDate(fecha);
}

/** Fecha+ hora es-AR: dd/mm/aaaa hh:mm (mismo formato que la vista seguimiento). */
export function formatFechaHora(iso: string): string {
  return new Date(iso).toLocaleString("es-AR", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * Fecha y hora de un timestamp ISO en America/Argentina/Buenos_Aires como
 * "dd/mm/aaaa HH:MM". Las páginas públicas (seguimiento) no deben depender del
 * huso del navegador ni del server. Un valor inválido devuelve "".
 */
export function formatFechaHoraArgentina(iso: string): string {
  if (!iso) return "";
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return "";
  const partes = new Intl.DateTimeFormat("es-AR", {
    timeZone: "America/Argentina/Buenos_Aires",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(fecha);
  const get = (tipo: string) =>
    partes.find((parte) => parte.type === tipo)?.value ?? "";
  return `${get("day")}/${get("month")}/${get("year")} ${get("hour")}:${get("minute")}`;
}
