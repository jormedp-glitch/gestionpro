// features/turnos/data/turnos.ts
//
// Capa de datos del feature turnos (spec R8). Tipos y helpers de lectura
// server-side. El shell ([slug]/page.tsx) resuelve el negocio + membresía y
// pasa los datos como props a los client components; nunca se lee con el
// cliente browser (R11).
//
// Este módulo es server-only: los client components reciben los datos como
// props y los tipos via `import type` (se borra en compilación).

import { createClient } from "@/lib/supabase/server";
import type { Tables } from "@/types/database.types";

/**
 * Turno de la agenda — fila de `turnos` + columnas nuevas de la migración
 * 0011 (types/database.types.ts sigue siendo el snapshot PRE-rollout, así que
 * `servicio_id` y `precio` se agregan a mano). `duracion` y `estado` son
 * nullables en la DB; los client components los renderizan con ReactNode.
 */
export type Turno = Tables<"turnos"> & {
  servicio_id: string | null;
  precio: number | null;
  /** Columna agregada en Supabase: turno/tarea del taller. */
  tipo?: string | null;
  /** Columna agregada en Supabase: agrupa una serie semanal. */
  serie_id?: string | null;
  /** Columna agregada en Supabase: profesional asignado (Ronda 5). */
  profesional_id?: string | null;
  /** Columna agregada en Supabase: puesto reservado (Ronda 7). */
  puesto_id?: string | null;
  /**
   * Columna agregada en Supabase (Fase 2): capacidad del link público del
   * turno (`/slug/turno/{acceso_token}`). `select("*")` la incluye.
   */
  acceso_token: string;
  /**
   * Origen del turno (Ronda 10): 'manual' (agenda/alta del negocio) u
   * 'online' (página pública de reservas). Ausente en bases sin el SQL.
   */
  origen?: string | null;
};

/** Turnos del negocio (R8: lectura con el cliente server). */
export async function getTurnosDeNegocio(negocioId: string): Promise<Turno[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("turnos")
    .select("*")
    .eq("negocio_id", negocioId);
  return (data ?? []) as Turno[];
}
