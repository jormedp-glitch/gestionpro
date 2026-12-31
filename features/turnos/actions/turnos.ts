// features/turnos/actions/turnos.ts
//
// Server Actions del feature turnos (spec R9). Toda escritura privada pasa
// por acá: zod v4 → requireNegocio → supabase server → revalidatePath.
// El WhatsApp de confirmación se arma con lib/domain/mensajes + wa.ts
// (R3/R4) y el cliente solo abre la URL devuelta.
//
// #190: la agenda se gestiona (ABM). Además del alta y completar, acá viven
// editar, cancelar, marcar "no vino" y eliminar. Toda escritura va scopeada
// al negocio (id + negocio_id): un turno ajeno nunca es alcanzable.

"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { createClient } from "@/lib/supabase/server";
import { requireNegocio } from "@/lib/server/negocio";
import { getSessionUser, isOwner } from "@/lib/auth/dal";
import { mensajeTurnoConfirmado } from "@/lib/domain/mensajes";
import {
  dentroDeHorario,
  leerHorariosDeConfig,
  type Horarios,
} from "@/lib/domain/horarios";
import {
  MENSAJE_FUERA_DE_HORARIO,
  mensajePuestoNoLibre,
  mensajeProfesionalOcupado,
} from "@/lib/domain/motivos-turno";
import {
  formatFecha,
  formatHora,
  horaArgentina,
  hoyArgentina,
} from "@/lib/domain/formato";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { linkDeApp, origenApp } from "@/lib/domain/origen";
import {
  fechasHastaPorDias,
  fechasRecurrentes,
  fechasSemanalesPorDias,
  MAX_REPETICIONES,
} from "@/lib/domain/agenda";
import { ultimoDiaMes } from "@/lib/domain/caja";
import {
  TIPOS_TURNO,
  asignarProfesional,
  esCancelableEnSerie,
  esTurnoPasado,
  fechaConChoque,
  minutosDeHora,
  profesionalLibre,
} from "@/lib/domain/turnos";
import {
  esTipoPuesto,
  primerPuestoLibreDeTipo,
  type TipoPuesto,
} from "@/lib/domain/puestos";
export type TurnoActionResult = {
  ok: boolean;
  error?: string;
  waUrl?: string;
  /** Cantidad de turnos materializados por el alta (recurrencia semanal). */
  creados?: number;
};

/** UUID opcional: el input vacío se normaliza a undefined. */
const idOpcional = z.preprocess(
  (valor) => (valor === "" || valor === null ? undefined : valor),
  z.uuid().optional(),
);

/** Numérico opcional: "" (input vacío) y ausente → undefined. */
const numeroOpcional = z.preprocess(
  (valor) => (valor === "" || valor === null ? undefined : valor),
  z.coerce.number().nonnegative().optional(),
);

const crearTurnoSchema = z.object({
  slug: z.string().min(1),
  cliente_id: idOpcional,
  // En el taller una tarea/visita puede no tener cliente ni servicio de
  // catálogo; el título va en `servicio`. Se valida abajo según `tipo`.
  cliente_nombre: z.string().trim().optional(),
  telefono: z.string().trim().optional(),
  servicio: z.string().trim().optional(),
  // Catálogo de servicios (peluquería/taller): id + precio cobrado. El nombre
  // del servicio se guarda en `servicio` (snapshot textual para la agenda).
  servicio_id: idOpcional,
  precio: numeroOpcional,
  fecha: z.string().trim().min(1, "Completá la fecha"),
  hora: z.string().trim().min(1, "Completá la hora"),
  duracion: z.coerce.number().int().positive().optional(),
  notas: z.string().trim().optional(),
  // Lugar de la clase/prestación (rubro profesor): la columna ya existe en la
  // DB y es nullable, así que sin lugar se guarda null (no "").
  lugar: z.string().trim().optional(),
  // Profesional asignado (Ronda 5): "" = "Cualquiera" (lo resuelve la action).
  profesional_id: idOpcional,
  // Recurrencia semanal: cuántas semanas se repite el turno (1 = turno solo).
  // El preprocess es obligatorio: el form manda "" cuando el campo está vacío
  // y z.coerce.number() convertiría "" en 0, rompiendo el alta de un turno
  // único.
  repetir: z.preprocess(
    (v) => (v === "" || v === undefined || v === null ? undefined : v),
    z.coerce.number().int().min(1).max(MAX_REPETICIONES).optional(),
  ),
  // Checkbox HTML: llega "on" cuando está marcado y ausente cuando no.
  avisar: z.string().optional(),
  // Alta de cliente desde el mismo formulario: "1" = crear el cliente con
  // nombre/teléfono y usar su id en el turno. Sin flag se conserva el
  // comportamiento histórico (turno con cliente_id null y texto libre).
  crear_cliente: z.string().optional(),
  // Tipo de turno/tarea del taller (columna agregada en Supabase).
  tipo: z.enum(TIPOS_TURNO).optional(),
  // Días de la serie semanal (1=lunes ... 6=sábado), separados por coma.
  // Sin `dias` se conserva la recurrencia histórica por `repetir` semanas.
  dias: z.string().trim().optional(),
  // "1" = generar la serie hasta el último día del mes de `fecha`.
  hasta_fin_mes: z.string().optional(),
  // Forzar un turno fuera del horario de atención (solo el dueño).
  forzar: z.string().optional(),
});

