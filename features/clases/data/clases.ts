// features/clases/data/clases.ts
//
// Capa de datos de las clases grupales (Fase 4). Lectura server-side: el shell
// y las Server Actions resuelven negocio + membresía y llaman a estas funciones
// con el `negocioId` ya validado; acá solo se lee con el cliente server.
//
// Tipos manuales: types/database.types.ts es un snapshot PRE-rollout y no
// incluye las tablas clases_* (regenerarlo es tarea posterior). Mismo criterio
// que features/gym/data/gym.ts.

import { createClient } from "@/lib/supabase/server";

/** Clase grupal semanal del negocio. */
export interface ClaseGrupal {
  id: string;
  negocio_id: string;
  nombre: string;
  grupo: string | null;
  /** 0=domingo ... 6=sábado. Primer día de la clase (compatibilidad/orden). */
  dia_semana: number;
  /** Todos los días de la clase (Ronda 9). Ausente/null = solo `dia_semana`. */
  dias_semana?: number[] | null;
  /** Hora de inicio en formato HH:MM (columna `time`). */
  hora: string;
  duracion_min: number;
  cupo: number;
  profesional_id: string | null;
  activo: boolean;
  created_at: string;
}

/** Inscripción de un alumno a una clase grupal. */
export interface ClaseInscripcion {
  id: string;
  negocio_id: string;
  clase_id: string;
  /** Referencia a gym_alumnos(cliente_id). */
  alumno_id: string;
  created_at: string;
}

/** Asistencia de un alumno a una clase en una fecha concreta. */
export interface ClaseAsistencia {
  id: string;
  negocio_id: string;
  clase_id: string;
  alumno_id: string;
  fecha: string;
  presente: boolean;
  created_at: string;
}

/** Clases del negocio, ordenadas por día y hora. */
export async function getClasesDeNegocio(
  negocioId: string,
): Promise<ClaseGrupal[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clases_grupales")
    .select("*")
    .eq("negocio_id", negocioId)
    .order("dia_semana")
    .order("hora");
  if (error) {
    console.error("[getClasesDeNegocio]", error.message);
    return [];
  }
  return (data ?? []) as ClaseGrupal[];
}

/** Inscripciones de todas las clases del negocio. */
export async function getInscripcionesDeNegocio(
  negocioId: string,
): Promise<ClaseInscripcion[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clase_inscripciones")
    .select("*")
    .eq("negocio_id", negocioId);
  if (error) {
    console.error("[getInscripcionesDeNegocio]", error.message);
    return [];
  }
  return (data ?? []) as ClaseInscripcion[];
}

/** Asistencias registradas en una fecha, para todas las clases del negocio. */
export async function getAsistenciasDeFecha(
  negocioId: string,
  fecha: string,
): Promise<ClaseAsistencia[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("clase_asistencias")
    .select("*")
    .eq("negocio_id", negocioId)
    .eq("fecha", fecha);
  if (error) {
    console.error("[getAsistenciasDeFecha]", error.message);
    return [];
  }
  return (data ?? []) as ClaseAsistencia[];
}
