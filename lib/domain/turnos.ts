// lib/domain/turnos.ts
//
// Prefill del alta de turno desde una reparación (issue #180) y catálogo de
// tipos de turno/tarea (Paso C): en el taller el turno natural es el
// retiro/entrega del equipo, y las tareas sueltas necesitan un tipo.

export const TIPOS_TURNO = [
  "turno",
  "trae_equipo",
  "retiro",
  "visita",
  "compra",
] as const;

export type TipoTurno = (typeof TIPOS_TURNO)[number];

export const ETIQUETAS_TIPO_TURNO: Record<TipoTurno, string> = {
  turno: "Turno",
  trae_equipo: "Trae equipo",
  retiro: "Retiro",
  visita: "Visita",
  compra: "Compra",
};

export const ICONO_TIPO_TURNO: Record<TipoTurno, string> = {
  turno: "📅",
  trae_equipo: "📦",
  retiro: "🚚",
  visita: "📍",
  compra: "🛒",
};

export function esTipoTurno(valor: string): valor is TipoTurno {
  return (TIPOS_TURNO as readonly string[]).includes(valor);
}

/**
 * Un turno de una serie se cancela en bloque solo si es de hoy en adelante y
 * no está resuelto (completado / no_asistio). Los turnos pasados no se tocan.
 * `hoy` llega en fecha argentina (YYYY-MM-DD).
 */
export function esCancelableEnSerie(
  fecha: string,
  estado: string | null | undefined,
  hoy: string,
): boolean {
  return fecha >= hoy && estado !== "completado" && estado !== "no_asistio";
}

/**
 * Arma los valores iniciales del alta de turno desde el equipo: cliente y
 * teléfono salen del join; el servicio describe el retiro/entrega (sin
 * espacios dobles cuando falta marca/modelo) y las notas referencian el
 * número de orden para poder cruzar el turno con la reparación.
 */
export function valoresTurnoDesdeEquipo(equipo: {
  numero_orden: string;
  categoria: string;
  marca: string | null;
  modelo: string | null;
  clientes: { nombre: string; telefono: string } | null;
}): {
  clienteNombre: string;
  telefono: string;
  servicio: string;
  notas: string;
} {
  const detalle = [equipo.marca ?? "", equipo.modelo ?? ""]
    .filter(Boolean)
    .join(" ");
  const servicio = ["Retiro/Entrega", equipo.categoria, detalle]
    .filter(Boolean)
    .join(" ");
  return {
    clienteNombre: equipo.clientes?.nombre ?? "",
    telefono: equipo.clientes?.telefono ?? "",
    servicio,
    notas: `Reparación ${equipo.numero_orden}`,
  };
}
