// features/reservas/actions/reservas.ts
//
// Server Actions de reservas online (Ronda 10). Las públicas (crear, consultar
// disponibilidad, cancelar desde "Tu turno") NO tienen sesión: validan con zod
// + dominio y llaman a los RPC `security definer` de docs/ronda10-sql.md con
// el cliente service-role (grant execute solo a service_role). Nunca devuelven
// datos de clientes. `marcarReservasVistas` es privada (requireNegocio).

"use server";

import { createClient } from "@supabase/supabase-js";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import {
  honeypotLleno,
  mensajeRechazoReserva,
  normalizarTelefonoReserva,
  validarNombreReserva,
} from "@/lib/domain/reservas";
import { esTokenUuid } from "@/features/portal/contrato";
import { requireNegocio } from "@/lib/server/negocio";
import { guardarConfigNegocio } from "@/lib/server/negocio-config";
import { ipDelPedido } from "@/lib/server/ip-cliente";
import { MENSAJE_TURNSTILE, verificarTurnstile } from "@/lib/server/turnstile";
import {
  consumirLimiteReserva,
  MENSAJE_DEMASIADOS_INTENTOS,
} from "./rate-limit";

export type ReservaActionResult = {
  ok: boolean;
  token?: string;
  error?: string;
  motivo?: string;
};

export type DisponibilidadActionResult = {
  ok: boolean;
  horarios?: Array<{ hora: string; libre: boolean }>;
  error?: string;
  motivo?: string;
};

export type CancelarReservaActionResult = {
  ok: boolean;
  error?: string;
  motivo?: string;
};

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

const ERROR_GENERICO = "No se pudo completar la reserva. Probá de nuevo.";

const profesionalOpcional = z.preprocess(
  (valor) => (valor === "" || valor === null ? undefined : valor),
  z.uuid().optional(),
);

const crearReservaSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  servicio_id: z.uuid("Elegí un servicio."),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Elegí un día."),
  hora: z
    .string()
    .regex(/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/, "Elegí un horario."),
  profesional_id: profesionalOpcional,
  cliente_nombre: z.string().max(200).optional(),
  telefono: z.string().max(60).optional(),
  // Honeypot oculto: si viene con contenido, es un bot.
  website: z.string().max(500).optional(),
  // Token de Cloudflare Turnstile (Ronda 12). Ausente en modo desactivado.
  turnstile_token: z.string().max(2048).optional(),
});

const disponibilidadSchema = z.object({
  slug: z.string().trim().min(1).max(120),
  servicio_id: z.uuid(),
  fecha: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  profesional_id: profesionalOpcional,
});

const cancelarReservaSchema = z.object({
  slug: z.string().trim().min(1),
  token: z.string().trim().min(1),
});

/**
 * Crea una reserva online (público). Valida límite de intentos por IP
 * (persistente), datos, honeypot y llama a `crear_reserva_online` (service
 * role). Los topes de negocio (20/hora y 3 por teléfono) viven en la base.
 */
export async function crearReserva(
  _prev: ReservaActionResult,
  formData: FormData,
): Promise<ReservaActionResult> {
  const slugCrudo = String(formData.get("slug") ?? "").trim();
  const ip = await ipDelPedido();
  const limite = await consumirLimiteReserva("crear", slugCrudo, ip);
  if (!limite.permitido) {
    // Límite superado: mensaje amable. Falla del RPC: fail-closed (rechazar).
    return limite.motivo === "tope"
      ? {
          ok: false,
          motivo: "demasiadas",
          error: MENSAJE_DEMASIADOS_INTENTOS,
        }
      : { ok: false, error: ERROR_GENERICO };
  }

  const parsed = crearReservaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return {
      ok: false,
      motivo: "datos_invalidos",
      error: mensajeRechazoReserva("datos_invalidos"),
    };
  }
  const input = parsed.data;

  if (honeypotLleno(input.website)) {
    return { ok: false, motivo: "datos_invalidos", error: ERROR_GENERICO };
  }

  // Anti-robot (Turnstile). En modo desactivado (sin claves) deja pasar.
  const verificacion = await verificarTurnstile(input.turnstile_token, ip);
  if (!verificacion.ok) {
    return { ok: false, motivo: "verificacion", error: MENSAJE_TURNSTILE };
  }

  const nombre = validarNombreReserva(input.cliente_nombre);
  if (!nombre.ok) {
    return {
      ok: false,
      motivo: "datos_invalidos",
      error: mensajeRechazoReserva("datos_invalidos"),
    };
  }
  const telefono = normalizarTelefonoReserva(input.telefono);
  if (!telefono.ok) {
    return {
      ok: false,
      motivo: "datos_invalidos",
      error: mensajeRechazoReserva("datos_invalidos"),
    };
  }

  try {
    const supabase = admin();
    const { data, error } = await supabase.rpc("crear_reserva_online", {
      p_slug: input.slug,
      p_servicio_id: input.servicio_id,
      p_fecha: input.fecha,
      p_hora: input.hora,
      p_profesional_id: input.profesional_id ?? null,
      p_cliente_nombre: nombre.nombre,
      p_telefono: telefono.normalizado,
    });
    if (error) {
      console.error("[crearReserva] rpc:", error.message);
      return { ok: false, error: ERROR_GENERICO };
    }
    const respuesta = (data ?? null) as {
      ok?: boolean;
      motivo?: string;
      acceso_token?: string;
    } | null;
    if (respuesta?.ok && typeof respuesta.acceso_token === "string") {
      revalidatePath(`/${input.slug}`);
      return { ok: true, token: respuesta.acceso_token };
    }
    const motivo = respuesta?.motivo ?? "no_disponible";
    return {
      ok: false,
      motivo,
      error: mensajeRechazoReserva(motivo),
    };
  } catch (error) {
    console.error("[crearReserva]", error);
    return { ok: false, error: ERROR_GENERICO };
  }
}

