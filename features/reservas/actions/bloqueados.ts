// features/reservas/actions/bloqueados.ts
//
// Server Actions del negocio para frenar reservas online de un teléfono
// (Ronda 12): bloquear/desbloquear teléfonos y anular turnos en lote.
// Orden del repo: zod -> requireNegocio (sesión + membresía) -> supabase server
// (RLS por membresía) -> revalidatePath. Toda la escritura queda scopeada por
// `negocio_id`: nunca se toca un turno ni un bloqueo de otro negocio.
//
// El bloqueo real de la reserva pública lo aplica `crear_reserva_online`
// (docs/ronda12-sql.md) devolviendo motivo `bloqueado`.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";
import { hoyArgentina } from "@/lib/domain/formato";
import { esTurnoFuturoNoCancelado, telefonoClave } from "@/lib/domain/reservas";

export type BloqueoActionResult = {
  ok: boolean;
  error?: string;
  /** Turnos anulados como parte de la operación (0 si no correspondía). */
  anulados?: number;
};

const bloquearTelefonoSchema = z.object({
  slug: z.string().trim().min(1),
  telefono: z.string().trim().min(1).max(60),
  // Checkbox: "1" = también anular sus turnos futuros; ausente = solo bloquear.
  anular_futuros: z.enum(["0", "1"]).optional(),
});

const anularSeleccionSchema = z.object({
  slug: z.string().trim().min(1),
  turno_ids: z.array(z.uuid()).min(1).max(500),
});

const desbloquearSchema = z.object({
  slug: z.string().trim().min(1),
  id: z.uuid(),
});

/**
 * Bloquea el teléfono (normalizado a 10 dígitos) en el negocio y, si se pidió,
 * anula también sus turnos futuros no cancelados de ese negocio.
 */
export async function bloquearTelefono(
  _prev: BloqueoActionResult,
  formData: FormData,
): Promise<BloqueoActionResult> {
  const parsed = bloquearTelefonoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;
  const clave = telefonoClave(input.telefono);
  if (!clave) return { ok: false, error: "El teléfono no es válido." };

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("telefonos_bloqueados")
    .upsert(
      { negocio_id: negocio.id, telefono: clave, motivo: null },
      { onConflict: "negocio_id,telefono", ignoreDuplicates: true },
    );
  if (error) {
    console.error("[bloquearTelefono] upsert:", error.message);
    return { ok: false, error: "No se pudo bloquear el teléfono." };
  }

  let anulados = 0;
  if (input.anular_futuros === "1") {
    const hoy = hoyArgentina();
    const { data, error: errorTurnos } = await supabase
      .from("turnos")
      .select("id, fecha, estado, telefono")
      .eq("negocio_id", negocio.id)
      .gte("fecha", hoy);
    if (errorTurnos) {
      console.error("[bloquearTelefono] turnos:", errorTurnos.message);
      return {
        ok: false,
        error: "Se bloqueó el teléfono, pero no se pudieron leer sus turnos.",
      };
    }
    const turnos = (data ?? []) as Array<{
      id: string;
      fecha: string;
      estado: string | null;
      telefono: string | null;
    }>;
    const ids = turnos
      .filter(
        (turno) =>
          esTurnoFuturoNoCancelado(turno, hoy) &&
          telefonoClave(turno.telefono) === clave,
      )
      .map((turno) => turno.id);
    if (ids.length > 0) {
      const { data: actualizados, error: errorAnular } = await supabase
        .from("turnos")
        .update({ estado: "cancelado" })
        .in("id", ids)
        .eq("negocio_id", negocio.id)
        .select("id");
      if (errorAnular) {
        console.error("[bloquearTelefono] anular:", errorAnular.message);
        return {
          ok: false,
          error:
            "Se bloqueó el teléfono, pero no se pudieron anular los turnos.",
        };
      }
      anulados = Array.isArray(actualizados) ? actualizados.length : ids.length;
    }
  }

  revalidatePath(`/${input.slug}`);
  revalidatePath(`/${input.slug}/configuracion`);
  return { ok: true, anulados };
}

/**
 * Anula en lote los turnos seleccionados en la sección Reservas. Misma
 * anulación que el resto de la agenda (estado 'cancelado'), siempre
 * scopeada al negocio actual por `negocio_id`.
 */
export async function anularTurnosSeleccionados(
  _prev: BloqueoActionResult,
  formData: FormData,
): Promise<BloqueoActionResult> {
  const parsed = anularSeleccionSchema.safeParse({
    slug: formData.get("slug"),
    turno_ids: formData.getAll("turno_ids").map(String),
  });
  if (!parsed.success) return { ok: false, error: "Elegí al menos un turno." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("turnos")
    .update({ estado: "cancelado" })
    .in("id", input.turno_ids)
    .eq("negocio_id", negocio.id)
    .select("id");
  if (error) {
    console.error("[anularTurnosSeleccionados] update:", error.message);
    return { ok: false, error: "No se pudieron anular los turnos." };
  }

  revalidatePath(`/${input.slug}`);
  return { ok: true, anulados: Array.isArray(data) ? data.length : 0 };
}

/** Quita el teléfono de la lista de bloqueados del negocio. */
export async function desbloquearTelefono(
  _prev: BloqueoActionResult,
  formData: FormData,
): Promise<BloqueoActionResult> {
  const parsed = desbloquearSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("telefonos_bloqueados")
    .delete()
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[desbloquearTelefono] delete:", error.message);
    return { ok: false, error: "No se pudo desbloquear el teléfono." };
  }

  revalidatePath(`/${input.slug}/configuracion`);
  revalidatePath(`/${input.slug}`);
  return { ok: true };
}
