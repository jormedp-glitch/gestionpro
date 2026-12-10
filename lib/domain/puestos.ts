// lib/domain/puestos.ts
//
// Puestos físicos del negocio (sillas, lavatorios y otros). Dominio puro y
// determinista: sin Next ni Supabase. Un puesto es un recurso que un turno
// puede reservar además de la persona; un servicio sin puesto no consume
// recurso. Los turnos legacy sin puesto (`puesto_id` null) NO bloquean un
// puesto específico.

import { hayDisponibilidad, minutosDeHora, seSolapanHorarios } from "./turnos";

export const TIPOS_PUESTO = ["silla", "lavatorio", "otro"] as const;

export type TipoPuesto = (typeof TIPOS_PUESTO)[number];

/** Etiqueta legible de cada tipo de puesto (única fuente para la UI). */
const ETIQUETAS_TIPO_PUESTO: Record<TipoPuesto, string> = {
  silla: "Silla",
  lavatorio: "Lavatorio",
  otro: "Otro",
};

/** True si el string es un tipo de puesto válido. */
export function esTipoPuesto(valor: string): valor is TipoPuesto {
  return (TIPOS_PUESTO as readonly string[]).includes(valor);
}

/** Etiqueta legible del tipo de puesto. */
export function etiquetaTipoPuesto(tipo: TipoPuesto): string {
  return ETIQUETAS_TIPO_PUESTO[tipo];
}

/** Datos mínimos de un turno para evaluar la ocupación de un puesto. */
export interface TurnoConPuesto {
  id?: string;
  fecha: string;
  hora: string;
  duracion?: number | null;
  estado?: string | null;
  /** Profesional asignado; null/ausente = turno legacy sin asignar. */
  profesional_id?: string | null;
  puesto_id?: string | null;
}

/**
 * True si el puesto indicado está libre en el horario del candidato. Ignora
 * turnos cancelados y el propio turno que se está editando. Solo cuenta turnos
 * que reservan ese puesto: un turno legacy con `puesto_id` null no lo bloquea.
 */
export function puestoLibre(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoConPuesto>,
  puestoId: string,
  excluirId?: string,
): boolean {
  const inicio = minutosDeHora(candidato.hora);
  if (inicio === null) return true;
  const fin = inicio + Math.max(1, Number(candidato.duracion ?? 60));
  return !existentes.some((turno) => {
    if (turno.fecha !== candidato.fecha) return false;
    if (turno.estado === "cancelado") return false;
    if (excluirId && turno.id === excluirId) return false;
    if (turno.puesto_id !== puestoId) return false;
    const inicioExistente = minutosDeHora(turno.hora);
    if (inicioExistente === null) return false;
    const finExistente =
      inicioExistente + Math.max(1, Number(turno.duracion ?? 60));
    return seSolapanHorarios(inicio, fin, inicioExistente, finExistente);
  });
}

/**
 * Primer puesto activo del tipo pedido que está libre en ese horario, o null.
 * Respeta el orden recibido (el llamador decide la prioridad).
 */
export function primerPuestoLibreDeTipo(
  puestos: ReadonlyArray<{ id: string; tipo: TipoPuesto; activo?: boolean }>,
  tipo: TipoPuesto,
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoConPuesto>,
  excluirId?: string,
): string | null {
  const libre = puestos.find(
    (puesto) =>
      puesto.tipo === tipo &&
      (puesto.activo ?? true) &&
      puestoLibre(candidato, existentes, puesto.id, excluirId),
  );
  return libre ? libre.id : null;
}

/** True si hay al menos un puesto activo del tipo libre en ese horario. */
export function hayPuestoDisponible(
  puestos: ReadonlyArray<{ id: string; tipo: TipoPuesto; activo?: boolean }>,
  tipo: TipoPuesto,
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoConPuesto>,
  excluirId?: string,
): boolean {
  return (
    primerPuestoLibreDeTipo(puestos, tipo, candidato, existentes, excluirId) !==
    null
  );
}

/**
 * Disponibilidad combinada de un turno: una persona libre y —cuando el negocio
 * tiene puestos y el servicio exige un tipo— un puesto libre de ese tipo. Sin
 * puestos o sin tipo requerido cae al comportamiento histórico (solo persona).
 */
export function hayTurnoDisponible(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoConPuesto>,
  profesionales: ReadonlyArray<{ id: string }>,
  seleccionado: string | null | undefined,
  puestos: ReadonlyArray<{ id: string; tipo: TipoPuesto; activo?: boolean }>,
  tipoRequerido: TipoPuesto | null | undefined,
  excluirId?: string,
): boolean {
  const personOk = hayDisponibilidad(
    candidato,
    existentes,
    profesionales,
    seleccionado,
    excluirId,
  );
  if (puestos.length === 0 || !tipoRequerido) return personOk;
  return (
    personOk &&
    hayPuestoDisponible(
      puestos,
      tipoRequerido,
      candidato,
      existentes,
      excluirId,
    )
  );
}
