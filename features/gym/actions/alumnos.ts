// features/gym/actions/alumnos.ts
//
// Server Actions de la ficha del alumno (R2, R3). El alta escribe en dos tablas:
// el cliente (núcleo) y la ficha gym_alumnos, con compensación si la ficha falla.
// Toda escritura: zod → requireNegocio → supabase server → revalidatePath.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  proximoVencimientoPorFrecuencia,
  type FrecuenciaUnidad,
} from "@/lib/domain/cuotas";
import { hoyArgentina } from "@/lib/domain/formato";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type GymActionResult = { ok: boolean; error?: string };

/** Numérico opcional de un <form>: "" (input vacío) y ausente → undefined. */
const numeroOpcional = z.preprocess(
  (valor) => (valor === "" ? undefined : valor),
  z.coerce.number().positive("Completá todos los campos").optional(),
);

/** Entero opcional (frecuencia): "" y ausente → undefined. */
const enteroOpcional = z.preprocess(
  (valor) =>
    valor === "" || valor === undefined || valor === null ? undefined : valor,
  z.coerce.number().int().positive().optional(),
);

const frecuenciaUnidadSchema = z.enum(["dia", "semana", "mes", "anio"]);

const agregarAlumnoSchema = z.object({
  slug: z.string().min(1),
  nombre: z.string().trim().min(1, "Completá todos los campos"),
  telefono: z.string().trim().optional(),
  email: z
    .string()
    .trim()
    .pipe(z.literal("").or(z.email("Ingresá un email válido")))
    .optional(),
  objetivo: z.string().trim().optional(),
  notas: z.string().trim().optional(),
  altura_cm: numeroOpcional,
  fecha_nac: z.string().trim().optional(),
  // Membresía (profesor): plan, cuota y frecuencia con la que se renueva.
  plan: z.string().trim().optional(),
  cuota: numeroOpcional,
  frecuencia_unidad: frecuenciaUnidadSchema.optional(),
  frecuencia_intervalo: enteroOpcional,
  // Vencimiento inicial; vacío = hoy + 1 período de la frecuencia elegida.
  vence: z.string().trim().optional(),
  // Profe a cargo y grupo/categoría (Ronda 5). "" = sin asignar.
  profesional_id: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.uuid().optional(),
  ),
  grupo: z.string().trim().max(60).optional(),
});

const actualizarAlumnoSchema = agregarAlumnoSchema.extend({
  cliente_id: z.string().min(1),
});

const eliminarAlumnoSchema = z.object({
  slug: z.string().min(1),
  cliente_id: z.string().min(1),
});

const regenerarCodigoAccesoSchema = z.object({
  slug: z.string().min(1),
  cliente_id: z.string().min(1),
});

/**
 * Alta de alumno (R2): cliente (núcleo) + ficha gym_alumnos en dos pasos. El
 * `portal_token` lo genera la DB. Si la ficha falla se borra el cliente
 * recién creado: sin gym_alumnos el cliente no es un alumno.
 */
