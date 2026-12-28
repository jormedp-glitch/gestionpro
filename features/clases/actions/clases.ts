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
import { faltaColumnaDias, normalizarDiasSemana } from "@/lib/domain/clases";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type ClaseActionResult = {
  ok: boolean;
  error?: string;
  /** Estado resultante tras alternar activo (para el aviso de la UI). */
  activo?: boolean;
};

/** Hora en formato HH:MM (00:00..23:59). */
const horaSchema = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Hora inválida");

/** Fecha YYYY-MM-DD (la del dominio; la validación real la hace la DB). */
const fechaSchema = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida");

/** Un día enviado por el formulario (string o número) → entero 0..6. */
const diaSchema = z
  .union([z.number(), z.string()])
  .transform((valor) =>
    typeof valor === "string" && valor.trim() === ""
      ? Number.NaN
      : Number(valor),
  )
  .refine((valor) => Number.isInteger(valor) && valor >= 0 && valor <= 6, {
    message: "Día inválido",
  });

/** Días de la semana: enteros 0..6, mínimo uno, sin repetidos; orden lunes..domingo. */
const diasSemanaSchema = z
  .array(diaSchema)
  .min(1, "Elegí al menos un día")
  .superRefine((dias, ctx) => {
    if (new Set(dias).size !== dias.length) {
      ctx.addIssue({
        code: "custom",
        message: "No repitas días",
      });
    }
  })
  .transform((dias) => normalizarDiasSemana(dias));

const claseBaseSchema = z.object({
  slug: z.string().min(1, "Datos inválidos."),
  nombre: z.string().trim().min(1, "Completá el nombre").max(80),
  grupo: z.string().trim().max(60).optional(),
  dias_semana: diasSemanaSchema,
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

/**
 * Entradas del formulario con `dias_semana` armado a partir de los checkboxes
 * (varias entradas con el mismo nombre). Si viene un formulario viejo con
 * `dia_semana` y sin checkboxes, se interpreta como un único día.
 */
function entradasDeClase(formData: FormData): Record<string, unknown> {
  const entradas = Object.fromEntries(formData) as Record<string, unknown>;
  const dias = formData.getAll("dias_semana").map((valor) => String(valor));
  const diaLegacy = formData.get("dia_semana");
  entradas.dias_semana = formData.has("dias_semana")
    ? dias
    : diaLegacy !== null && diaLegacy !== ""
      ? [String(diaLegacy)]
      : [];
  return entradas;
}

/** Campos editables de una clase, normalizando opcionales a null. */
function datosClase(input: z.infer<typeof claseBaseSchema>) {
  const dias = input.dias_semana;
  return {
    nombre: input.nombre,
    grupo: input.grupo || null,
    // `dia_semana` conserva el PRIMER día (orden lunes..domingo) por compatibilidad.
    dias_semana: dias,
    dia_semana: dias[0] ?? 0,
    hora: input.hora,
    duracion_min: input.duracion_min,
    cupo: input.cupo,
    profesional_id: input.profesional_id ?? null,
  };
}

/** Copia de los datos sin `dias_semana` (fallback si la columna no existe aún). */
function sinDiasSemana(
  datos: Record<string, unknown>,
): Record<string, unknown> {
  const copia: Record<string, unknown> = { ...datos };
  delete copia.dias_semana;
  return copia;
}

export async function crearClase(
  _prev: ClaseActionResult,
  formData: FormData,
): Promise<ClaseActionResult> {
  const parsed = claseBaseSchema.safeParse(entradasDeClase(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }
  const input = parsed.data;
  const datos = datosClase(input);

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  let { error } = await supabase.from("clases_grupales").insert({
    negocio_id: negocio.id,
    ...datos,
    activo: true,
  });
  // SQL de la Ronda 9 sin correr: se guarda solo con `dia_semana` (primer día).
  if (error && faltaColumnaDias(error.message)) {
    ({ error } = await supabase.from("clases_grupales").insert({
      negocio_id: negocio.id,
      ...sinDiasSemana(datos),
      activo: true,
    }));
  }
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
  const parsed = actualizarClaseSchema.safeParse(entradasDeClase(formData));
  if (!parsed.success) {
    return {
      ok: false,
      error: parsed.error.issues[0]?.message ?? "Datos inválidos.",
    };
  }
  const input = parsed.data;
  const datos = {
    ...datosClase(input),
    ...(input.activo === undefined ? {} : { activo: input.activo }),
  };

  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();
  let { error } = await supabase
    .from("clases_grupales")
    .update(datos)
    .eq("id", input.id)
    .eq("negocio_id", negocio.id);
  // SQL de la Ronda 9 sin correr: se guarda solo con `dia_semana` (primer día).
  if (error && faltaColumnaDias(error.message)) {
    ({ error } = await supabase
      .from("clases_grupales")
      .update(sinDiasSemana(datos))
      .eq("id", input.id)
      .eq("negocio_id", negocio.id));
  }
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
  return { ok: true, activo: input.activo };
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