const completarTurnoSchema = z.object({
  slug: z.string().min(1),
  turno_id: z.string().min(1),
});

// Edición (#190): mismos campos y validaciones que el alta + el ancla del
// turno. `duracion` viaja oculta desde el modal para no pisar la original.
// `repetir` se hereda pero se IGNORA: editar un turno nunca crea turnos
// nuevos ("editar serie" queda fuera de alcance).
const actualizarTurnoSchema = crearTurnoSchema.extend({
  turno_id: z.string().min(1),
});

/** Acciones por id (cancelar / no vino / eliminar): solo slug + turno_id. */
const turnoIdSchema = z.object({
  slug: z.string().min(1),
  turno_id: z.string().min(1),
});

/** Cancelación: un turno suelto o toda la serie. */
const cancelarTurnoSchema = turnoIdSchema.extend({
  alcance: z.enum(["uno", "serie"]).optional(),
  serie_id: idOpcional,
});

type SupabaseServer = Awaited<ReturnType<typeof createClient>>;

/** True si el pedido viene con forzar=true/1. */
function pidioForzar(forzar: string | undefined): boolean {
  return forzar === "true" || forzar === "1";
}

/** True solo si la sesión actual es owner del negocio. */
async function esDuenoDelNegocio(negocioId: string): Promise<boolean> {
  const user = await getSessionUser();
  if (!user) return false;
  return isOwner(user.id, negocioId);
}

/** Texto corto de rechazo cuando el horario cae fuera de la atención. */
function errorFueraDeHorario(): string {
  return MENSAJE_FUERA_DE_HORARIO;
}

/**
 * Lee `negocios.config.horarios` del negocio (solo campos de horario). Ante
 * error o configuración ausente devuelve null: sin horarios no se valida.
 */
async function horariosDelNegocio(
  supabase: SupabaseServer,
  negocioId: string,
): Promise<Horarios | null> {
  try {
    const { data, error } = await supabase
      .from("negocios")
      .select("config")
      .eq("id", negocioId)
      .maybeSingle<{ config: unknown }>();
    if (error || !data) return null;
    return leerHorariosDeConfig(data.config);
  } catch {
    return null;
  }
}

/**
 * Tipo de puesto que exige el servicio elegido (peluquería). Sin servicio o
 * sin `puesto_tipo` → null: el turno no consume puesto. Ante error (p. ej. base
 * previa a la migración) devuelve null para no cambiar el comportamiento.
 */
async function tipoPuestoDelServicio(
  supabase: SupabaseServer,
  negocioId: string,
  servicioId: string | undefined,
): Promise<TipoPuesto | null> {
  if (!servicioId) return null;
  const { data, error } = await supabase
    .from("servicios")
    .select("puesto_tipo")
    .eq("id", servicioId)
    .eq("negocio_id", negocioId)
    .maybeSingle<{ puesto_tipo: string | null }>();
  if (error) {
    console.error("[turnos] puesto_tipo:", error.message);
    return null;
  }
  const valor = data?.puesto_tipo ?? "";
  return esTipoPuesto(valor) ? valor : null;
}

/**
 * Puestos activos del negocio (solo id/tipo: el orden define la prioridad).
 * Ante error se trata como [] para que rubros sin puestos sigan igual.
 */
