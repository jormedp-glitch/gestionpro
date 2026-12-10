// features/reparaciones/actions/reparaciones.ts
//
// Server Actions del feature reparaciones (spec R9/R10, A2/A3/A5).
// - Toda escritura privada pasa por acá: zod v4 → requireMembership →
//   supabase server → revalidatePath.
// - Las transiciones se validan contra el mapa del dominio (R2): la UI solo
//   ofrece siguientesEstados(actual) y el servidor rechaza lo no permitido.
// - El número de orden sale del RPC `generar_numero_orden` (migración 0001,
//   sin tocar; formato "0001" se conserva — R10).
// - Los links de WhatsApp se construyen con lib/domain/mensajes + wa.ts
//   (R3/R4); el cliente solo abre la URL devuelta. `crearReparacion` no
//   devuelve waUrl porque el mensaje de ingreso necesita el origin del
//   navegador (link de seguimiento) — lo arma el cliente con mensajeIngreso.

"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import {
  CATEGORIAS_EQUIPO,
  requireNegocio,
  getEquipoPorId,
} from "@/features/reparaciones/data/reparaciones";
import {
  TRANSICIONES,
  puedeTransicionar,
} from "@/lib/domain/estados-reparacion";
import type { EstadoReparacion } from "@/lib/domain/estados-reparacion";
import {
  mensajeListo,
  mensajePresupuesto,
  mensajeSinReparacion,
} from "@/lib/domain/mensajes";
import { MEDIOS_PAGO_CARGA } from "@/lib/domain/medios-pago";
import {
  calcularSaldoReparacion,
  conceptoReparacion,
  conceptoRevision,
  puedeCobrarRevision,
  puedeEntregarConSaldo,
} from "@/lib/domain/reparaciones-cobro";
import { hoyArgentina } from "@/lib/domain/formato";
import { buildWhatsAppLink } from "@/lib/domain/wa";

export type ActionResult = { ok: boolean; error?: string };

export type CrearReparacionResult = ActionResult & {
  id?: string;
  acceso_token?: string;
  numero_orden?: string;
};

export type CambiarEstadoResult = ActionResult & {
  waUrl?: string;
  /** Aviso no bloqueante (p. ej. se guardó pero no se pudo transicionar). */
  aviso?: string;
};

/** Valida que el string sea un estado del dominio (clave de TRANSICIONES). */
const estadoSchema = z
  .string()
  .refine((v): v is EstadoReparacion => v in TRANSICIONES, "Estado inválido");

const crearReparacionSchema = z.object({
  slug: z.string().min(1),
  categoria: z.enum(CATEGORIAS_EQUIPO),
  problema_reportado: z.string().trim().min(1, "Describí el problema"),
  cliente_id: z.string().trim().optional(),
  cliente_nombre: z.string().trim().optional(),
  cliente_telefono: z.string().trim().optional(),
  marca: z.string().trim().optional(),
  modelo: z.string().trim().optional(),
  numero_serie: z.string().trim().optional(),
  accesorios: z.string().trim().optional(),
  tecnico_asignado: z.string().trim().optional(),
  // Técnico del equipo (Ronda 5): "" = sin asignar. La action resuelve el
  // nombre y mantiene `tecnico_asignado` en sync para los displays viejos.
  tecnico_id: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.uuid().optional(),
  ),
  fecha_estimada_entrega: z.string().trim().optional(),
  observaciones_internas: z.string().trim().optional(),
  // Servicio del catálogo (0011) + presupuesto inicial prefillado con su
  // precio. Ambos opcionales: una reparación puede no tener servicio.
  servicio_id: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.uuid().optional(),
  ),
  presupuesto: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.coerce.number().nonnegative().optional(),
  ),
});

const cambiarEstadoSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  nuevo_estado: estadoSchema,
  comentario: z.string().trim().optional(),
});

const guardarPresupuestoSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  monto: z.coerce.number().positive("Ingresá un monto válido"),
  servicio_id: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.uuid().optional(),
  ),
  // "guardar" = solo guarda monto/servicio (sin transicionar ni WhatsApp);
  // "enviar" = flujo histórico (pasa a presupuesto_enviado si es válido).
  modo: z.enum(["guardar", "enviar"]).optional(),
});

const agregarRepuestoSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  descripcion: z.string().trim().min(1, "Ingresá una descripción"),
  costo: z.coerce.number().nonnegative(),
  precio_cobrado: z.coerce.number().nonnegative(),
  cantidad: z.coerce.number().int().positive(),
});

const eliminarRepuestoSchema = z.object({
  slug: z.string().min(1),
  repuesto_id: z.string().min(1),
});

const entregarEquipoSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  comentario: z.string().trim().optional(),
  // "1" = el dueño confirmó explícitamente "Entregar con deuda".
  con_deuda: z.string().optional(),
});

const cobroReparacionSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  monto: z.coerce.number().positive("Ingresá un monto válido"),
  medio_pago: z.enum(MEDIOS_PAGO_CARGA, "Medio de pago inválido"),
  // "1" = cobro de la revisión (equipo sin presupuesto en estado inicial):
  // monto libre y concepto "Revisión N° {orden}".
  es_revision: z.string().optional(),
});

const cobrarYEntregarSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  medio_pago: z.enum(MEDIOS_PAGO_CARGA, "Medio de pago inválido"),
  comentario: z.string().trim().optional(),
});

const asignarTecnicoSchema = z.object({
  slug: z.string().min(1),
  equipo_id: z.string().min(1),
  tecnico_id: z.preprocess(
    (valor) => (valor === "" || valor === null ? undefined : valor),
    z.uuid().optional(),
  ),
});

/** Revalida las rutas del feature tras una mutación (R9). */
function revalidarReparaciones(slug: string, equipoId?: string) {
  revalidatePath(`/${slug}/reparaciones`);
  if (equipoId) revalidatePath(`/${slug}/reparaciones/${equipoId}`);
  revalidatePath(`/${slug}`);
}

/** Nombre visible del equipo para los mensajes (misma composición que antes). */
function nombreEquipo(equipo: {
  categoria: string;
  marca: string | null;
}): string {
  return equipo.categoria + (equipo.marca ? " " + equipo.marca : "");
}

/**
 * Alta de reparación: cliente nuevo opcional → RPC generar_numero_orden →
 * insert equipo + historial → revalidatePath (R9/R10).
 */
