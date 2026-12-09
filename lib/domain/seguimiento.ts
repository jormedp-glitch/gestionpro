// lib/domain/seguimiento.ts
//
// Dominio puro del seguimiento público del taller (Ronda 3b): frase destacada
// por estado, barra de progreso de 5 pasos con fechas del historial y
// mensajes humanos por evento (nunca notas internas).

import { formatARS, formatFecha } from "./formato";

/** Frase destacada y simple del estado actual (arriba del seguimiento). */
export function fraseEstadoSeguimiento(
  estado: string,
  opciones: { saldo: number; fechaEntrega: string | null },
): string {
  switch (estado) {
    case "recibido":
      return "Recibimos tu equipo. Lo vamos a revisar y te avisamos.";
    case "en_diagnostico":
      return "Estamos viendo qué le pasa. Pronto te pasamos el presupuesto.";
    case "presupuesto_enviado":
      return "Tenemos tu presupuesto. Necesitamos que lo apruebes para arrancar.";
    case "esperando_aprobacion":
      return "Estamos esperando la aprobación del presupuesto para arrancar.";
    case "aprobado":
      return "¡Aprobaste el presupuesto! Ya arrancamos con la reparación.";
    case "en_reparacion":
      return "Tu equipo está en reparación.";
    case "listo_para_retirar":
      return `¡Tu equipo está listo! Podés pasar a retirarlo. Saldo a pagar: ${formatARS(opciones.saldo)}.`;
    case "entregado":
      return opciones.fechaEntrega
        ? `Entregado el ${formatFecha(opciones.fechaEntrega)}. ¡Gracias por confiar en nosotros!`
        : "Entregado. ¡Gracias por confiar en nosotros!";
    case "sin_reparacion":
      return "No pudimos repararlo. Escribinos y vemos cómo seguimos.";
    default:
      return "";
  }
}

export type PasoKey =
  "recibido" | "diagnostico" | "reparacion" | "listo" | "entregado";

export interface PasoSeguimiento {
  key: PasoKey;
  label: string;
  /** Paso ya superado (queda pintado como completado). */
  cumplido: boolean;
  /** Paso actual (resaltado). */
  actual: boolean;
  /** Fecha (dd/mm/aaaa) del historial para ese paso, si ya ocurrió. */
  fecha: string | null;
}

const PASOS: ReadonlyArray<{
  key: PasoKey;
  label: string;
  estados: readonly string[];
}> = [
  { key: "recibido", label: "Recibido", estados: ["recibido"] },
  { key: "diagnostico", label: "Diagnóstico", estados: ["en_diagnostico"] },
  { key: "reparacion", label: "Reparación", estados: ["en_reparacion"] },
  { key: "listo", label: "Listo", estados: ["listo_para_retirar"] },
  { key: "entregado", label: "Entregado", estados: ["entregado"] },
];

/** Índice de la barra de 5 pasos para cada estado del flujo. */
const INDICE_POR_ESTADO: Record<string, number> = {
  recibido: 0,
  en_diagnostico: 1,
  presupuesto_enviado: 2,
  esperando_aprobacion: 2,
  aprobado: 2,
  en_reparacion: 2,
  listo_para_retirar: 3,
  entregado: 4,
  sin_reparacion: 1,
};

/**
 * Arma los 5 pasos con la fecha de cada paso cumplido tomada del historial
 * (la primera vez que se alcanzó ese estado). El paso actual se resalta y los
 * futuros quedan sin fecha.
 */
export function pasosSeguimiento(
  historial: ReadonlyArray<{ estado_nuevo: string; fecha: string }>,
  estado: string,
): PasoSeguimiento[] {
  const indiceActual = INDICE_POR_ESTADO[estado] ?? 0;
  return PASOS.map((paso, indice) => {
    const evento = historial
      .filter((fila) => paso.estados.includes(fila.estado_nuevo))
      .sort((a, b) => a.fecha.localeCompare(b.fecha))[0];
    return {
      key: paso.key,
      label: paso.label,
      cumplido: indice < indiceActual,
      actual: indice === indiceActual,
      fecha:
        indice <= indiceActual && evento ? formatFecha(evento.fecha) : null,
    };
  });
}

const MENSAJES_HISTORIAL: Record<string, string> = {
  recibido: "Recibimos tu equipo.",
  en_diagnostico: "Empezamos a revisar tu equipo.",
  presupuesto_enviado: "Te enviamos el presupuesto.",
  esperando_aprobacion: "Quedó pendiente tu aprobación del presupuesto.",
  aprobado: "Aprobaste el presupuesto.",
  en_reparacion: "Arrancamos con la reparación.",
  listo_para_retirar: "Tu equipo está listo para retirar.",
  entregado: "Entregamos tu equipo. ¡Gracias!",
  sin_reparacion: "No pudimos reparar tu equipo.",
};

/**
 * Mensaje humano y público de un evento de estado. Devuelve null para eventos
 * que no deben mostrarse (p. ej. filas sin estado conocido o notas internas).
 * NUNCA se muestra el comentario crudo del historial.
 */
export function mensajeHistorialSeguimiento(estado: string): string | null {
  return MENSAJES_HISTORIAL[estado] ?? null;
}

export interface EventoSeguimiento {
  estado_nuevo: string;
  fecha: string;
  mensaje: string;
}

/** Eventos públicos del historial, del más nuevo al más viejo. */
export function eventosHistorialSeguimiento(
  historial: ReadonlyArray<{
    estado_nuevo: string;
    fecha: string;
    comentario?: string | null;
  }>,
): EventoSeguimiento[] {
  return historial
    .map((fila) => ({
      estado_nuevo: fila.estado_nuevo,
      fecha: fila.fecha,
      mensaje: mensajeHistorialSeguimiento(fila.estado_nuevo),
    }))
    .filter((fila): fila is EventoSeguimiento => fila.mensaje !== null)
    .sort((a, b) => b.fecha.localeCompare(a.fecha));
}