async function puestosActivosDelNegocio(
  supabase: SupabaseServer,
  negocioId: string,
): Promise<Array<{ id: string; tipo: TipoPuesto; activo: boolean }>> {
  const { data, error } = await supabase
    .from("puestos")
    .select("id, tipo")
    .eq("negocio_id", negocioId)
    .eq("activo", true)
    .order("nombre");
  if (error) {
    console.error("[turnos] puestos:", error.message);
    return [];
  }
  return ((data ?? []) as Array<{ id: string; tipo: string }>).map(
    (puesto) => ({
      id: puesto.id,
      tipo: puesto.tipo as TipoPuesto,
      activo: true,
    }),
  );
}

/**
 * Alta de turno (R9): valida con zod, inserta con estado "confirmado" y
 * revalida la ruta del shell. El waUrl del mensaje de confirmación (R3/R4)
 * solo se devuelve si hay teléfono Y el aviso está marcado (#179: en servicio
 * técnico el turno puede ser un compromiso interno sin notificación).
 *
 * Recurrencia semanal (rubro profesor): la serie se MATERIALIZA en N filas
 * reales —no hay entidad "serie"— así cada ocurrencia se ve en la agenda, se
 * puede editar/cancelar por separado y los recordatorios funcionan sin
 * cambios. Todas las filas van en UNA sola llamada a insert (una sentencia,
 * atómica): N inserts sueltos dejarían turnos a medio crear si falla uno.
 */
