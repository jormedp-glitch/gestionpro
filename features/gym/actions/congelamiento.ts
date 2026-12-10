// features/gym/actions/congelamiento.ts
//
// Server Actions del congelamiento de cuota (Fase 4). Congelar marca
// `gym_alumnos.congelado_desde = hoy`; descongelar corre el vencimiento de la
// cuota por los días congelados y deja el registro histórico en
// `cuota_congelamientos`. Toda escritura: zod → requireNegocio → supabase
// server → revalidatePath, scopeada por `negocio_id`.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  diasCongelados,
  nuevoVencimientoCongelado,
} from "@/lib/domain/congelamiento";
import { hoyArgentina } from "@/lib/domain/formato";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type CongelamientoActionResult = { ok: boolean; error?: string };

const congelarSchema = z.object({
  slug: z.string().min(1),
  cliente_id: z.string().min(1),
});

const descongelarSchema = congelarSchema;

/**
 * Congela la cuota del alumno desde hoy. Si ya está congelada no cambia la
 * fecha original (idempotente a nivel de mensaje, no de escritura).
 */
export async function congelarCuota(
  _prev: CongelamientoActionResult,
  formData: FormData,
): Promise<CongelamientoActionResult> {
  const parsed = congelarSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const { slug, cliente_id: clienteId } = parsed.data;

  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { data: alumno, error: errorAlumno } = await supabase
    .from("gym_alumnos")
    .select("congelado_desde")
    .eq("cliente_id", clienteId)
    .eq("negocio_id", negocio.id)
    .maybeSingle<{ congelado_desde: string | null }>();
  if (errorAlumno || !alumno) {
    console.error(
      "[congelarCuota] select:",
      errorAlumno?.message ?? "alumno no encontrado",
    );
    return { ok: false, error: "No se encontró el alumno." };
  }
  if (alumno.congelado_desde) {
    return { ok: false, error: "La cuota ya está congelada." };
  }

  const { error: errorUpdate } = await supabase
    .from("gym_alumnos")
    .update({ congelado_desde: hoyArgentina() })
    .eq("cliente_id", clienteId)
    .eq("negocio_id", negocio.id);
  if (errorUpdate) {
    console.error("[congelarCuota] update:", errorUpdate.message);
    return { ok: false, error: "No se pudo congelar la cuota." };
  }

  revalidatePath(`/${slug}/gestion`);
  revalidatePath(`/${slug}/gym/alumnos/${clienteId}`);
  return { ok: true };
}

/**
 * Descongela la cuota: calcula los días congelados, corre el vencimiento esos
 * días, limpia `congelado_desde` y registra el período en el historial. Si la
 * actualización del vencimiento falla se restaura el estado congelado para no
 * dejar la cuota a medio descongelar.
 */
export async function descongelarCuota(
  _prev: CongelamientoActionResult,
  formData: FormData,
): Promise<CongelamientoActionResult> {
  const parsed = descongelarSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const { slug, cliente_id: clienteId } = parsed.data;

  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { data: alumno, error: errorAlumno } = await supabase
    .from("gym_alumnos")
    .select("congelado_desde")
    .eq("cliente_id", clienteId)
    .eq("negocio_id", negocio.id)
    .maybeSingle<{ congelado_desde: string | null }>();
  if (errorAlumno || !alumno) {
    console.error(
      "[descongelarCuota] select:",
      errorAlumno?.message ?? "alumno no encontrado",
    );
    return { ok: false, error: "No se encontró el alumno." };
  }
  const desde = alumno.congelado_desde;
  if (!desde) {
    return { ok: false, error: "La cuota no está congelada." };
  }

  const { data: cliente, error: errorCliente } = await supabase
    .from("clientes")
    .select("vence")
    .eq("id", clienteId)
    .eq("negocio_id", negocio.id)
    .maybeSingle<{ vence: string | null }>();
  if (errorCliente || !cliente) {
    console.error(
      "[descongelarCuota] cliente:",
      errorCliente?.message ?? "cliente no encontrado",
    );
    return { ok: false, error: "No se encontró el alumno." };
  }

  const hoy = hoyArgentina();
  const dias = diasCongelados(desde, hoy);
  const nuevo = nuevoVencimientoCongelado(cliente.vence ?? null, dias);

  const { error: errorClear } = await supabase
    .from("gym_alumnos")
    .update({ congelado_desde: null })
    .eq("cliente_id", clienteId)
    .eq("negocio_id", negocio.id);
  if (errorClear) {
    console.error("[descongelarCuota] clear:", errorClear.message);
    return { ok: false, error: "No se pudo descongelar la cuota." };
  }

  if (nuevo) {
    const { error: errorVence } = await supabase
      .from("clientes")
      .update({ vence: nuevo })
      .eq("id", clienteId)
      .eq("negocio_id", negocio.id);
    if (errorVence) {
      console.error("[descongelarCuota] vence:", errorVence.message);
      // Compensación: la cuota vuelve a quedar congelada desde la fecha previa.
      const { error: errorRestore } = await supabase
        .from("gym_alumnos")
        .update({ congelado_desde: desde })
        .eq("cliente_id", clienteId)
        .eq("negocio_id", negocio.id);
      if (errorRestore) {
        console.error("[descongelarCuota] restore:", errorRestore.message);
      }
      return { ok: false, error: "No se pudo descongelar la cuota." };
    }
  }

  // Historial: no bloquea la operación (la cuota ya quedó descongelada). Si el
  // SQL todavía no se aplicó, se registra el error y el flujo sigue.
  const { error: errorHistorial } = await supabase
    .from("cuota_congelamientos")
    .insert({
      negocio_id: negocio.id,
      alumno_id: clienteId,
      desde,
      hasta: hoy,
      dias,
    });
  if (errorHistorial) {
    console.error("[descongelarCuota] historial:", errorHistorial.message);
  }

  revalidatePath(`/${slug}/gestion`);
  revalidatePath(`/${slug}/gym/alumnos/${clienteId}`);
  return { ok: true };
}
