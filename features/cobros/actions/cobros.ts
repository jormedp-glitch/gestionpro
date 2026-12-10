// features/cobros/actions/cobros.ts
//
// Server Actions del feature cobros (R10, R11). Registrar un cobro escribe en
// dos tablas: el cobro (historial) y el vencimiento del cliente; si el update
// del cliente falla se borra el cobro recién insertado (compensación) para no
// dejar un movimiento sin su efecto en la cuota. Toda escritura pasa por
// zod v4 → requireNegocio → supabase server → revalidatePath.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  proximoVencimientoPorFrecuencia,
  type FrecuenciaUnidad,
} from "@/lib/domain/cuotas";
import { MEDIOS_PAGO } from "@/lib/domain/medios-pago";
import { hoyArgentina } from "@/lib/domain/formato";
import {
  calcularSaldoReparacion,
  puedeCobrarRevision,
} from "@/lib/domain/reparaciones-cobro";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";

export type CobroActionResult = { ok: boolean; error?: string };

/** UUID opcional de idempotencia: input vacío → undefined. */
const cobroIdOpcional = z.preprocess(
  (valor) =>
    valor === "" || valor === null || valor === undefined ? undefined : valor,
  z.uuid().optional(),
);

const registrarCobroSchema = z.object({
  slug: z.string().min(1),
  cliente_id: z.string().min(1),
  monto: z.coerce.number().positive("Completá todos los campos"),
  concepto: z.string().trim().optional(),
  medio_pago: z.enum(MEDIOS_PAGO, "Medio de pago inválido"),
  fecha: z.string().trim().min(1, "Completá todos los campos"),
  cobro_id: cobroIdOpcional,
});

/** UUID opcional: un input vacío se normaliza a undefined. */
const idOpcional = z.preprocess(
  (valor) => (valor === "" || valor === null ? undefined : valor),
  z.uuid().optional(),
);

/**
 * Cobro en contexto (peluquería/taller): se imputa a un turno o equipo (o,
 * sin contexto, a un cliente de mostrador). No toca el plan/vence del
 * cliente: peluquería y taller son pay-per-service.
 */
const registrarCobroContextoSchema = z
  .object({
    slug: z.string().min(1),
    monto: z.coerce.number().positive("Completá el monto"),
    concepto: z.string().trim().optional(),
    medio_pago: z.enum(MEDIOS_PAGO, "Medio de pago inválido"),
    fecha: z.string().trim().min(1, "Completá la fecha"),
    cliente_id: idOpcional,
    turno_id: idOpcional,
    equipo_id: idOpcional,
    cobro_id: cobroIdOpcional,
  })
  .refine(
    (d) => Boolean(d.cliente_id || d.turno_id || d.equipo_id),
    "El cobro necesita un cliente, un turno o un equipo.",
  );

const pagoAlumnoSchema = registrarCobroSchema.extend({
  pago_id: z.uuid(),
  cliente_id: z.uuid(),
  fecha: z.iso.date(),
  monto: z
    .string()
    .regex(/^\d{1,12}(\.\d{1,2})?$/)
    .transform(Number)
    .pipe(z.number().positive()),
});

/** A class payment posts to Caja without changing the student's plan. */
export async function registrarPagoAlumno(
  _prev: CobroActionResult,
  formData: FormData,
): Promise<CobroActionResult> {
  const parsed = pagoAlumnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success)
    return {
      ok: false,
      error: "Revisa el alumno, el monto, la fecha y el medio de pago.",
    };
  const { slug, cliente_id, pago_id, monto, concepto, fecha, medio_pago } =
    parsed.data;
  const negocio = await requireNegocio(slug);
  if (negocio.rubro !== "profesor")
    return {
      ok: false,
      error: "Esta operación solo está disponible para profesores.",
    };

  const supabase = await createClient();
  // The two tenant FKs are independent; require both sides of the 1:1 link.
  const { data: alumno, error: lookupError } = await supabase
    .from("gym_alumnos")
    .select("cliente_id, clientes!inner(negocio_id)")
    .eq("cliente_id", cliente_id)
    .eq("negocio_id", negocio.id)
    .eq("clientes.negocio_id", negocio.id)
    .maybeSingle();
  if (lookupError)
    return {
      ok: false,
      error: "No se pudo verificar el alumno. Intenta nuevamente.",
    };
  if (!alumno)
    return {
      ok: false,
      error: "El alumno no está disponible en este negocio.",
    };

  // One UUID per open form: the existing cobros PK also guards concurrent retries.
  const { error } = await supabase.from("cobros").insert({
    id: pago_id,
    negocio_id: negocio.id,
    cliente_id,
    monto,
    fecha,
    medio_pago,
    concepto: concepto || null,
  });
  if (error?.code === "23505") {
    revalidatePath(`/${negocio.slug}`);
    return {
      ok: false,
      error:
        "No se creó otro pago. Consulta el historial antes de registrar uno nuevo.",
    };
  }
  if (error)
    return {
      ok: false,
      error: "No se pudo registrar el pago. Intenta nuevamente.",
    };
  revalidatePath(`/${negocio.slug}`);
  return { ok: true };
}