export async function crearTurno(
  _prev: TurnoActionResult,
  formData: FormData,
): Promise<TurnoActionResult> {
  const parsed = crearTurnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Completá todos los campos" };
  }
  const input = parsed.data;
  const avisar = input.avisar === "on";
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  // Forzar fuera de horario es privilegio exclusivo del dueño: si un editor
  // manda forzar=true se rechaza aunque el horario no esté configurado.
  const forzar = pidioForzar(input.forzar);
  if (forzar && !(await esDuenoDelNegocio(negocio.id))) {
    return {
      ok: false,
      error:
        "Solo el dueño puede cargar un turno fuera del horario de atención.",
    };
  }

  const tipo = input.tipo ?? "turno";
  const esTareaTaller = tipo !== "turno";
  const servicio = input.servicio?.trim() ?? "";
  if (!servicio) {
    return {
      ok: false,
      error: esTareaTaller
        ? "Completá el título de la tarea."
        : "Completá el servicio.",
    };
  }
  if (
    !esTareaTaller &&
    !input.cliente_id &&
    input.crear_cliente !== "1" &&
    !input.cliente_nombre?.trim()
  ) {
    return { ok: false, error: "Elegí un cliente." };
  }
  if (input.crear_cliente === "1" && !input.cliente_nombre?.trim()) {
    return { ok: false, error: "Completá el nombre del cliente." };
  }

  const dias = (input.dias ?? "")
    .split(",")
    .map((dia) => Number(dia.trim()))
    .filter((dia) => Number.isInteger(dia) && dia >= 1 && dia <= 6);

  let fechasSerie: string[];
  if (dias.length > 0) {
    fechasSerie =
      input.hasta_fin_mes === "1"
        ? fechasHastaPorDias(input.fecha, dias, ultimoDiaMes(input.fecha))
        : fechasSemanalesPorDias(input.fecha, dias, input.repetir ?? 4);
    if (fechasSerie.length === 0) {
      return { ok: false, error: "Elegí al menos un día de la semana." };
    }
  } else {
    const veces = input.repetir ?? 1;
    const fechas = fechasRecurrentes(input.fecha, veces);
    // Fecha inválida: se mantiene el comportamiento de siempre (un solo insert
    // y que sea la DB la que rechace la fecha).
    fechasSerie = fechas.length > 0 ? fechas : [input.fecha];
  }

  // Validación server-side (no solo UI): nada de fechas/horas pasadas ni
  // solapamientos con turnos no cancelados del negocio. En una serie se
  // informa la fecha exacta que choca.
  const duracionNueva = input.duracion ?? 60;

  // Horario de atención (Ronda 9): solo si el negocio tiene horarios
  // configurados. Sin configuración no se valida (comportamiento histórico).
  if (!forzar) {
    const horarios = await horariosDelNegocio(supabase, negocio.id);
    if (horarios) {
      for (const fecha of fechasSerie) {
        if (!dentroDeHorario(horarios, fecha, input.hora, duracionNueva).ok) {
          return { ok: false, error: errorFueraDeHorario() };
        }
      }
    }
  }

  const hoy = hoyArgentina();
  const ahora = horaArgentina();
  if (esTurnoPasado(input.fecha, input.hora, hoy, ahora)) {
    return {
      ok: false,
      error: "No podés agendar un turno en una fecha u hora pasada.",
    };
  }
  const { data: ocupados, error: errorOcupados } = await supabase
    .from("turnos")
    .select("id, fecha, hora, duracion, estado, profesional_id, puesto_id")
    .eq("negocio_id", negocio.id)
    .in("fecha", fechasSerie)
    .neq("estado", "cancelado");
  if (errorOcupados) {
    console.error("[crearTurno] ocupados:", errorOcupados.message);
    return { ok: false, error: "No se pudo verificar la disponibilidad." };
  }
  const existentes = (ocupados ?? []) as Array<{
    id: string;
    fecha: string;
    hora: string;
    duracion: number | null;
    estado: string | null;
    profesional_id: string | null;
    puesto_id: string | null;
  }>;

  // Profesionales activos del negocio. Con 0 se mantiene el comportamiento
  // global de siempre (solo importa el choque de horario).
  const { data: profesionalesData, error: errorProfesionales } = await supabase
    .from("profesionales")
    .select("id, nombre")
    .eq("negocio_id", negocio.id)
    .eq("activo", true)
    .order("nombre");
  if (errorProfesionales) {
    console.error("[crearTurno] profesionales:", errorProfesionales.message);
    return { ok: false, error: "No se pudo verificar la disponibilidad." };
  }
  const profesionales = (profesionalesData ?? []) as Array<{
    id: string;
    nombre: string;
  }>;
  const nombrePorId = new Map(profesionales.map((p) => [p.id, p.nombre]));

  // Puesto requerido por el servicio elegido (Ronda 7). Sin tipo requerido no
  // se consultan puestos: el comportamiento es el de siempre.
  const tipoRequerido = await tipoPuestoDelServicio(
    supabase,
    negocio.id,
    input.servicio_id,
  );
  const puestos = tipoRequerido
    ? await puestosActivosDelNegocio(supabase, negocio.id)
    : [];

  // A qué profesional va cada fecha de la serie.
  const profesionalPorFecha = new Map<string, string | null>();
  if (profesionales.length === 0) {
    for (const fecha of fechasSerie) {
      const choque = fechaConChoque(
        { fecha, hora: input.hora, duracion: duracionNueva },
        existentes,
      );
      if (choque) {
        return {
          ok: false,
          error: `Ese horario ya está ocupado el ${formatFecha(choque)}.`,
        };
      }
      profesionalPorFecha.set(fecha, null);
    }
  } else if (input.profesional_id) {
    const elegido = profesionales.find((p) => p.id === input.profesional_id);
    if (!elegido) {
      return {
        ok: false,
        error: "El profesional elegido no está disponible.",
      };
    }
    for (const fecha of fechasSerie) {
      if (
        !profesionalLibre(
          { fecha, hora: input.hora, duracion: duracionNueva },
          existentes,
          elegido.id,
        )
      ) {
        return {
          ok: false,
          error: mensajeProfesionalOcupado(elegido.nombre),
        };
      }
      profesionalPorFecha.set(fecha, elegido.id);
    }
  } else {
    // "Cualquiera": se asigna el primer profesional libre en cada fecha.
    for (const fecha of fechasSerie) {
      const asignado = asignarProfesional(
        { fecha, hora: input.hora, duracion: duracionNueva },
        existentes,
        profesionales,
      );
      if (!asignado) {
        return {
          ok: false,
          error:
            profesionales.length === 1
              ? mensajeProfesionalOcupado(profesionales[0]?.nombre)
              : "No hay profesionales libres",
        };
      }
      profesionalPorFecha.set(fecha, asignado);
    }
  }
  const profesionalPrimera = profesionalPorFecha.get(fechasSerie[0]) ?? null;
  const profesionalNombre = profesionalPrimera
    ? (nombrePorId.get(profesionalPrimera) ?? null)
    : null;

  // Puesto por fecha. Solo cuando el negocio tiene puestos y el servicio exige
  // un tipo; se asigna el primero libre (server-side), como "Cualquiera" para
  // profesionales. Sin puestos no se reserva nada (comportamiento histórico).
  const puestoPorFecha = new Map<string, string | null>();
  if (puestos.length > 0 && tipoRequerido) {
    for (const fecha of fechasSerie) {
      const puesto = primerPuestoLibreDeTipo(
        puestos,
        tipoRequerido,
        { fecha, hora: input.hora, duracion: duracionNueva },
        existentes,
      );
      if (!puesto) {
        return {
          ok: false,
          error: mensajePuestoNoLibre(tipoRequerido),
        };
      }
      puestoPorFecha.set(fecha, puesto);
    }
  }

  // Cliente: si viene id, se reutiliza. Si el formulario marcó "cliente
  // nuevo", se crea la fila en clientes para que el turno quede vinculado.
  let clienteId = input.cliente_id ?? null;
  if (input.crear_cliente === "1" && !clienteId) {
    const { data: cliente, error: errorCliente } = await supabase
      .from("clientes")
      .insert({
        negocio_id: negocio.id,
        nombre: input.cliente_nombre?.trim() ?? "",
        telefono: input.telefono || "",
        estado: "activo",
      })
      .select("id")
      .single();
    if (errorCliente || !cliente) {
      console.error("[crearTurno] cliente:", errorCliente?.message);
      return { ok: false, error: "No se pudo guardar el cliente." };
    }
    clienteId = cliente.id;
  }

  const serieId = fechasSerie.length > 1 ? randomUUID() : null;

  const filas = fechasSerie.map((fecha) => ({
    negocio_id: negocio.id,
    cliente_id: clienteId,
    cliente_nombre: input.cliente_nombre?.trim() || "",
    telefono: input.telefono || "",
    servicio,
    // Columnas nuevas (0011): se omiten cuando no hay valor para no romper
    // entornos con el esquema previo (p. ej. la base de E2E).
    ...(input.servicio_id ? { servicio_id: input.servicio_id } : {}),
    ...(input.precio != null ? { precio: input.precio } : {}),
    // Columnas nuevas (tipo/serie_id): se omiten cuando no aportan para no
    // romper entornos previos a la migración manual.
    ...(input.tipo && input.tipo !== "turno" ? { tipo: input.tipo } : {}),
    ...(serieId ? { serie_id: serieId } : {}),
    // Capacidad del link público: cada fecha tiene su propio token (Fase 2).
    acceso_token: randomUUID(),
    fecha,
    hora: input.hora,
    duracion: input.duracion ?? 60,
    estado: "confirmado",
    notas: input.notas || "",
    lugar: input.lugar || null,
    profesional_id: profesionalPorFecha.get(fecha) ?? null,
    puesto_id: puestoPorFecha.get(fecha) ?? null,
  }));

  let errorInsert = (await supabase.from("turnos").insert(filas)).error;
  if (errorInsert) {
    // Entornos sin la migración manual de tipo/serie_id/acceso_token: si
    // PostgREST rechaza por columna inexistente, se reintenta UNA vez sin esas
    // columnas. En producción (con el SQL corrido) no se ejecuta este fallback.
    const faltantes = (
      ["tipo", "serie_id", "acceso_token", "puesto_id"] as const
    ).filter(
      (columna) =>
        (errorInsert?.message ?? "").includes(`'${columna}'`) ||
        (errorInsert?.message ?? "").includes(`"${columna}"`),
    );
    if (faltantes.length > 0) {
      const filasSinColumnas = filas.map((fila) => {
        const copia: Record<string, unknown> = { ...fila };
        for (const columna of faltantes) delete copia[columna];
        return copia;
      }) as unknown as typeof filas;
      errorInsert = (await supabase.from("turnos").insert(filasSinColumnas))
        .error;
    }
  }
  if (errorInsert) {
    console.error("[crearTurno] insert:", errorInsert.message);
    return { ok: false, error: "No se pudo guardar el turno." };
  }

  revalidatePath(`/${input.slug}`);

  // Link público de la PRIMERA fecha (cada fecha tiene su propio token). Sin
  // origen público configurado se omite en vez de mandar una ruta relativa.
  const linkTurno = origenApp()
    ? linkDeApp(`/${input.slug}/turno/${filas[0].acceso_token}`)
    : null;

  let waUrl: string | undefined;
  if (input.telefono && avisar) {
    // Solo la PRIMERA fecha: una serie de N turnos no genera N mensajes.
    waUrl = buildWhatsAppLink(
      input.telefono,
      mensajeTurnoConfirmado(
        negocio.nombre,
        input.cliente_nombre?.trim() || "cliente",
        formatFecha(fechasSerie[0]),
        formatHora(input.hora),
        profesionalNombre,
        linkTurno,
      ),
    );
  }

  return { ok: true, waUrl, creados: filas.length };
}

