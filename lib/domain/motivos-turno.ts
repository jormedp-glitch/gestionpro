// lib/domain/motivos-turno.ts
//
// Motivos cortos para la AGENDA DEL DUEÑO (alta/edición manual de turno)
// cuando un horario no se puede cargar. Compone la lógica existente de
// disponibilidad (puestos.ts: hayTurnoDisponible / hayDisponibilidad, que a su
// vez usan turnos.ts) y la validación de horarios (horarios.ts). No duplica
// reglas.
//
// Privacidad: NO se usa en la página pública de reservas. Ahí la disponibilidad
// expone solo `{ hora, libre }` (libre/ocupado), sin motivos ni nombres.

import { dentroDeHorario, type Horarios } from "./horarios";
import {
  etiquetaTipoPuesto,
  hayTurnoDisponible,
  type TipoPuesto,
  type TurnoConPuesto,
} from "./puestos";
import { hayDisponibilidad } from "./turnos";

/** Texto corto cuando el horario elegido cae fuera de la franja configurada. */
export const MENSAJE_FUERA_DE_HORARIO = "Fuera de horario";

export interface ContextoMotivoTurno {
  candidato: { fecha: string; hora: string; duracion?: number | null };
  existentes: ReadonlyArray<TurnoConPuesto>;
  profesionales: ReadonlyArray<{ id: string; nombre?: string | null }>;
  seleccionado?: string | null;
  puestos: ReadonlyArray<{
    id: string;
    tipo: TipoPuesto;
    activo?: boolean;
  }>;
  tipoRequerido?: TipoPuesto | null;
  excluirId?: string;
}

/** "Juan está ocupado" (o "Ese profesional está ocupado" sin nombre). */
export function mensajeProfesionalOcupado(nombre?: string | null): string {
  const limpio = (nombre ?? "").trim();
  return limpio ? `${limpio} está ocupado` : "Ese profesional está ocupado";
}

/** "No hay silla libre" / "No hay lavatorio libre". */
export function mensajePuestoNoLibre(tipo: TipoPuesto): string {
  if (tipo === "otro") return "No hay puesto libre";
  return `No hay ${etiquetaTipoPuesto(tipo).toLowerCase()} libre`;
}

/**
 * Motivo corto por persona o puesto, o null si el horario se puede cargar.
 * Usa las mismas funciones de disponibilidad que la agenda y los server
 * actions (hayTurnoDisponible = persona + puesto; hayDisponibilidad = persona).
 */
export function motivoTurnoNoDisponible(
  ctx: ContextoMotivoTurno,
): string | null {
  const puestosActivos = ctx.puestos.filter((p) => p.activo !== false);
  const disponible = hayTurnoDisponible(
    ctx.candidato,
    ctx.existentes,
    ctx.profesionales,
    ctx.seleccionado ?? null,
    puestosActivos,
    ctx.tipoRequerido ?? null,
    ctx.excluirId,
  );
  if (disponible) return null;

  const personaOk = hayDisponibilidad(
    ctx.candidato,
    ctx.existentes,
    ctx.profesionales,
    ctx.seleccionado ?? null,
    ctx.excluirId,
  );
  if (!personaOk) {
    if (ctx.profesionales.length === 0) return "Ese horario está ocupado";
    if (ctx.seleccionado) {
      const profesional = ctx.profesionales.find(
        (p) => p.id === ctx.seleccionado,
      );
      if (!profesional) return "Ese profesional no está disponible";
      return mensajeProfesionalOcupado(profesional.nombre);
    }
    if (ctx.profesionales.length === 1) {
      return mensajeProfesionalOcupado(ctx.profesionales[0]?.nombre);
    }
    return "No hay profesionales libres";
  }
  if (ctx.tipoRequerido) return mensajePuestoNoLibre(ctx.tipoRequerido);
  return "Ese horario está ocupado";
}

/**
 * Motivo corto completo de la agenda: primero "Fuera de horario" (si hay
 * horarios configurados y no se conserva el horario propio de una edición),
 * después persona/puesto. Null = se puede cargar.
 */
export function motivoTurnoNoCargable(
  ctx: ContextoMotivoTurno & {
    horarios?: Horarios | null;
    conservaHorarioPropio?: boolean;
  },
): string | null {
  if (
    ctx.horarios &&
    !ctx.conservaHorarioPropio &&
    ctx.candidato.hora !== "" &&
    !dentroDeHorario(
      ctx.horarios,
      ctx.candidato.fecha,
      ctx.candidato.hora,
      ctx.candidato.duracion ?? 60,
    ).ok
  ) {
    return MENSAJE_FUERA_DE_HORARIO;
  }
  return motivoTurnoNoDisponible(ctx);
}