export async function agregarAlumno(
  _prev: GymActionResult,
  formData: FormData,
): Promise<GymActionResult> {
  const parsed = agregarAlumnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  // Profe a cargo (Ronda 5): si viene, debe pertenecer al negocio.
  if (input.profesional_id) {
    const { data: profe, error: errorProfe } = await supabase
      .from("profesionales")
      .select("id")
      .eq("id", input.profesional_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle();
    if (errorProfe || !profe) {
      console.error(
        "[agregarAlumno] profesional:",
        errorProfe?.message ?? "profe no encontrado",
      );
      return { ok: false, error: "El profe elegido no está disponible." };
    }
  }

  const unidad = (input.frecuencia_unidad ?? "mes") as FrecuenciaUnidad;
  const intervalo = input.frecuencia_intervalo ?? 1;
  // Vencimiento inicial: el elegido o hoy + 1 período de la frecuencia.
  const vence =
    input.vence ||
    proximoVencimientoPorFrecuencia(null, hoyArgentina(), unidad, intervalo);

  const { data: cliente, error: errorCliente } = await supabase
    .from("clientes")
    .insert({
      negocio_id: negocio.id,
      nombre: input.nombre,
      telefono: input.telefono || null,
      email: input.email || null,
      plan: input.plan || "",
      cuota: input.cuota ?? null,
      vence,
      frecuencia_unidad: unidad,
      frecuencia_intervalo: intervalo,
      estado: "activo",
    })
    .select("id")
    .single();
  if (errorCliente) {
    console.error("[agregarAlumno] cliente:", errorCliente.message);
    return { ok: false, error: "No se pudo guardar el alumno." };
  }

  const { error: errorAlumno } = await supabase.from("gym_alumnos").insert({
    cliente_id: cliente.id,
    negocio_id: negocio.id,
    objetivo: input.objetivo || null,
    notas: input.notas || null,
    altura_cm: input.altura_cm ?? null,
    fecha_nac: input.fecha_nac || null,
    profesional_id: input.profesional_id ?? null,
    grupo: input.grupo || null,
  });
  if (errorAlumno) {
    console.error("[agregarAlumno] gym_alumnos:", errorAlumno.message);
    // Compensación (R2): sin ficha, el cliente no debe quedar creado.
    const { error: errorCompensacion } = await supabase
      .from("clientes")
      .delete()
      .eq("id", cliente.id)
      .eq("negocio_id", negocio.id);
    if (errorCompensacion) {
      console.error("[agregarAlumno] compensación:", errorCompensacion.message);
    }
    return { ok: false, error: "No se pudo guardar el alumno." };
  }

  revalidatePath(`/${input.slug}`);
  // El alta también se dispara desde el módulo consolidado /gestion (profesor).
  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

/**
 * Edición de la ficha del alumno (R2): cliente (nombre/contacto) + ficha
 * gym_alumnos (objetivo/notas/altura/nacimiento), ambos scopeados al negocio.
 */
export async function actualizarAlumno(
  _prev: GymActionResult,
  formData: FormData,
): Promise<GymActionResult> {
  const parsed = actualizarAlumnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const unidad = (input.frecuencia_unidad ?? "mes") as FrecuenciaUnidad;
  const intervalo = input.frecuencia_intervalo ?? 1;

  // Profe a cargo (Ronda 5): si viene, debe pertenecer al negocio.
  if (input.profesional_id) {
    const { data: profe, error: errorProfe } = await supabase
      .from("profesionales")
      .select("id")
      .eq("id", input.profesional_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle();
    if (errorProfe || !profe) {
      console.error(
        "[actualizarAlumno] profesional:",
        errorProfe?.message ?? "profe no encontrado",
      );
      return { ok: false, error: "El profe elegido no está disponible." };
    }
  }

  // Pre-chequeo (R2): sin ficha no se toca el cliente — evita una escritura
  // parcial que después no se puede deshacer.
  const { data: ficha, error: errorFicha } = await supabase
    .from("gym_alumnos")
    .select("cliente_id")
    .eq("cliente_id", input.cliente_id)
    .eq("negocio_id", negocio.id)
    .maybeSingle<{ cliente_id: string }>();
  if (errorFicha || !ficha) {
    console.error(
      "[actualizarAlumno] ficha:",
      errorFicha?.message ?? "ficha no encontrada",
    );
    return { ok: false, error: "No se encontró el alumno." };
  }

  const { data: cliente, error: errorCliente } = await supabase
    .from("clientes")
    .update({
      nombre: input.nombre,
      telefono: input.telefono || null,
      email: input.email || null,
      plan: input.plan || "",
      cuota: input.cuota ?? null,
      vence: input.vence || null,
      frecuencia_unidad: unidad,
      frecuencia_intervalo: intervalo,
    })
    .eq("id", input.cliente_id)
    .eq("negocio_id", negocio.id)
    .select("id");
  if (errorCliente) {
    console.error("[actualizarAlumno] cliente:", errorCliente.message);
    return { ok: false, error: "No se pudo guardar el alumno." };
  }
  if (!cliente || cliente.length === 0) {
    return { ok: false, error: "No se encontró el alumno." };
  }

  const { data: alumno, error: errorAlumno } = await supabase
    .from("gym_alumnos")
    .update({
      objetivo: input.objetivo || null,
      notas: input.notas || null,
      altura_cm: input.altura_cm ?? null,
      fecha_nac: input.fecha_nac || null,
      profesional_id: input.profesional_id ?? null,
      grupo: input.grupo || null,
    })
    .eq("cliente_id", input.cliente_id)
    .eq("negocio_id", negocio.id)
    .select("cliente_id");
  if (errorAlumno) {
    console.error("[actualizarAlumno] gym_alumnos:", errorAlumno.message);
    return { ok: false, error: "No se pudo guardar el alumno." };
  }
  if (!alumno || alumno.length === 0) {
    return { ok: false, error: "No se encontró el alumno." };
  }

  revalidatePath(`/${input.slug}`);
  revalidatePath(`/${input.slug}/gestion`);
  return { ok: true };
}

/**
 * Baja del alumno (R2): se borra el cliente y con él caen las tablas gym_* y
 * turnos quedan con cliente_id null. Los cobros se conservan en la Caja
 * (cobros.cliente_id ON DELETE SET NULL). Scopeado al negocio.
 */
export async function eliminarAlumno(
  _prev: GymActionResult,
  formData: FormData,
): Promise<GymActionResult> {
  const parsed = eliminarAlumnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, cliente_id: clienteId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("clientes")
    .delete()
    .eq("id", clienteId)
    .eq("negocio_id", negocio.id)
    .select("id");
  if (error) {
    console.error("[eliminarAlumno] delete:", error.message);
    return { ok: false, error: "No se pudo eliminar el alumno." };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "No se encontró el alumno." };
  }

  revalidatePath(`/${slug}`);
  revalidatePath(`/${slug}/gestion`);
  return { ok: true };
}

/**
 * Regenera el `portal_token` del alumno (R3): el link viejo del portal deja
 * de servir. El token es la capacidad de acceso (AD-2), no el codigo_acceso.
 */
export async function regenerarCodigoAcceso(
  _prev: GymActionResult,
  formData: FormData,
): Promise<GymActionResult> {
  const parsed = regenerarCodigoAccesoSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, cliente_id: clienteId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { data, error } = await supabase
    .from("gym_alumnos")
    .update({ portal_token: crypto.randomUUID() })
    .eq("cliente_id", clienteId)
    .eq("negocio_id", negocio.id)
    .select("cliente_id");
  if (error) {
    console.error("[regenerarCodigoAcceso] update:", error.message);
    return { ok: false, error: "No se pudo regenerar el acceso." };
  }
  if (!data || data.length === 0) {
    return { ok: false, error: "No se encontró el alumno." };
  }

  revalidatePath(`/${slug}`);
  return { ok: true };
}