/** Marca el turno como completado (R9) y revalida la ruta del shell. */
export async function completarTurno(
  _prev: TurnoActionResult,
  formData: FormData,
): Promise<TurnoActionResult> {
  const parsed = completarTurnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, turno_id: turnoId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("turnos")
    .update({ estado: "completado" })
    .eq("id", turnoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[completarTurno] update:", error.message);
    return { ok: false, error: "No se pudo completar el turno." };
  }

  revalidatePath(`/${slug}`);
  return { ok: true };
}

/**
 * Edición de un turno (#190 · ABM de la agenda): mismos campos que el alta
 * con el turno_id como ancla. El update queda scopeado al negocio y el waUrl
 * se arma con la misma regla que crearTurno (teléfono + avisar marcado), para
 * avisar del cambio solo si el dueño lo pidió.
 */
export async function actualizarTurno(
  _prev: TurnoActionResult,
  formData: FormData,
): Promise<TurnoActionResult> {
  const parsed = actualizarTurnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Completá todos los campos" };
  }
  const input = parsed.data;
  const avisar = input.avisar === "on";
  const negocio = await requireNegocio(input.slug);
  const supabase = await createClient();

  const tipo = input.tipo ?? "turno";
  const servicio = input.servicio?.trim() ?? "";
  if (!servicio) {
    return {
      ok: false,
      error:
        tipo === "turno"
          ? "Completá el servicio."
          : "Completá el título de la tarea.",
    };
  }

  const forzar = pidioForzar(input.forzar);
  if (forzar && !(await esDuenoDelNegocio(negocio.id))) {
    return {
      ok: false,
      error:
        "Solo el dueño puede cargar un turno fuera del horario de atención.",
    };
  }
  if (tipo === "turno" && !input.cliente_id && !input.cliente_nombre?.trim()) {
    return { ok: false, error: "Elegí un cliente." };
  }

  // Validación server-side: al editar se puede conservar la fecha/hora propia
  // de un turno pasado, pero no moverlo a una fecha/hora pasada ni superponerlo
  // con otro turno no cancelado del negocio.
  const { data: actual, error: errorActual } = await supabase
    .from("turnos")
    .select("fecha, hora, duracion")
    .eq("id", input.turno_id)
    .eq("negocio_id", negocio.id)
    .maybeSingle<{ fecha: string; hora: string; duracion?: number | null }>();
  if (errorActual || !actual) {
    console.error(
      "[actualizarTurno] actual:",
      errorActual?.message ?? "turno no encontrado",
    );
    return { ok: false, error: "No se encontró el turno." };
  }

  const hoy = hoyArgentina();
  const ahora = horaArgentina();
  const conservaFechaHora =
    input.fecha === actual.fecha &&
    minutosDeHora(input.hora) === minutosDeHora(actual.hora);
  if (
    !conservaFechaHora &&
    esTurnoPasado(input.fecha, input.hora, hoy, ahora)
  ) {
    return {
      ok: false,
      error: "No podés mover el turno a una fecha u hora pasada.",
    };
  }

  const duracionNueva = input.duracion ?? 60;
  const conservaDuracion = (actual.duracion ?? duracionNueva) === duracionNueva;
  const conservaTurno = conservaFechaHora && conservaDuracion;

  // Horario de atención (Ronda 9): un turno existente que conserva su
  // fecha/hora/duración se puede seguir editando aunque quede fuera del
  // horario nuevo. Si se mueve/cambia, se valida (salvo forzar del dueño).
  if (!forzar && !conservaTurno) {
    const horarios = await horariosDelNegocio(supabase, negocio.id);
    if (horarios) {
      const resultado = dentroDeHorario(
        horarios,
        input.fecha,
        input.hora,
        duracionNueva,
      );
      if (!resultado.ok) {
        return {
          ok: false,
          error: errorFueraDeHorario(),
        };
      }
    }
  }

  const { data: ocupados, error: errorOcupados } = await supabase
    .from("turnos")
    .select("id, fecha, hora, duracion, estado, profesional_id, puesto_id")
    .eq("negocio_id", negocio.id)
    .eq("fecha", input.fecha)
    .neq("estado", "cancelado")
    .neq("id", input.turno_id);
  if (errorOcupados) {
    console.error("[actualizarTurno] ocupados:", errorOcupados.message);
    return { ok: false, error: "No se pudo verificar la disponibilidad." };
  }
  const existentes = (ocupados ?? []) as Array<{
    id: string;
    fecha: string;
    hora: string;
    duracion: number | null;
    estado: string | null;
    profesional_id: string | null;
    puesto_id: string | null;
  }>;

  const { data: profesionalesData, error: errorProfesionales } = await supabase
    .from("profesionales")
    .select("id, nombre")
    .eq("negocio_id", negocio.id)
    .eq("activo", true)
    .order("nombre");
  if (errorProfesionales) {
    console.error(
      "[actualizarTurno] profesionales:",
      errorProfesionales.message,
    );
    return { ok: false, error: "No se pudo verificar la disponibilidad." };
  }
  const profesionales = (profesionalesData ?? []) as Array<{
    id: string;
    nombre: string;
  }>;
  const nombrePorId = new Map(profesionales.map((p) => [p.id, p.nombre]));

  // Puesto requerido por el servicio elegido (Ronda 7). Sin tipo requerido no
  // se consultan puestos y se limpia el puesto del turno (null).
  const tipoRequerido = await tipoPuestoDelServicio(
    supabase,
    negocio.id,
    input.servicio_id,
  );
  const puestos = tipoRequerido
    ? await puestosActivosDelNegocio(supabase, negocio.id)
    : [];
  let puestoId: string | null = null;
  if (puestos.length > 0 && tipoRequerido) {
    puestoId = primerPuestoLibreDeTipo(
      puestos,
      tipoRequerido,
      { fecha: input.fecha, hora: input.hora, duracion: duracionNueva },
      existentes,
      input.turno_id,
    );
    if (!puestoId) {
      return {
        ok: false,
        error: mensajePuestoNoLibre(tipoRequerido),
      };
    }
  }

  let profesionalId: string | null = null;
  if (profesionales.length === 0) {
    const choque = fechaConChoque(
      { fecha: input.fecha, hora: input.hora, duracion: duracionNueva },
      existentes,
    );
    if (choque) {
      return {
        ok: false,
        error: `Ese horario ya está ocupado el ${formatFecha(choque)}.`,
      };
    }
  } else if (input.profesional_id) {
    const elegido = profesionales.find((p) => p.id === input.profesional_id);
    if (!elegido) {
      return {
        ok: false,
        error: "El profesional elegido no está disponible.",
      };
    }
    if (
      !profesionalLibre(
        {
          fecha: input.fecha,
          hora: input.hora,
          duracion: duracionNueva,
        },
        existentes,
        elegido.id,
      )
    ) {
      return {
        ok: false,
        error: mensajeProfesionalOcupado(elegido.nombre),
      };
    }
    profesionalId = elegido.id;
  } else {
    const asignado = asignarProfesional(
      { fecha: input.fecha, hora: input.hora, duracion: duracionNueva },
      existentes,
      profesionales,
    );
    if (!asignado) {
      return {
        ok: false,
        error:
          profesionales.length === 1
            ? mensajeProfesionalOcupado(profesionales[0]?.nombre)
            : "No hay profesionales libres",
      };
    }
    profesionalId = asignado;
  }
  const profesionalNombre = profesionalId
    ? (nombrePorId.get(profesionalId) ?? null)
    : null;

  const { error } = await supabase
    .from("turnos")
    .update({
      cliente_id: input.cliente_id ?? null,
      cliente_nombre: input.cliente_nombre?.trim() || "",
      telefono: input.telefono || "",
      servicio,
      servicio_id: input.servicio_id ?? null,
      precio: input.precio ?? null,
      fecha: input.fecha,
      hora: input.hora,
      duracion: input.duracion ?? 60,
      notas: input.notas || "",
      lugar: input.lugar || null,
      tipo,
      profesional_id: profesionalId,
      puesto_id: puestoId,
    })
    .eq("id", input.turno_id)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[actualizarTurno] update:", error.message);
    return { ok: false, error: "No se pudo guardar el turno." };
  }

  revalidatePath(`/${input.slug}`);

  let waUrl: string | undefined;
  if (input.telefono && avisar) {
    // Token del link público para incluir en el aviso. Best-effort: si la
    // columna todavía no existe (SQL pendiente), se omite el link.
    let accesoToken: string | null = null;
    const { data: tokenRow, error: errorToken } = await supabase
      .from("turnos")
      .select("acceso_token")
      .eq("id", input.turno_id)
      .eq("negocio_id", negocio.id)
      .maybeSingle();
    if (errorToken) {
      console.error("[actualizarTurno] acceso_token:", errorToken.message);
    } else {
      accesoToken =
        (tokenRow as { acceso_token?: string } | null)?.acceso_token ?? null;
    }
    const linkTurno =
      accesoToken && origenApp()
        ? linkDeApp(`/${input.slug}/turno/${accesoToken}`)
        : null;

    waUrl = buildWhatsAppLink(
      input.telefono,
      mensajeTurnoConfirmado(
        negocio.nombre,
        input.cliente_nombre?.trim() || "cliente",
        formatFecha(input.fecha),
        formatHora(input.hora),
        profesionalNombre,
        linkTurno,
      ),
    );
  }

  return { ok: true, waUrl };
}

