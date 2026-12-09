// features/config/actions/config.ts
//
// Server Action de la configuración pública del negocio (solo owner).
// Orden: zod → requireNegocio (sesión + membresía) → requireOwner →
// guardarConfigNegocio (service-role, porque RLS no permite UPDATE de
// negocios) → revalidatePath.

"use server";

import { revalidatePath } from "next/cache";
import { requireOwner } from "@/lib/auth/dal";
import { configNegocioSchema } from "@/lib/domain/config-negocio";
import { guardarConfigNegocio } from "@/lib/server/negocio-config";
import { requireNegocio } from "@/lib/server/negocio";

export type ConfigActionResult = { ok: boolean; error?: string };

export async function guardarConfig(
  _prev: ConfigActionResult,
  formData: FormData,
): Promise<ConfigActionResult> {
  const slug = String(formData.get("slug") ?? "").trim();
  if (!slug) return { ok: false, error: "Datos inválidos." };

  const parsed = configNegocioSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisá los datos.",
    };
  }

  const negocio = await requireNegocio(slug);
  await requireOwner(negocio.id);

  const result = await guardarConfigNegocio(negocio.id, parsed.data);
  if (result.ok) revalidatePath(`/${slug}/configuracion`);
  return result;
}
