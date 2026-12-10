// features/profesionales/actions/profesionales.ts
//
// Server Actions del equipo del negocio (peluquería, taller, profe/gimnasio).
// Orden del repo: zod → requireNegocio (sesión + membresía) → requireOwner
// (config owner-only) → supabase server → revalidatePath. Toda escritura queda
// scopeada por `negocio_id` para no tocar profesionales ajenos.
//
// No hay acción de borrado a propósito: el equipo solo se da de alta, se
// renombra y se activa/desactiva (así nunca se rompe una asignación existente).

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";
import { requireOwner } from "@/lib/auth/dal";

export type ProfesionalActionResult = { ok: boolean; error?: string };

const URL_HTTP = /^https?:\/\/\S+$/i;

const profesionalBaseSchema = z.object({
  slug: z.string().min(1, "Datos inválidos."),
  nombre: z.string().trim().min(1, "Completá el nombre").max(80),
  foto_url: z
    .string()
    .trim()
    .max(500)
    .optional()
    .refine((valor) => !valor || URL_HTTP.test(valor), {
      message: "La foto debe ser una URL http(s).",
    }),
});

const actualizarProfesionalSchema = profesionalBaseSchema.extend({
  id: z.uuid(),
});

const alternarActivoSchema = z.object({
  slug: z.string().min(1),
  id: z.uuid(),
  activo: z.enum(["true", "false"]).transform((valor) => valor === "true"),
});

/** "" (o ausente) se guarda como null en la base. */
function fotoNormalizada(foto: string | undefined): string | null {
  const limpia = foto?.trim() ?? "";
  return limpia === "" ? null : limpia;
}

export async function crearProfesional(
  _prev: ProfesionalActionResult,
  formData: FormData,
): Promise<ProfesionalActionResult> {
  const parsed = profesionalBaseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  await requireOwner(negocio.id);

  const supabase = await createClient();
  const { error } = await supabase.from("profesionales").insert({
    negocio_id: negocio.id,
    nombre: input.nombre,
    activo: true,
    foto_url: fotoNormalizada(input.foto_url),
  });
  if (error) {
    console.error("[crearProfesional] insert:", error.message);
    return { ok: false, error: "No se pudo agregar al equipo." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true };
}

export async function actualizarProfesional(
  _prev: ProfesionalActionResult,
  formData: FormData,
): Promise<ProfesionalActionResult> {
  const parsed = actualizarProfesionalSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  await requireOwner(negocio.id);

  const supabase = await createClient();
  const { error } = await supabase
    .from("profesionales")
    .update({
      nombre: input.nombre,
      foto_url: fotoNormalizada(input.foto_url),
    })
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[actualizarProfesional] update:", error.message);
    return { ok: false, error: "No se pudo guardar el integrante." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true };
}

export async function alternarActivoProfesional(
  _prev: ProfesionalActionResult,
  formData: FormData,
): Promise<ProfesionalActionResult> {
  const parsed = alternarActivoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  await requireOwner(negocio.id);

  const supabase = await createClient();
  const { error } = await supabase
    .from("profesionales")
    .update({ activo: input.activo })
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[alternarActivoProfesional] update:", error.message);
    return { ok: false, error: "No se pudo cambiar el estado." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true };
}
