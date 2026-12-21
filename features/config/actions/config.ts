// features/config/actions/config.ts
//
// Server Action de la configuración pública del negocio (solo owner).
// Orden: zod → requireNegocio (sesión + membresía) → requireOwner →
// guardarConfigNegocio (service-role, porque RLS no permite UPDATE de
// negocios) → revalidatePath.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireOwner } from "@/lib/auth/dal";
import { configNegocioSchema } from "@/lib/domain/config-negocio";
import { horariosSchema } from "@/lib/domain/horarios";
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

const horariosFormSchema = z.object({
  slug: z.string().min(1),
  horarios: z.string().min(1),
});

/**
 * Guarda los horarios de atención (solo owner). Valida el JSON con el schema
 * del dominio y MERGEA sobre `negocios.config` para no borrar el resto de la
 * configuración (WhatsApp, alias, titular, logo, portada, color, dirección).
 */
export async function guardarHorarios(
  _prev: ConfigActionResult,
  formData: FormData,
): Promise<ConfigActionResult> {
  const base = horariosFormSchema.safeParse(Object.fromEntries(formData));
  if (!base.success) {
    return { ok: false, error: "Datos inválidos." };
  }

  let crudo: unknown;
  try {
    crudo = JSON.parse(base.data.horarios);
  } catch {
    return { ok: false, error: "Datos inválidos." };
  }

  const parsed = horariosSchema.safeParse(crudo);
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Revisá los horarios.",
    };
  }

  const negocio = await requireNegocio(base.data.slug);
  await requireOwner(negocio.id);

  const result = await guardarConfigNegocio(negocio.id, {
    horarios: parsed.data,
  });
  if (result.ok) revalidatePath(`/${base.data.slug}/configuracion`);
  return result;
}
