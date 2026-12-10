// features/clases/actions/clases.ts
//
// Server Actions of group classes (Fase 4). Repo order: zod → requireNegocio
// (session + membership) → supabase server → revalidatePath. Every write is
// scoped by `negocio_id` so one business never touches another's rows.
//
// Enrollment goes through the `inscribir_clase` RPC: it locks the class row
// (`for update`) and counts inside the same transaction, so the cupo can never
// be oversold. The RPC returns a short status string that we map to a result.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type ClaseActionResult = { ok: boolean; error?: string };

/** Hora en formato HH:MM (00:00..23:59). */
const horaSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida");

/** Fecha YYYY-MM-DD (la del dominio; la validación real la hace la DB). */
const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

const claseBaseSchema = z.object({
  slug: z.string().min(1, "Datos inválidos."),
  nombre: z.string().trim().min(1, "Completá el nombre").max(80),
  grupo: z.string().trim().max(60).optional(),
  dia_semana: z.coerce
    .number()
    .int("Día inválido")
    .min(0, "Día inválido")
    .max(6, "Día inválido"),
  hora: horaSchema,
  duracion_min: z.coerce.number().int().positive("Duración inválida"),
  cupo: z.coerce.number().int().positive("Cupo inválido"),
  profesional_id: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.uuid().optional(),
  ),
  activo: z
    .enum(["true", "false"])
    .transform((valor) => valor === "true")
    .optional(),
});

const actualizarClaseSchema = claseBaseSchema.extend({
  id: z.uuid(),
});

const alternarActivoClaseSchema = z.object({
  slug: z.string().min(1),
  id: z.uuid(),
  activo: z.enum(["true", "false"]).transform((valor) => valor === "true"),
});

const inscribirAlumnoSchema = z.object({
  slug: z.string().min(1),
  clase_id: z.uuid(),
  alumno_id: z.uuid(),
});

const desinscribirAlumnoSchema = z.object({
  slug: z.string().min(1),
  clase_id: z.uuid(),
  alumno_id: z.uuid(),
});

const marcarAsistenciaSchema = z.object({
  slug: z.string().min(1),
  clase_id: z.uuid(),
  alumno_id: z.uuid(),
  fecha: fechaSchema,
  presente: z.enum(["true", "false"]).transform((valor) => valor === "true"),
});

/** Campos editables de una clase, normalizando opcionales a null. */
function datosClase(input: z.infer<typeof claseBaseSchema>) {
  return {
    nombre: input.nombre,
    grupo: input.grupo || null,
    dia_semana: input.dia_semana,
    hora: input.hora,
    duracion_min: input.duracion_min,
    cupo: input.cupo,
    profesional_id: input.profesional_id ?? null,
  };
}

export async function crearClase(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = claseBaseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  const { error } = await supabase.from("clases_grupales").insert({
    negocio_id: negocio.id,
    ...datosClase(input),
    activo: true,
  });
  if (error) {
    console.error("[crearClase] insert:", error.message);
    return { ok: false, error: "No se pudo agregar la clase." };
  }

  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

export async function actualizarClase(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = actualizarClaseSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  const { error } = await supabase
    .from("clases_grupales")
    .update({
      ...datosClase(input),
      ...(input.activo === undefined ? {} : { activo: input.activo }),
    })
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[actualizarClase] update:", error.message);
    return { ok: false, error: "No se pudo guardar la clase." };
  }

  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

export async function alternarActivoClase(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = alternarActivoClaseSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  const { error } = await supabase
    .from("clases_grupales")
    .update({ activo: input.activo })
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[alternarActivoClase] update:", error.message);
    return { ok: false, error: "No se pudo cambiar el estado." };
  }

  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

/** Maps the RPC status string to the action result. */
function mensajeInscripcion(resultado: string | null): string | null {
  switch (resultado) {
    case "ok":
      return null;
    case "lleno":
      return "La clase está llena.";
    case "duplicado":
      return "Ese alumno ya está inscripto.";
    case "no_encontrada":
      return "La clase no existe.";
    case "no_autorizado":
      return "No tenés permiso.";
    default:
      return "No se pudo inscribir.";
  }
}

export async function inscribirAlumno(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = inscribirAlumnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("inscribir_clase", {
    p_negocio_id: negocio.id,
    p_clase_id: input.clase_id,
    p_alumno_id: input.alumno_id,
  });
  if (error) {
    console.error("[inscribirAlumno] rpc:", error.message);
    return { ok: false, error: "No se pudo inscribir." };
  }

  const mensaje = mensajeInscripcion((data as string | null) ?? null);
  if (mensaje) return { ok: false, error: mensaje };

  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

export async function desinscribirAlumno(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = desinscribirAlumnoSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  const { error } = await supabase
    .from("clase_inscripciones")
    .delete()
    .eq("clase_id", input.clase_id)
    .eq("alumno_id", input.alumno_id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[desinscribirAlumno] delete:", error.message);
    return { ok: false, error: "No se pudo desinscribir." };
  }

  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

export async function marcarAsistencia(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = marcarAsistenciaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const input = parsed.data;

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  const { error } = await supabase.from("clase_asistencias").upsert(
    {
      negocio_id: negocio.id,
      clase_id: input.clase_id,
      alumno_id: input.alumno_id,
      fecha: input.fecha,
      presente: input.presente,
    },
    { onConflict: "clase_id,alumno_id,fecha" },
  );
  if (error) {
    console.error("[marcarAsistencia] upsert:", error.message);
    return { ok: false, error: "No se pudo registrar la asistencia." };
  }

  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}