export async function crearReparacion(
  _prev: CrearReparacionResult,
  formData: FormData,
): Promise<CrearReparacionResult> {
  const parsed = crearReparacionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Completá los campos obligatorios." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  // Técnico del equipo (Ronda 5): si viene id, se valida contra el negocio y
  // se espeja el nombre en `tecnico_asignado` (legacy) para los displays viejos.
  let tecnicoId: string | null = null;
  let tecnicoNombre = input.tecnico_asignado || null;
  if (input.tecnico_id) {
    const { data: tecnico, error: errorTecnico } = await supabase
      .from("profesionales")
      .select("nombre")
      .eq("id", input.tecnico_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle();
    if (errorTecnico || !tecnico) {
      console.error(
        "[crearReparacion] tecnico:",
        errorTecnico?.message ?? "técnico no encontrado",
      );
      return { ok: false, error: "El técnico elegido no está disponible." };
    }
    tecnicoId = input.tecnico_id;
    tecnicoNombre = (tecnico as { nombre: string }).nombre;
  }

  // 1. Cliente nuevo: se crea si viene nombre sin id (mismo comportamiento).
  let clienteId = input.cliente_id || null;
  if (!clienteId && input.cliente_nombre) {
    const { data: nuevoCliente, error: errorCliente } = await supabase
      .from("clientes")
      .insert({
        negocio_id: negocio.id,
        nombre: input.cliente_nombre,
        telefono: input.cliente_telefono ?? "",
        estado: "activo",
      })
      .select("id")
      .single();
    if (errorCliente) {
      console.error("[crearReparacion] cliente:", errorCliente.message);
      return { ok: false, error: "No se pudo guardar el cliente." };
    }
    clienteId = nuevoCliente.id;
  }

  // 2. Número de orden vía RPC (R10, formato "0001" se conserva).
  const { data: ordenData, error: errorOrden } = await supabase.rpc(
    "generar_numero_orden",
    { p_negocio_id: negocio.id },
  );
  if (errorOrden) {
    console.error("[crearReparacion] rpc:", errorOrden.message);
    return { ok: false, error: "No se pudo generar el número de orden." };
  }
  const numeroOrden = ordenData as string;

  // 3. Insert del equipo.
  const { data: equipo, error: errorEquipo } = await supabase
    .from("equipos")
    .insert({
      negocio_id: negocio.id,
      cliente_id: clienteId,
      servicio_id: input.servicio_id ?? null,
      numero_orden: numeroOrden,
      categoria: input.categoria,
      marca: input.marca || null,
      modelo: input.modelo || null,
      numero_serie: input.numero_serie || null,
      problema_reportado: input.problema_reportado,
      presupuesto: input.presupuesto ?? null,
      accesorios: input.accesorios || null,
      tecnico_id: tecnicoId,
      tecnico_asignado: tecnicoNombre,
      fecha_estimada_entrega: input.fecha_estimada_entrega || null,
      observaciones_internas: input.observaciones_internas || null,
      estado: "recibido",
    })
    .select("id, acceso_token")
    .single();
  if (errorEquipo) {
    console.error("[crearReparacion] equipo:", errorEquipo.message);
    return { ok: false, error: "No se pudo guardar la reparación." };
  }

  // 4. Primer historial (no bloqueante: el equipo ya quedó creado).
  const { error: errorHistorial } = await supabase
    .from("reparaciones_historial")
    .insert({
      equipo_id: equipo.id,
      negocio_id: negocio.id,
      estado_anterior: null,
      estado_nuevo: "recibido",
      comentario: "Equipo ingresado al taller",
      usuario: "sistema",
    });
  if (errorHistorial) {
    console.error("[crearReparacion] historial:", errorHistorial.message);
  }

  revalidarReparaciones(input.slug);
  return {
    ok: true,
    id: equipo.id,
    acceso_token: equipo.acceso_token,
    numero_orden: numeroOrden,
  };
}

/**
 * Cambio de estado: rechaza transiciones no permitidas por el mapa (R2) y
 * arma el WhatsApp de listo/sin_reparacion para que el cliente lo abra.
 */
export async function cambiarEstado(
  _prev: CambiarEstadoResult,
  formData: FormData,
): Promise<CambiarEstadoResult> {
  const parsed = cambiarEstadoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, equipo_id: equipoId, nuevo_estado, comentario } = parsed.data;
  // La entrega NUNCA se hace por el cambio de estado genérico: debe pasar por
  // el flujo que controla el saldo (entregarEquipo / cobrarYEntregar). Esto
  // cierra el bypass del desplegable también del lado servidor.
  if (nuevo_estado === "entregado") {
    return {
      ok: false,
      error:
        "La entrega se confirma desde el flujo de entrega (cobro o deuda).",
    };
  }
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const equipo = await getEquipoPorId(negocio.id, equipoId);
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  // R2: solo transiciones permitidas por el mapa de transiciones.
  if (!puedeTransicionar(equipo.estado, nuevo_estado)) {
    return { ok: false, error: "La transición no está permitida." };
  }

  const { error: errorUpdate } = await supabase
    .from("equipos")
    .update({ estado: nuevo_estado })
    .eq("id", equipoId)
    .eq("negocio_id", negocio.id);
  if (errorUpdate) {
    console.error("[cambiarEstado] update:", errorUpdate.message);
    return { ok: false, error: "No se pudo actualizar el estado." };
  }

  const { error: errorHistorial } = await supabase
    .from("reparaciones_historial")
    .insert({
      equipo_id: equipoId,
      negocio_id: negocio.id,
      estado_anterior: equipo.estado,
      estado_nuevo: nuevo_estado,
      comentario: comentario || null,
      usuario: "técnico",
    });
  if (errorHistorial) {
    console.error("[cambiarEstado] historial:", errorHistorial.message);
  }

  revalidarReparaciones(slug, equipoId);

  // WhatsApp automático para estados clave (R3 + wa.ts).
  let waUrl: string | undefined;
  const cliente = equipo.clientes;
  if (cliente?.telefono) {
    const nombre = cliente.nombre || "cliente";
    const equipoNombre = nombreEquipo(equipo);
    if (nuevo_estado === "listo_para_retirar") {
      const precio = Number(equipo.precio_final || equipo.presupuesto || 0);
      waUrl = buildWhatsAppLink(
        cliente.telefono,
        mensajeListo(nombre, equipoNombre, precio),
      );
    } else if (nuevo_estado === "sin_reparacion") {
      waUrl = buildWhatsAppLink(
        cliente.telefono,
        mensajeSinReparacion(nombre, equipoNombre),
      );
    }
  }

  return { ok: true, waUrl };
}

