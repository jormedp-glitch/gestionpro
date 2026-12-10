// features/puestos/actions/puestos.ts
//
// Server Actions de los puestos del negocio (peluquería: sillas y lavatorios).
// Orden del repo: zod → requireNegocio (sesión + membresía) → requireOwner
// (config owner-only) → supabase server → revalidatePath. Toda escritura queda
// scopeada por `negocio_id` para no tocar puestos ajenos.
//
// No hay acción de borrado a propósito: los puestos se dan de alta, se editan y
// se activan/desactivan (así nunca se rompe un turno que los referencie).

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";
import { requireOwner } from "@/lib/auth/dal";

export type PuestoActionResult = { ok: boolean; error?: string };

const tipoPuestoSchema = z.enum(["silla", "lavatorio", "otro"]);

const puestoBaseSchema = z.object({
  slug: z.string().min(1, "Datos inválidos."),
  nombre: z.string().trim().min(1, "Completá el nombre").max(80),
  tipo: tipoPuestoSchema,
});

const actualizarPuestoSchema = puestoBaseSchema.extend({
  id: z.uuid(),
});

const alternarActivoSchema = z.object({
  slug: z.string().min(1),
  id: z.uuid(),
  activo: z.enum(["true", "false"]).transform((valor) => valor === "true"),
});

export async function crearPuesto(
  _prev: PuestoActionResult,
  formData: FormData,
): Promise<PuestoActionResult> {
  const parsed = puestoBaseSchema.safeParse(Object.fromEntries(formData));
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
  const { error } = await supabase.from("puestos").insert({
    negocio_id: negocio.id,
    nombre: input.nombre,
    tipo: input.tipo,
    activo: true,
  });
  if (error) {
    console.error("[crearPuesto] insert:", error.message);
    return { ok: false, error: "No se pudo agregar el puesto." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true };
}

export async function actualizarPuesto(
  _prev: PuestoActionResult,
  formData: FormData,
): Promise<PuestoActionResult> {
  const parsed = actualizarPuestoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  await requireOwner(negocio.id);

  const supabase = await createClient();
  const { error } = await supabase
    .from("puestos")
    .update({ nombre: input.nombre, tipo: input.tipo })
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[actualizarPuesto] update:", error.message);
    return { ok: false, error: "No se pudo guardar el puesto." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true };
}

export async function alternarActivoPuesto(
  _prev: PuestoActionResult,
  formData: FormData,
): Promise<PuestoActionResult> {
  const parsed = alternarActivoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  await requireOwner(negocio.id);

  const supabase = await createClient();
  const { error } = await supabase
    .from("puestos")
    .update({ activo: input.activo })
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[alternarActivoPuesto] update:", error.message);
    return { ok: false, error: "No se pudo cambiar el estado." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true };
}
