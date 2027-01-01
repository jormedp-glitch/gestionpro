// features/reservas/data/bloqueados.ts
//
// Lectura de los teléfonos bloqueados por el negocio (Ronda 12). Server-only:
// usa el cliente de sesión (RLS por membresía de `negocio_miembros`). Nunca
// se lee desde el cliente browser.

import { createClient } from "@/lib/supabase/server";

export interface TelefonoBloqueado {
  id: string;
  /** 10 dígitos nacionales. */
  telefono: string;
  motivo: string | null;
  created_at: string;
}

/** Teléfonos bloqueados del negocio, más nuevos primero. */
export async function getTelefonosBloqueados(
  negocioId: string,
): Promise<TelefonoBloqueado[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("telefonos_bloqueados")
    .select("id, telefono, motivo, created_at")
    .eq("negocio_id", negocioId)
    .order("created_at", { ascending: false });
  if (error) {
    console.error("[getTelefonosBloqueados]", error.message);
    return [];
  }
  return (data ?? []) as TelefonoBloqueado[];
}