/**
 * Cancela un turno (#190): el estado queda "cancelado" y la fila se conserva
 * en la agenda (con el nombre tachado) hasta que se elimine. El estado es
 * text en la DB, sin migración.
 */
export async function cancelarTurno(
  _prev: TurnoActionResult,
  formData: FormData,
): Promise<TurnoActionResult> {
  const parsed = cancelarTurnoSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, turno_id: turnoId, alcance, serie_id: serieId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  if (alcance === "serie" && !serieId) {
    return { ok: false, error: "La serie no es válida." };
  }

  if (alcance === "serie" && serieId) {
    // Solo se cancelan los turnos vigentes de hoy en adelante: los pasados y
    // los ya resueltos (completado / no_asistio) quedan intactos.
    const { data: serie, error: errorSerie } = await supabase
      .from("turnos")
      .select("id, fecha, estado")
      .eq("negocio_id", negocio.id)
      .eq("serie_id", serieId);
    if (errorSerie) {
      console.error("[cancelarTurno] serie:", errorSerie.message);
      return { ok: false, error: "No se pudo cancelar la serie." };
    }
    const hoy = hoyArgentina();
    const ids = (
      (serie ?? []) as Array<{
        id: string;
        fecha: string;
        estado: string | null;
      }>
    )
      .filter((turno) => esCancelableEnSerie(turno.fecha, turno.estado, hoy))
      .map((turno) => turno.id);

    if (ids.length > 0) {
      const { error } = await supabase
        .from("turnos")
        .update({ estado: "cancelado" })
        .in("id", ids)
        .eq("negocio_id", negocio.id);
      if (error) {
        console.error("[cancelarTurno] update serie:", error.message);
        return { ok: false, error: "No se pudo cancelar la serie." };
      }
    }

    revalidatePath(`/${slug}`);
    return { ok: true };
  }

  const { error } = await supabase
    .from("turnos")
    .update({ estado: "cancelado" })
    .eq("id", turnoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[cancelarTurno] update:", error.message);
    return { ok: false, error: "No se pudo cancelar el turno." };
  }

  revalidatePath(`/${slug}`);
  return { ok: true };
}