/**
 * Registra un cobro (R10) y extiende el vencimiento del cliente (R11,
 * lib/domain/cuotas). Si el update del cliente falla se compensa borrando el
 * cobro: cuota e historial no pueden quedar desincronizados.
 */
export async function registrarCobro(
  _prev: CobroActionResult,
  formData: FormData,
): Promise<CobroActionResult> {
  const parsed = registrarCobroSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const { data: cliente, error: errorCliente } = await supabase
    .from("clientes")
    .select("vence, frecuencia_unidad, frecuencia_intervalo")
    .eq("id", input.cliente_id)
    .eq("negocio_id", negocio.id)
    .maybeSingle<{
      vence: string | null;
      frecuencia_unidad: string | null;
      frecuencia_intervalo: number | null;
    }>();
  if (errorCliente || !cliente) {
    console.error(
      "[registrarCobro] select:",
      errorCliente?.message ?? "cliente no encontrado",
    );
    return { ok: false, error: "No se pudo registrar el cobro." };
  }

  // Congelamiento (Fase 4): una cuota congelada no se cobra hasta descongelar.
  // Best-effort: si la columna todavía no existe (SQL pendiente) no se bloquea
  // el cobro, así la app sigue funcionando con su comportamiento previo.
  try {
    const { data: alumno, error: errorCongelado } = await supabase
      .from("gym_alumnos")
      .select("congelado_desde")
      .eq("cliente_id", input.cliente_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle<{ congelado_desde: string | null }>();
    if (errorCongelado) {
      console.error("[registrarCobro] congelamiento:", errorCongelado.message);
    } else if (alumno?.congelado_desde) {
      return { ok: false, error: "Descongelá primero." };
    }
  } catch (error) {
    console.error(
      "[registrarCobro] congelamiento:",
      error instanceof Error ? error.message : "error",
    );
  }

  const { data: cobro, error: errorCobro } = await supabase
    .from("cobros")
    .insert({
      ...(input.cobro_id ? { id: input.cobro_id } : {}),
      negocio_id: negocio.id,
      cliente_id: input.cliente_id,
      monto: input.monto,
      concepto: input.concepto || null,
      medio_pago: input.medio_pago,
      fecha: input.fecha,
    })
    .select("id")
    .single();
  if (errorCobro?.code === "23505") {
    return { ok: false, error: "Ese cobro ya se registró" };
  }
  if (errorCobro) {
    console.error("[registrarCobro] insert:", errorCobro.message);
    return { ok: false, error: "No se pudo registrar el cobro." };
  }

  const hoy = hoyArgentina();
  const unidad = (cliente.frecuencia_unidad ?? "mes") as FrecuenciaUnidad;
  const intervalo = cliente.frecuencia_intervalo ?? 1;
  const { error: errorUpdate } = await supabase
    .from("clientes")
    .update({
      vence: proximoVencimientoPorFrecuencia(
        cliente.vence,
        hoy,
        unidad,
        intervalo,
      ),
      estado: "activo",
    })
    .eq("id", input.cliente_id)
    .eq("negocio_id", negocio.id);
  if (errorUpdate) {
    console.error("[registrarCobro] update:", errorUpdate.message);
    // Compensación (R11): sin el vencimiento actualizado el cobro no vale.
    const { error: errorCompensacion } = await supabase
      .from("cobros")
      .delete()
      .eq("id", cobro.id)
      .eq("negocio_id", negocio.id);
    if (errorCompensacion) {
      console.error(
        "[registrarCobro] compensación:",
        errorCompensacion.message,
      );
    }
    return { ok: false, error: "No se pudo registrar el cobro." };
  }

  revalidatePath(`/${input.slug}`);
  return { ok: true };
}

/**
 * Registra un cobro imputado a un turno o equipo (o a un cliente suelto) sin
 * tocar el plan/vence: peluquería y taller cobran por servicio. `cliente_id`
 * es opcional desde la migración 0011 (mostrador sin cliente registrado).
 */
export async function registrarCobroContexto(
  _prev: CobroActionResult,
  formData: FormData,
): Promise<CobroActionResult> {
  const parsed = registrarCobroContextoSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) {
    return {
      ok: false,
      error: "Revisá el monto, la fecha y el medio de pago.",
    };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  // Turno: debe existir en el negocio, no estar cancelado/no asistido y no
  // tener ya un cobro. La UI lo evita; el servidor también.
  if (input.turno_id) {
    const { data: turno, error: errorTurno } = await supabase
      .from("turnos")
      .select("estado")
      .eq("id", input.turno_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle<{ estado: string | null }>();
    if (errorTurno || !turno) {
      return { ok: false, error: "No se encontró el turno." };
    }
    if (turno.estado === "cancelado") {
      return { ok: false, error: "No se puede cobrar un turno cancelado." };
    }
    if (turno.estado === "no_asistio") {
      return { ok: false, error: "No se puede cobrar un turno no asistido." };
    }
    const { data: cobrosTurno, error: errorCobrosTurno } = await supabase
      .from("cobros")
      .select("id")
      .eq("turno_id", input.turno_id)
      .eq("negocio_id", negocio.id)
      .limit(1);
    if (errorCobrosTurno) {
      return { ok: false, error: "No se pudo verificar el turno." };
    }
    if ((cobrosTurno ?? []).length > 0) {
      return { ok: false, error: "Este turno ya está cobrado." };
    }
  }

  // Equipo: debe pertenecer al negocio y el monto no puede superar el saldo.
  if (input.equipo_id) {
    const { data: equipo, error: errorEquipo } = await supabase
      .from("equipos")
      .select("id, presupuesto, estado")
      .eq("id", input.equipo_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle<{
        id: string;
        presupuesto: number | null;
        estado: string | null;
      }>();
    if (errorEquipo || !equipo) {
      return { ok: false, error: "No se encontró el equipo." };
    }
    const { data: cobrosEquipo, error: errorCobrosEquipo } = await supabase
      .from("cobros")
      .select("monto")
      .eq("equipo_id", input.equipo_id)
      .eq("negocio_id", negocio.id);
    if (errorCobrosEquipo) {
      return { ok: false, error: "No se pudo verificar el saldo." };
    }
    const { saldo } = calcularSaldoReparacion({
      presupuesto: equipo.presupuesto,
      cobros: (cobrosEquipo ?? []) as { monto: number }[],
    });
    // Revisión: equipo sin presupuesto en estado inicial → monto libre (se
    // imputa al equipo y se descuenta si después se carga un presupuesto).
    if (!puedeCobrarRevision(equipo.presupuesto, equipo.estado)) {
      if (input.monto > saldo) {
        return { ok: false, error: "El monto supera el saldo pendiente." };
      }
    }
  }

  // Cliente: debe pertenecer al negocio.
  if (input.cliente_id) {
    const { data: cliente, error: errorCliente } = await supabase
      .from("clientes")
      .select("id")
      .eq("id", input.cliente_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle<{ id: string }>();
    if (errorCliente || !cliente) {
      return { ok: false, error: "No se encontró el cliente." };
    }
  }

  const { error } = await supabase.from("cobros").insert({
    ...(input.cobro_id ? { id: input.cobro_id } : {}),
    negocio_id: negocio.id,
    cliente_id: input.cliente_id ?? null,
    turno_id: input.turno_id ?? null,
    equipo_id: input.equipo_id ?? null,
    monto: input.monto,
    concepto: input.concepto || null,
    medio_pago: input.medio_pago,
    fecha: input.fecha,
  });
  if (error?.code === "23505") {
    // Carrera entre dos cobros del mismo turno: el índice único parcial
    // `uq_cobros_turno` es la red de seguridad. Se distingue del choque del
    // PK de cobros (id de idempotencia).
    const detalle = `${error.message ?? ""} ${error.details ?? ""}`;
    if (detalle.includes("uq_cobros_turno")) {
      return { ok: false, error: "Este turno ya está cobrado." };
    }
    return { ok: false, error: "Ese cobro ya se registró" };
  }
  if (error) {
    console.error("[registrarCobroContexto] insert:", error.message);
    return { ok: false, error: "No se pudo registrar el cobro." };
  }

  revalidatePath(`/${input.slug}`);
  revalidatePath(`/${input.slug}/gestion`);
  revalidatePath(`/${input.slug}/reparaciones`);
  return { ok: true };
}
