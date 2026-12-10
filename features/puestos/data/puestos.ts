// features/puestos/data/puestos.ts
//
// Capa de datos de los puestos del negocio (sillas, lavatorios, otros).
// Lectura server-side: el llamador ya resolvió negocio + membresía; acá solo se
// lee con el cliente server. Tipos manuales porque types/database.types.ts es
// un snapshot PRE-rollout y todavía no incluye `puestos` (mismo criterio que
// features/profesionales y features/servicios).

import { createClient } from "@/lib/supabase/server";
import type { TipoPuesto } from "@/lib/domain/puestos";

/** Puesto físico del negocio (recurso reservable por turnos). */
export interface Puesto {
  id: string;
  negocio_id: string;
  nombre: string;
  tipo: TipoPuesto;
  activo: boolean;
  created_at: string;
}

/** Puestos del negocio: por antigüedad y luego por nombre. */
export async function getPuestosDeNegocio(
  negocioId: string,
): Promise<Puesto[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("puestos")
    .select("*")
    .eq("negocio_id", negocioId)
    .order("created_at")
    .order("nombre");
  if (error) {
    console.error("[getPuestosDeNegocio]", error.message);
    return [];
  }
  return (data ?? []) as Puesto[];
}

/** Solo los activos (para disponibilidad de turnos). */
export async function getPuestosActivos(negocioId: string): Promise<Puesto[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("puestos")
    .select("*")
    .eq("negocio_id", negocioId)
    .eq("activo", true)
    .order("created_at")
    .order("nombre");
  if (error) {
    console.error("[getPuestosActivos]", error.message);
    return [];
  }
  return (data ?? []) as Puesto[];
}
