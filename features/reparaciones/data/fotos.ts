// features/reparaciones/data/fotos.ts
//
// Fotos de una orden de reparación (ingreso / reparado). Server-only: lo usa el
// Server Component del detalle para pasar las fotos al bloque FotosEquipo. La
// tabla `public.equipo_fotos` se crea en docs/ronda6-sql.md (no ejecutado aún);
// si no existe, esta lectura degrada a lista vacía con un log.

import { createClient } from "@/lib/supabase/server";

export interface EquipoFoto {
  id: string;
  negocio_id: string;
  equipo_id: string;
  url: string;
  tipo: "ingreso" | "reparado";
  created_at: string;
}

/** Fotos del equipo, más viejas primero. Error → [] (la UI oculta el bloque). */
export async function getFotosDeEquipo(
  negocioId: string,
  equipoId: string,
): Promise<EquipoFoto[]> {
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("equipo_fotos")
      .select("*")
      .eq("negocio_id", negocioId)
      .eq("equipo_id", equipoId)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("[getFotosDeEquipo]", error.message);
      return [];
    }
    return (data ?? []) as EquipoFoto[];
  } catch {
    return [];
  }
}