/**
 * Carga de presupuesto con dos modos:
 * - "guardar": solo guarda monto y servicio, sin cambiar el estado ni abrir
 *   WhatsApp (p. ej. desde "recibido").
 * - "enviar": flujo histórico; si el mapa permite la transición pasa a
 *   presupuesto_enviado y arma el WhatsApp. Si no la permite, guarda igual y
 *   devuelve un aviso (nunca bloquea el guardado).
 * Siempre registra el cambio en el historial ("Presupuesto cargado: $X").
 */
export async function guardarPresupuesto(
  _prev: CambiarEstadoResult,
  formData: FormData,
): Promise<CambiarEstadoResult> {
  const parsed = guardarPresupuestoSchema.safeParse(
    Object.fromEntries(formData),
  );
  if (!parsed.success) {
    return { ok: false, error: "Ingresá un monto válido." };
  }
  const {
    slug,
    equipo_id: equipoId,
    monto,
    servicio_id: servicioId,
    modo,
  } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const equipo = await getEquipoPorId(negocio.id, equipoId);
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  // Un equipo entregado o sin reparación es terminal: su presupuesto ya no se
  // modifica. Se valida acá, antes de escribir nada (ni update ni historial).
  if (equipo.estado === "entregado" || equipo.estado === "sin_reparacion") {
    return {
      ok: false,
      error:
        "No se puede modificar el presupuesto de un equipo entregado o sin reparación.",
    };
  }

  // Se puede guardar el presupuesto sin transicionar desde cualquier estado
  // (p. ej. "recibido"). La transición a presupuesto_enviado solo ocurre en el
  // modo "enviar" y si el mapa la permite desde el estado actual.
  const transiciona = puedeTransicionar(equipo.estado, "presupuesto_enviado");
  const debeTransicionar = modo !== "guardar" && transiciona;
  const estadoNuevo = debeTransicionar ? "presupuesto_enviado" : equipo.estado;

  const cambios: {
    presupuesto: number;
    estado?: "presupuesto_enviado";
    servicio_id?: string;
  } = { presupuesto: monto };
  // El servicio se puede asignar/cambiar al cargar el presupuesto. Si no se
  // eligió ninguno, se conserva el actual.
  if (servicioId) cambios.servicio_id = servicioId;
  if (debeTransicionar) cambios.estado = "presupuesto_enviado";

  const { error } = await supabase
    .from("equipos")
    .update(cambios)
    .eq("id", equipoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[guardarPresupuesto] update:", error.message);
    return { ok: false, error: "No se pudo guardar el presupuesto." };
  }

  const { error: errorHistorial } = await supabase
    .from("reparaciones_historial")
    .insert({
      equipo_id: equipoId,
      negocio_id: negocio.id,
      estado_anterior: equipo.estado,
      estado_nuevo: estadoNuevo,
      comentario: `Presupuesto cargado: $${monto}`,
      usuario: "técnico",
    });
  if (errorHistorial) {
    console.error("[guardarPresupuesto] historial:", errorHistorial.message);
  }

  revalidarReparaciones(slug, equipoId);

  // WhatsApp solo en el envío real (transición a presupuesto_enviado).
  let waUrl: string | undefined;
  const cliente = equipo.clientes;
  if (debeTransicionar && cliente?.telefono) {
    waUrl = buildWhatsAppLink(
      cliente.telefono,
      mensajePresupuesto(
        cliente.nombre || "cliente",
        nombreEquipo(equipo),
        monto,
      ),
    );
  }

  // Se pidió enviar pero el estado actual no permite la transición: se guardó
  // igual y se avisa (sin bloquear).
  const aviso =
    modo !== "guardar" && !transiciona
      ? "Presupuesto guardado. No se pudo enviar: el estado actual no permite pasar a «Presupuesto enviado»."
      : undefined;

  return { ok: true, waUrl, aviso };
}

