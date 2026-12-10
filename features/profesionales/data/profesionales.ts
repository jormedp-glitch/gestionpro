// features/profesionales/data/profesionales.ts
//
// Capa de datos del equipo del negocio. Lectura server-side: el llamador ya
// resolvió negocio + membresía; acá solo se lee con el cliente server. Tipos
// manuales porque types/database.types.ts es un snapshot PRE-rollout y todavía
// no incluye `profesionales` (mismo criterio que features/servicios).

import { createClient } from "@/lib/supabase/server";

/** Integrante del equipo de un negocio. */
export interface Profesional {
  id: string;
  negocio_id: string;
  nombre: string;
  activo: boolean;
  foto_url: string | null;
  created_at: string;
}

/** Profesionales del negocio: activos primero y luego por nombre. */
export async function getProfesionalesDeNegocio(
  negocioId: string,
): Promise<Profesional[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profesionales")
    .select("*")
    .eq("negocio_id", negocioId)
    .order("activo", { ascending: false })
    .order("nombre", { ascending: true });
  if (error) {
    console.error("[getProfesionalesDeNegocio]", error.message);
    return [];
  }
  return (data ?? []) as Profesional[];
}

/** Solo los activos (para selectores de turno/técnico/profe). */
export async function getProfesionalesActivos(
  negocioId: string,
): Promise<Profesional[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("profesionales")
    .select("*")
    .eq("negocio_id", negocioId)
    .eq("activo", true)
    .order("activo", { ascending: false })
    .order("nombre", { ascending: true });
  if (error) {
    console.error("[getProfesionalesActivos]", error.message);
    return [];
  }
  return (data ?? []) as Profesional[];
}
