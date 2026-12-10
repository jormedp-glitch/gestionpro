// features/reparaciones/actions/fotos.ts
//
// Server Actions de las fotos de una reparación (ingreso / reparado). Siguen el
// orden del repo: zod → requireNegocio (sesión + membresía) → supabase server →
// revalidatePath. Todas las escrituras y conteos quedan scopeados por
// `negocio_id` y se valida que el equipo pertenezca al negocio antes de tocar
// sus fotos. Máximo 4 fotos por orden.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type FotoActionResult = { ok: boolean; error?: string };

/** Tope de fotos por orden (mismo número que la UI). */
const MAX_FOTOS_EQUIPO = 4;

const URL_HTTP = /^https?:\/\/\S+$/i;

const agregarFotoSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  url: z
    .string()
    .trim()
    .min(1, "Falta la foto.")
    .refine((valor) => URL_HTTP.test(valor), {
      message: "La foto debe ser una URL http(s).",
    }),
  tipo: z.enum(["ingreso", "reparado"]).default("ingreso"),
});

const eliminarFotoSchema = z.object({
  slug: z.string().min(1),
  foto_id: z.string().min(1),
  equipo_id: z.string().min(1).optional(),
});

/**
 * Agrega una foto a la orden. Valida que el equipo sea del negocio, que no se
 * supere el tope y recién entonces inserta (scopeado por `negocio_id`).
 */
export async function agregarFotoEquipo(
  _prev: FotoActionResult,
  formData: FormData,
): Promise<FotoActionResult> {
  const parsed = agregarFotoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }
  const { slug, equipo_id: equipoId, url, tipo } = parsed.data;

  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { data: equipo, error: errorEquipo } = await supabase
    .from("equipos")
    .select("id")
    .eq("id", equipoId)
    .eq("negocio_id", negocio.id)
    .maybeSingle();
  if (errorEquipo) {
    console.error("[agregarFotoEquipo] equipo:", errorEquipo.message);
    return { ok: false, error: "No se pudo verificar la reparación." };
  }
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  const { data: existentes, error: errorConteo } = await supabase
    .from("equipo_fotos")
    .select("id")
    .eq("negocio_id", negocio.id)
    .eq("equipo_id", equipoId);
  if (errorConteo) {
    console.error("[agregarFotoEquipo] conteo:", errorConteo.message);
    return { ok: false, error: "No se pudo verificar el límite de fotos." };
  }
  if ((existentes?.length ?? 0) >= MAX_FOTOS_EQUIPO) {
    return { ok: false, error: "Máximo 4 fotos por orden." };
  }

  const { error } = await supabase.from("equipo_fotos").insert({
    negocio_id: negocio.id,
    equipo_id: equipoId,
    url,
    tipo,
  });
  if (error) {
    console.error("[agregarFotoEquipo] insert:", error.message);
    return { ok: false, error: "No se pudo guardar la foto." };
  }

  revalidatePath(`/${slug}/reparaciones/${equipoId}`);
  return { ok: true };
}

/**
 * Elimina una foto por id, scopeada al negocio (el `negocio_id` de la fila debe
 * coincidir con el del usuario: nunca se borra una foto ajena).
 */
export async function eliminarFotoEquipo(
  _prev: FotoActionResult,
  formData: FormData,
): Promise<FotoActionResult> {
  const parsed = eliminarFotoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const { slug, foto_id: fotoId, equipo_id: equipoId } = parsed.data;

  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("equipo_fotos")
    .delete()
    .eq("id", fotoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[eliminarFotoEquipo] delete:", error.message);
    return { ok: false, error: "No se pudo eliminar la foto." };
  }

  revalidatePath(`/${slug}/reparaciones/${equipoId ?? ""}`);
  return { ok: true };
}
