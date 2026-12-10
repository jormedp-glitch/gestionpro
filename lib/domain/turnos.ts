// lib/domain/turnos.ts
//
// Prefill del alta de turno desde una reparación (issue #180) y catálogo de
// tipos de turno/tarea (Paso C): en el taller el turno natural es el
// retiro/entrega del equipo, y las tareas sueltas necesitan un tipo.

/**
 * Etiqueta legible de cada estado de turno (única fuente para la agenda, los
 * dashboards y la gestión). El valor crudo de la DB (`no_asistio`, etc.) nunca
 * se muestra en pantalla.
 */
export const ETIQUETAS_ESTADO_TURNO: Record<string, string> = {
  confirmado: "Confirmado",
  completado: "Atendido",
  cancelado: "Cancelado",
  no_asistio: "No vino",
};

/** Etiqueta legible de un estado; desconocido o vacío cae a "—". */
export function etiquetaEstadoTurno(estado: string | null | undefined): string {
  return (estado && ETIQUETAS_ESTADO_TURNO[estado]) || "—";
}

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

/** Minutos desde las 00:00 de "HH:MM" o "HH:MM:SS"; null si no es válida. */
export function minutosDeHora(hora: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(hora.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

/** True si los intervalos [inicioA, finA) y [inicioB, finB) se solapan. */
export function seSolapanHorarios(
  inicioA: number,
  finA: number,
  inicioB: number,
  finB: number,
): boolean {
  return inicioA < finB && inicioB < finA;
}

/**
 * True si la fecha/hora ya pasó respecto de "hoy/ahora" en Argentina. Una hora
 * inválida no se considera pasada: la rechaza la base o el esquema.
 */
export function esTurnoPasado(
  fecha: string,
  hora: string,
  hoy: string,
  ahora: string,
): boolean {
  if (fecha < hoy) return true;
  if (fecha > hoy) return false;
  const h = minutosDeHora(hora);
  const a = minutosDeHora(ahora);
  if (h === null || a === null) return false;
  return h <= a;
}

/**
 * True si el turno quedó "sin cerrar": sigue en estado `confirmado` y su
 * fecha/hora + duración ya pasó (nadie lo marcó Atendido ni No vino). Esa
 * plata se escapaba de "Por cobrar"; este helper la hace visible. `hoy` y
 * `ahora` llegan en hora argentina (YYYY-MM-DD / HH:MM).
 */
export function sinCerrar(
  turno: {
    fecha: string;
    hora: string;
    duracion?: number | null;
    estado?: string | null;
  },
  hoy: string,
  ahora: string,
): boolean {
  if (turno.estado !== "confirmado") return false;
  if (turno.fecha < hoy) return true;
  if (turno.fecha > hoy) return false;
  const inicio = minutosDeHora(turno.hora);
  const actual = minutosDeHora(ahora);
  if (inicio === null || actual === null) return false;
  const fin = inicio + Math.max(1, Number(turno.duracion ?? 60));
  return fin <= actual;
}

export interface TurnoOcupado {
  id?: string;
  fecha: string;
  hora: string;
  duracion?: number | null;
  estado?: string | null;
  /** Profesional asignado (Ronda 5). `null`/ausente = turno legacy sin asignar. */
  profesional_id?: string | null;
}

/**
 * Devuelve la fecha del primer turno no cancelado que se solapa con el
 * candidato (misma fecha, hora y duración), o null si no hay choque. Se puede
 * excluir un id (el turno que se está editando).
 */
export function fechaConChoque(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoOcupado>,
  excluirId?: string,
): string | null {
  const inicio = minutosDeHora(candidato.hora);
  if (inicio === null) return null;
  const fin = inicio + Math.max(1, Number(candidato.duracion ?? 60));
  for (const turno of existentes) {
    if (turno.fecha !== candidato.fecha) continue;
    if (turno.estado === "cancelado") continue;
    if (excluirId && turno.id === excluirId) continue;
    const inicioExistente = minutosDeHora(turno.hora);
    if (inicioExistente === null) continue;
    const finExistente =
      inicioExistente + Math.max(1, Number(turno.duracion ?? 60));
    if (seSolapanHorarios(inicio, fin, inicioExistente, finExistente)) {
      return candidato.fecha;
    }
  }
  return null;
}

/** True si el turno existente se solapa con el candidato (sin cancelados ni el propio). */
function solapaConCandidato(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  turno: TurnoOcupado,
  excluirId?: string,
): boolean {
  if (turno.fecha !== candidato.fecha) return false;
  if (turno.estado === "cancelado") return false;
  if (excluirId && turno.id === excluirId) return false;
  const inicio = minutosDeHora(candidato.hora);
  const inicioExistente = minutosDeHora(turno.hora);
  if (inicio === null || inicioExistente === null) return false;
  const fin = inicio + Math.max(1, Number(candidato.duracion ?? 60));
  const finExistente =
    inicioExistente + Math.max(1, Number(turno.duracion ?? 60));
  return seSolapanHorarios(inicio, fin, inicioExistente, finExistente);
}

/**
 * True si el profesional candidato está libre en ese horario. Un turno legacy
 * sin profesional (`profesional_id` null/ausente) bloquea a TODOS: se agendó
 * antes de repartir la agenda y sigue ocupando la franja completa.
 */
export function profesionalLibre(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoOcupado>,
  profesionalId: string,
  excluirId?: string,
): boolean {
  return !existentes.some((turno) => {
    if (!solapaConCandidato(candidato, turno, excluirId)) return false;
    const asignado = turno.profesional_id ?? null;
    return asignado === null || asignado === profesionalId;
  });
}

/** Primer profesional (en el orden recibido) libre en ese horario, o null. */
export function primerProfesionalLibre(
  profesionales: ReadonlyArray<{ id: string }>,
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoOcupado>,
  excluirId?: string,
): string | null {
  const libre = profesionales.find((profesional) =>
    profesionalLibre(candidato, existentes, profesional.id, excluirId),
  );
  return libre ? libre.id : null;
}

/**
 * Disponibilidad para un candidato. Sin profesionales configurados cae al
 * comportamiento histórico (solo importa que no haya choque global). Con
 * profesionales: si hay uno seleccionado se evalúa ese; si es "Cualquiera"
 * alcanza con que alguno esté libre.
 */
export function hayDisponibilidad(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoOcupado>,
  profesionales: ReadonlyArray<{ id: string }>,
  seleccionado?: string | null,
  excluirId?: string,
): boolean {
  if (profesionales.length === 0) {
    return fechaConChoque(candidato, existentes, excluirId) === null;
  }
  if (seleccionado) {
    return profesionalLibre(candidato, existentes, seleccionado, excluirId);
  }
  return profesionales.some((profesional) =>
    profesionalLibre(candidato, existentes, profesional.id, excluirId),
  );
}

/**
 * Resuelve a quién asignar: el elegido si está libre y, si no, el primero libre.
 * Sin profesionales configurados devuelve null (turno global legacy).
 */
export function asignarProfesional(
  candidato: { fecha: string; hora: string; duracion?: number | null },
  existentes: ReadonlyArray<TurnoOcupado>,
  profesionales: ReadonlyArray<{ id: string }>,
  seleccionado?: string | null,
  excluirId?: string,
): string | null {
  if (profesionales.length === 0) return null;
  if (
    seleccionado &&
    profesionalLibre(candidato, existentes, seleccionado, excluirId)
  ) {
    return seleccionado;
  }
  return primerProfesionalLibre(
    profesionales,
    candidato,
    existentes,
    excluirId,
  );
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
