// features/servicios/actions/servicios.ts
//
// Server Actions del catálogo de servicios (peluquería y taller). Toda
// escritura pasa por zod → requireNegocio (que exige membresía) → supabase
// server → revalidatePath. El catálogo es editable por cualquier miembro del
// negocio; el scope por `negocio_id` impide tocar servicios ajenos.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type ServicioActionResult = { ok: boolean; error?: string };

/** Checkbox activo: "on" = marcado, "false" = oculto (hidden previo). */
function esActivo(valor: string | undefined): boolean {
  return valor !== "false";
}

const tipoPuestoSchema = z.enum(["silla", "lavatorio", "otro"]);

/** "" (o ausente) se guarda como null: el servicio no requiere puesto. */
function puestoNormalizado(
  valor: string | undefined,
): "silla" | "lavatorio" | "otro" | null {
  return valor === "silla" || valor === "lavatorio" || valor === "otro"
    ? valor
    : null;
}

const servicioBaseSchema = z.object({
  slug: z.string().min(1),
  nombre: z.string().trim().min(1, "Completá el nombre"),
  precio: z.coerce.number().nonnegative("El precio no puede ser negativo"),
  duracion_min: z.coerce
    .number()
    .int()
    .positive("La duración debe ser mayor a 0"),
  activo: z.string().optional(),
  puesto_tipo: z.union([z.literal(""), tipoPuestoSchema]).optional(),
});

const crearServicioSchema = servicioBaseSchema;

const actualizarServicioSchema = servicioBaseSchema.extend({
  servicio_id: z.uuid(),
});

const eliminarServicioSchema = z.object({
  slug: z.string().min(1),
  servicio_id: z.uuid(),
});

/** Revalida las rutas donde se ve el catálogo o se usa para cobrar. */
function revalidarCatalogo(slug: string) {
  revalidatePath(`/${slug}`);
  revalidatePath(`/${slug}/gestion`);
  revalidatePath(`/${slug}/reparaciones`);
}

export async function crearServicio(
  _prev: ServicioActionResult,
  formData: FormData,
): Promise<ServicioActionResult> {
  const parsed = crearServicioSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Completá el nombre, el precio y la duración." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const { error } = await supabase.from("servicios").insert({
    negocio_id: negocio.id,
    nombre: input.nombre,
    precio: input.precio,
    duracion_min: input.duracion_min,
    activo: esActivo(input.activo),
    puesto_tipo: puestoNormalizado(input.puesto_tipo),
  });
  if (error) {
    console.error("[crearServicio] insert:", error.message);
    return { ok: false, error: "No se pudo guardar el servicio." };
  }

  revalidarCatalogo(input.slug);
  return { ok: true };
}

export async function actualizarServicio(
  _prev: ServicioActionResult,
  formData: FormData,
): Promise<ServicioActionResult> {
  const parsed = actualizarServicioSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) {
    return { ok: false, error: "Completá el nombre, el precio y la duración." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("servicios")
    .update({
      nombre: input.nombre,
      precio: input.precio,
      duracion_min: input.duracion_min,
      activo: esActivo(input.activo),
      puesto_tipo: puestoNormalizado(input.puesto_tipo),
    })
    .eq("id", input.servicio_id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[actualizarServicio] update:", error.message);
    return { ok: false, error: "No se pudo guardar el servicio." };
  }

  revalidarCatalogo(input.slug);
  return { ok: true };
}

export async function eliminarServicio(
  _prev: ServicioActionResult,
  formData: FormData,
): Promise<ServicioActionResult> {
  const parsed = eliminarServicioSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, servicio_id: servicioId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("servicios")
    .delete()
    .eq("id", servicioId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[eliminarServicio] delete:", error.message);
    return { ok: false, error: "No se pudo eliminar el servicio." };
  }

  revalidarCatalogo(slug);
  return { ok: true };
}
