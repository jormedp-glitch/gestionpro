// features/servicios/data/servicios.ts
//
// Capa de datos del catálogo de servicios (peluquería y taller). Lectura
// server-side: el llamador ya resolvió negocio + membresía; acá solo se lee
// con el cliente server. Tipos manuales porque types/database.types.ts es un
// snapshot PRE-rollout y no incluye `servicios` (mismo criterio que
// features/cobros/data/cobros.ts).

import { createClient } from "@/lib/supabase/server";

/** Servicio del catálogo editable de un negocio. */
export interface Servicio {
  id: string;
  negocio_id: string;
  nombre: string;
  precio: number;
  duracion_min: number;
  activo: boolean;
  orden: number;
  created_at: string;
  /** Puesto físico que requiere el servicio (peluquería). */
  puesto_tipo: "silla" | "lavatorio" | "otro" | null;
}

/** Servicios del negocio ordenados para mostrar (orden y luego nombre). */
export async function getServiciosDeNegocio(
  negocioId: string,
): Promise<Servicio[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("servicios")
    .select("*")
    .eq("negocio_id", negocioId)
    .order("orden")
    .order("nombre");
  if (error) {
    // No tragarse el error: un fallo de permisos/RLS NO es "sin servicios".
    console.error("[getServiciosDeNegocio]", error.message);
    throw new Error("No se pudieron cargar los servicios.");
  }
  return (data ?? []) as Servicio[];
}
