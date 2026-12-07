// features/clientes/data/clientes.ts
//
// Capa de datos del feature clientes (spec R8). Tipos y helpers de lectura
// server-side. El shell ([slug]/page.tsx) resuelve el negocio + membresía y
// pasa los datos como props a los client components; nunca se lee con el
// cliente browser (R11).
//
// Este módulo es server-only: los client components reciben los datos como
// props y los tipos via `import type` (se borra en compilación).

import { estadoPorVencimiento } from "@/lib/domain/cuotas";
import { hoyArgentina } from "@/lib/domain/formato";
import { createClient } from "@/lib/supabase/server";

/**
 * Cliente del negocio (columnas usadas por la app).
 * NO adopta `Tables<"clientes">` (types/database.types.ts): `cuota` y `estado`
 * son nullables en la DB y romperían el formato/estado de la vista.
 * // TODO fase 5: adopt Database types after regenerating post-rollout
 */
export interface Cliente {
  id: string;
  negocio_id: string;
  nombre: string;
  telefono: string | null;
  plan: string;
  cuota: number;
  vence: string | null;
  estado: string;
  created_at: string;
  /** Frecuencia de la membresía (profesor/gimnasio): v1 default mes / 1. */
  frecuencia_unidad: string;
  frecuencia_intervalo: number;
}

/**
 * Clientes del negocio (R8: lectura con el cliente server).
 * El `estado` se deriva del `vence` al leer (lib/domain/cuotas, issue #78):
 * la columna almacenada no manda en la vista — badges, KPIs y alertas salen
 * de esta única fuente.
 */
export async function getClientesDeNegocio(
  negocioId: string,
): Promise<Cliente[]> {
  const supabase = await createClient();
  const { data } = await supabase
    .from("clientes")
    .select("*")
    .eq("negocio_id", negocioId);
  const hoy = hoyArgentina();
  return ((data ?? []) as Cliente[]).map((c) => ({
    ...c,
    estado: estadoPorVencimiento(c.vence, hoy),
  }));
}
