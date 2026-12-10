// features/gym/actions/mensaje.ts
//
// Server Action del video-mensaje del profe para un alumno (Fase 2). Guarda una
// URL de video (o la limpia con "") en `gym_alumnos.mensaje_video_url`, siempre
// scopeada al negocio. El alumno la ve en su portal público.
//
// Orden del repo: zod → requireNegocio → supabase server → revalidatePath.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type MensajeActionResult = { ok: boolean; error?: string };

const URL_HTTP = /^https?:\/\/\S+$/i;

const guardarMensajeSchema = z.object({
  slug: z.string().min(1),
  cliente_id: z.string().min(1),
  mensaje_video_url: z
    .string()
    .trim()
    .max(1000)
    .refine((valor) => valor === "" || URL_HTTP.test(valor), {
      message: "El video debe ser una URL http(s).",
    }),
});

export async function guardarMensajeVideo(
  _prev: MensajeActionResult,
  formData: FormData,
): Promise<MensajeActionResult> {
  const parsed = guardarMensajeSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }
  const {
    slug,
    cliente_id: clienteId,
    mensaje_video_url: mensajeVideoUrl,
  } = parsed.data;

  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("gym_alumnos")
    .update({ mensaje_video_url: mensajeVideoUrl.trim() || null })
    .eq("cliente_id", clienteId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[guardarMensajeVideo] update:", error.message);
    return { ok: false, error: "No se pudo guardar el mensaje." };
  }

  revalidatePath(`/${slug}/gestion`);
  revalidatePath(`/${slug}/gym/alumnos/${clienteId}`);
  return { ok: true };
}