/**
 * Marca que el cliente no vino (#190). El estado "no_asistio" distingue una
 * ausencia de una cancelación avisada, y la fila se conserva para poder
 * recontactarlo o eliminarlo.
 */
export async function marcarNoAsistio(
  _prev: TurnoActionResult,
  formData: FormData,
): Promise<TurnoActionResult> {
  const parsed = turnoIdSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, turno_id: turnoId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("turnos")
    .update({ estado: "no_asistio" })
    .eq("id", turnoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[marcarNoAsistio] update:", error.message);
    return { ok: false, error: "No se pudo marcar el turno." };
  }

  revalidatePath(`/${slug}`);
  return { ok: true };
}

/**
 * Elimina un turno (#190). Es la baja definitiva de la agenda: se ofrece solo
 * sobre turnos ya resueltos (cancelado / no vino) para no borrar por error un
 * turno vigente.
 */
export async function eliminarTurno(
  _prev: TurnoActionResult,
  formData: FormData,
): Promise<TurnoActionResult> {
  const parsed = turnoIdSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, error: "Datos inválidos." };
  }
  const { slug, turno_id: turnoId } = parsed.data;
  const negocio = await requireNegocio(slug);
  const supabase = await createClient();

  const { error } = await supabase
    .from("turnos")
    .delete()
    .eq("id", turnoId)
    .eq("negocio_id", negocio.id);
  if (error) {
    console.error("[eliminarTurno] delete:", error.message);
    return { ok: false, error: "No se pudo eliminar el turno." };
  }

  revalidatePath(`/${slug}`);
  return { ok: true };
}
