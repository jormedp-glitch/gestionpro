// features/seguimiento/actions/seguimiento.ts
//
// Server Action de la aprobación del presupuesto desde el seguimiento público.
// Valida el formulario (slug + orden + token UUID), y delega en el helper
// server-only que vuelve a validar token + negocio + estado en el servidor,
// aplica la transición con el mapa del dominio y registra el historial una
// sola vez (idempotente: doble clic no duplica).

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  aprobarPresupuestoPorToken,
  type AprobacionResult,
} from "@/lib/server/negocio-config";

const UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const aprobarSchema = z.object({
  slug: z.string().min(1),
  orden: z.string().min(1),
  token: z.string().regex(UUID_REGEX, "Token inválido."),
});

export type AprobarPresupuestoResult = AprobacionResult;

export async function aprobarPresupuestoWeb(
  _prev: AprobarPresupuestoResult,
  formData: FormData,
): Promise<AprobarPresupuestoResult> {
  const parsed = aprobarSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Este enlace ya no está disponible." };
  }
  const { slug, orden, token } = parsed.data;
  const result = await aprobarPresupuestoPorToken(slug, orden, token);
  if (result.ok) revalidatePath(`/${slug}/seguimiento/${orden}`);
  return result;
}