/** Agrega un repuesto a la reparación. */
export async function agregarRepuesto(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = agregarRepuestoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const {
    slug,
    equipo_id: equipoId,
    descripcion,
    costo,
    precio_cobrado,
    cantidad,
  } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const equipo = await getEquipoPorId(negocio.id, equipoId);
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  const { error } = await supabase.from("reparaciones_repuestos").insert({
    equipo_id: equipoId,
    negocio_id: negocio.id,
    descripcion,
    costo,
    precio_cobrado,
    cantidad,
  });
  if (error) {
    console.error("[agregarRepuesto] insert:", error.message);
    return { ok: false, error: "No se pudo guardar el repuesto." };
  }

  revalidarReparaciones(slug, equipoId);
  return { ok: true };
}

/**
 * Elimina un repuesto de la reparación (scopeado al negocio). Firma de una
 * sola entrada y retorno void para uso directo como action de un <form>;
 * los errores se registran en el servidor (mismo comportamiento silencioso
 * que el page anterior).
 */
export async function eliminarRepuesto(formData: FormData): Promise<void> {
  const parsed = eliminarRepuestoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    console.error("[eliminarRepuesto] datos inválidos");
    return;
  }
  const { slug, repuesto_id: repuestoId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { data: repuesto } = await supabase
    .from("reparaciones_repuestos")
    .select("equipo_id")
    .eq("id", repuestoId)
    .maybeSingle<{ equipo_id: string }>();
  if (!repuesto) return;

  const equipo = await getEquipoPorId(negocio.id, repuesto.equipo_id);
  if (!equipo) return;

  const { error } = await supabase
    .from("reparaciones_repuestos")
    .delete()
    .eq("id", repuestoId);
  if (error) {
    console.error("[eliminarRepuesto] delete:", error.message);
    return;
  }

  revalidarReparaciones(slug, equipo.id);
}

/**
 * Registra un cobro imputado a la reparación (equipo_id) SIN cambiar el estado:
 * sirve tanto para una seña como para el saldo final. El monto no puede superar
 * el saldo (presupuesto − Σ cobros del equipo) y el concepto es uniforme.
 */
export async function registrarCobroReparacion(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = cobroReparacionSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Revisá el monto y el medio de pago." };
  }
  const input = parsed.data;
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const equipo = await getEquipoPorId(negocio.id, input.equipo_id);
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  const { data: cobros, error: errorCobros } = await supabase
    .from("cobros")
    .select("monto")
    .eq("negocio_id", negocio.id)
    .eq("equipo_id", input.equipo_id);
  if (errorCobros) {
    console.error("[registrarCobroReparacion] cobros:", errorCobros.message);
    return { ok: false, error: "No se pudo verificar el saldo." };
  }
  const esRevision = input.es_revision === "1";
  // La revisión (equipo sin presupuesto en estado inicial) es monto libre y
  // cuenta como seña: se imputa al equipo y luego se descuenta del saldo.
  if (esRevision) {
    if (!puedeCobrarRevision(equipo.presupuesto, equipo.estado)) {
      return {
        ok: false,
        error:
          "La revisión solo se cobra en un equipo sin presupuesto en estado recibido, en diagnóstico o sin reparación.",
      };
    }
  } else {
    const { saldo } = calcularSaldoReparacion({
      presupuesto: equipo.presupuesto,
      cobros: (cobros ?? []) as { monto: number }[],
    });
    if (saldo <= 0) {
      return { ok: false, error: "No hay saldo pendiente." };
    }
    if (input.monto > saldo) {
      return {
        ok: false,
        error: `El monto supera el saldo pendiente de $${saldo}.`,
      };
    }
  }

  const concepto = esRevision
    ? conceptoRevision(equipo.numero_orden)
    : conceptoReparacion(equipo.numero_orden);

  const { error } = await supabase.from("cobros").insert({
    negocio_id: negocio.id,
    cliente_id: equipo.cliente_id ?? null,
    equipo_id: equipo.id,
    monto: input.monto,
    concepto,
    medio_pago: input.medio_pago,
    fecha: hoyArgentina(),
  });
  if (error) {
    console.error("[registrarCobroReparacion] insert:", error.message);
    return { ok: false, error: "No se pudo registrar el cobro." };
  }

  revalidarReparaciones(input.slug, input.equipo_id);
  return { ok: true };
}