/**
 * Disponibilidad pública de un día: solo horarios libres/ocupados (sin datos
 * de clientes). La UI la consulta al elegir fecha/profesional.
 */
export async function obtenerDisponibilidad(
  entrada: unknown,
): Promise<DisponibilidadActionResult> {
  const parsed = disponibilidadSchema.safeParse(entrada);
  if (!parsed.success) {
    return { ok: false, motivo: "datos_invalidos", error: "Datos inválidos." };
  }
  const input = parsed.data;
  // Límite por IP (fail-open: si el RPC falla, se deja pasar y queda en el log).
  const limite = await consumirLimiteReserva(
    "disponibilidad",
    input.slug,
    await ipDelPedido(),
  );
  if (!limite.permitido && limite.motivo === "tope") {
    return {
      ok: false,
      motivo: "demasiadas",
      error: MENSAJE_DEMASIADOS_INTENTOS,
    };
  }
  try {
    const supabase = admin();
    const { data, error } = await supabase.rpc("disponibilidad_reservas", {
      p_slug: input.slug,
      p_servicio_id: input.servicio_id,
      p_fecha: input.fecha,
      p_profesional_id: input.profesional_id ?? null,
    });
    if (error) {
      console.error("[obtenerDisponibilidad] rpc:", error.message);
      return {
        ok: false,
        error: "No se pudo consultar la disponibilidad. Probá de nuevo.",
      };
    }
    const respuesta = (data ?? null) as {
      ok?: boolean;
      motivo?: string;
      horarios?: unknown;
    } | null;
    if (!respuesta?.ok) {
      const motivo = respuesta?.motivo ?? "no_disponible";
      return {
        ok: false,
        motivo,
        error: mensajeRechazoReserva(motivo),
      };
    }
    const horarios = Array.isArray(respuesta.horarios)
      ? respuesta.horarios
          .map((item) => {
            if (!item || typeof item !== "object") return null;
            const fila = item as { hora?: unknown; libre?: unknown };
            if (typeof fila.hora !== "string") return null;
            return { hora: fila.hora, libre: fila.libre === true };
          })
          .filter(
            (item): item is { hora: string; libre: boolean } => item !== null,
          )
      : [];
    return { ok: true, horarios };
  } catch (error) {
    console.error("[obtenerDisponibilidad]", error);
    return {
      ok: false,
      error: "No se pudo consultar la disponibilidad. Probá de nuevo.",
    };
  }
}

/**
 * Cancela el turno del link público "Tu turno" (>= 3 h antes, hora Tucumán).
 * Cancela SOLO esa fila vía RPC; el token es la capability.
 */
export async function cancelarReservaPublica(
  _prev: CancelarReservaActionResult,
  formData: FormData,
): Promise<CancelarReservaActionResult> {
  const parsed = cancelarReservaSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) {
    return { ok: false, motivo: "no_disponible", error: "Datos inválidos." };
  }
  const { slug, token } = parsed.data;
  // Límite por IP (fail-open: si el RPC falla, se deja pasar y queda en el log).
  // Sin slug en la clave: el slug es un campo del form y no define el objetivo
  // del RPC (cancela por token).
  const limite = await consumirLimiteReserva(
    "cancelar",
    null,
    await ipDelPedido(),
  );
  if (!limite.permitido && limite.motivo === "tope") {
    return {
      ok: false,
      motivo: "demasiadas",
      error: MENSAJE_DEMASIADOS_INTENTOS,
    };
  }
  if (!esTokenUuid(token)) {
    return {
      ok: false,
      motivo: "no_disponible",
      error: "Este link de turno ya no está disponible.",
    };
  }
  try {
    const supabase = admin();
    const { data, error } = await supabase.rpc("cancelar_reserva_online", {
      p_token: token,
    });
    if (error) {
      console.error("[cancelarReservaPublica] rpc:", error.message);
      return {
        ok: false,
        error: "No se pudo cancelar el turno. Probá de nuevo.",
      };
    }
    const respuesta = (data ?? null) as {
      ok?: boolean;
      motivo?: string;
    } | null;
    if (respuesta?.ok) {
      revalidatePath(`/${slug}/turno/${token}`);
      revalidatePath(`/${slug}`);
      return { ok: true };
    }
    const motivo = respuesta?.motivo ?? "no_disponible";
    return {
      ok: false,
      motivo,
      error:
        motivo === "muy_tarde" || motivo === "no_cancelable"
          ? mensajeRechazoReserva(motivo)
          : "Este link de turno ya no está disponible.",
    };
  } catch (error) {
    console.error("[cancelarReservaPublica]", error);
    return {
      ok: false,
      error: "No se pudo cancelar el turno. Probá de nuevo.",
    };
  }
}

/**
 * Marca como vistas las reservas nuevas del negocio: guarda el instante ISO
 * en `negocios.config.reservas_vistas_hasta`. La llama la sección "Reservas
 * nuevas" al abrirse (no al cargar cualquier página).
 */
export async function marcarReservasVistas(
  slug: string,
): Promise<{ ok: boolean }> {
  const limpio = String(slug ?? "").trim();
  if (!limpio) return { ok: false };
  try {
    const negocio = await requireNegocio(limpio);
    const resultado = await guardarConfigNegocio(negocio.id, {
      reservas_vistas_hasta: new Date().toISOString(),
    });
    if (resultado.ok) {
      revalidatePath(`/${limpio}`);
      return { ok: true };
    }
    return { ok: false };
  } catch {
    return { ok: false };
  }
}