/**
 * "Cobrar y entregar": registra UN cobro por el saldo restante y recién
 * entonces marca el equipo entregado. Si la entrega falla se compensa borrando
 * el cobro, así nunca queda un ingreso duplicado ni un cobro sin entrega.
 */
export async function cobrarYEntregar(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = cobrarYEntregarSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Revisá el medio de pago." };
  }
  const { slug, equipo_id: equipoId, medio_pago, comentario } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const equipo = await getEquipoPorId(negocio.id, equipoId);
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  if (!puedeTransicionar(equipo.estado, "entregado")) {
    return { ok: false, error: "El equipo no está listo para entregar." };
  }

  const { data: cobros, error: errorCobros } = await supabase
    .from("cobros")
    .select("monto")
    .eq("negocio_id", negocio.id)
    .eq("equipo_id", equipoId);
  if (errorCobros) {
    console.error("[cobrarYEntregar] cobros:", errorCobros.message);
    return { ok: false, error: "No se pudo verificar el saldo." };
  }
  const { saldo } = calcularSaldoReparacion({
    presupuesto: equipo.presupuesto,
    cobros: (cobros ?? []) as { monto: number }[],
  });

  // Un único cobro por el saldo restante (si lo hay).
  let cobroId: string | null = null;
  if (saldo > 0) {
    const { data: cobro, error: errorCobro } = await supabase
      .from("cobros")
      .insert({
        negocio_id: negocio.id,
        cliente_id: equipo.cliente_id ?? null,
        equipo_id: equipo.id,
        monto: saldo,
        concepto: conceptoReparacion(equipo.numero_orden),
        medio_pago,
        fecha: hoyArgentina(),
      })
      .select("id")
      .single();
    if (errorCobro) {
      console.error("[cobrarYEntregar] insert:", errorCobro.message);
      return { ok: false, error: "No se pudo registrar el cobro." };
    }
    cobroId = (cobro as { id: string } | null)?.id ?? null;
  }

  const { error } = await supabase
    .from("equipos")
    .update({ estado: "entregado", fecha_entrega: new Date().toISOString() })
    .eq("id", equipoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[cobrarYEntregar] update:", error.message);
    // Compensación: sin entrega no debe quedar el cobro.
    if (cobroId) {
      const { error: errorCompensacion } = await supabase
        .from("cobros")
        .delete()
        .eq("id", cobroId)
        .eq("negocio_id", negocio.id);
      if (errorCompensacion) {
        console.error(
          "[cobrarYEntregar] compensación:",
          errorCompensacion.message,
        );
      }
    }
    return { ok: false, error: "No se pudo marcar como entregado." };
  }

  const { error: errorHistorial } = await supabase
    .from("reparaciones_historial")
    .insert({
      equipo_id: equipoId,
      negocio_id: negocio.id,
      estado_anterior: equipo.estado,
      estado_nuevo: "entregado",
      comentario:
        comentario ||
        (saldo > 0
          ? `Equipo entregado. Cobrado: $${saldo}`
          : "Equipo entregado"),
      usuario: "técnico",
    });
  if (errorHistorial) {
    console.error("[cobrarYEntregar] historial:", errorHistorial.message);
  }

  revalidarReparaciones(slug, equipoId);
  return { ok: true };
}

/**
 * Marca el equipo como entregado. Regla única (server-side): si queda saldo
 * pendiente (presupuesto − Σ cobros con el equipo) solo se permite entregar con
 * `con_deuda=1`, que la UI pide como confirmación explícita. No registra
 * cobros: cobrar y entregar son operaciones separadas (cobrarYEntregar las
 * combina sin duplicar ingresos).
 */
export async function entregarEquipo(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = entregarEquipoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const { slug, equipo_id: equipoId, comentario } = parsed.data;
  const conDeuda = parsed.data.con_deuda === "1";
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const equipo = await getEquipoPorId(negocio.id, equipoId);
  if (!equipo) return { ok: false, error: "Reparación no encontrada." };

  if (!puedeTransicionar(equipo.estado, "entregado")) {
    return { ok: false, error: "El equipo no está listo para entregar." };
  }

  const { data: cobros, error: errorCobros } = await supabase
    .from("cobros")
    .select("monto")
    .eq("negocio_id", negocio.id)
    .eq("equipo_id", equipoId);
  if (errorCobros) {
    console.error("[entregarEquipo] cobros:", errorCobros.message);
    return { ok: false, error: "No se pudo verificar el saldo." };
  }
  const { saldo } = calcularSaldoReparacion({
    presupuesto: equipo.presupuesto,
    cobros: (cobros ?? []) as { monto: number }[],
  });
  if (!puedeEntregarConSaldo(saldo, conDeuda)) {
    return {
      ok: false,
      error: `Hay un saldo pendiente de $${saldo}. Cobralo o confirmá "Entregar con deuda".`,
    };
  }

  const { error } = await supabase
    .from("equipos")
    .update({ estado: "entregado", fecha_entrega: new Date().toISOString() })
    .eq("id", equipoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[entregarEquipo] update:", error.message);
    return { ok: false, error: "No se pudo marcar como entregado." };
  }

  const { error: errorHistorial } = await supabase
    .from("reparaciones_historial")
    .insert({
      equipo_id: equipoId,
      negocio_id: negocio.id,
      estado_anterior: equipo.estado,
      estado_nuevo: "entregado",
      comentario:
        comentario ||
        (saldo > 0
          ? `Equipo entregado con deuda de $${saldo}`
          : "Equipo entregado"),
      usuario: "técnico",
    });
  if (errorHistorial) {
    console.error("[entregarEquipo] historial:", errorHistorial.message);
  }

  revalidarReparaciones(slug, equipoId);
  return { ok: true };
}

/**
 * Asigna (o quita) el técnico de una reparación (Ronda 5). Scopeado al negocio;
 * mantiene `tecnico_asignado` en sync con el nombre para el legacy. `tecnico_id`
 * vacío deja la reparación sin técnico.
 */
export async function asignarTecnico(
  _prev: ActionResult,
  formData: FormData,
): Promise<ActionResult> {
  const parsed = asignarTecnicoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { ok: false, error: "Datos inválidos." };
  const { slug, equipo_id: equipoId, tecnico_id: tecnicoId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  let nombre: string | null = null;
  if (tecnicoId) {
    const { data: tecnico, error: errorTecnico } = await supabase
      .from("profesionales")
      .select("nombre")
      .eq("id", tecnicoId)
      .eq("negocio_id", negocio.id)
      .maybeSingle();
    if (errorTecnico || !tecnico) {
      console.error(
        "[asignarTecnico] tecnico:",
        errorTecnico?.message ?? "técnico no encontrado",
      );
      return { ok: false, error: "El técnico elegido no está disponible." };
    }
    nombre = (tecnico as { nombre: string }).nombre;
  }

  const { error } = await supabase
    .from("equipos")
    .update({ tecnico_id: tecnicoId ?? null, tecnico_asignado: nombre })
    .eq("id", equipoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[asignarTecnico] update:", error.message);
    return { ok: false, error: "No se pudo asignar el técnico." };
  }

  revalidatePath(`/${slug}/reparaciones`);
  revalidatePath(`/${slug}/reparaciones/${equipoId}`);
  return { ok: true };
}
