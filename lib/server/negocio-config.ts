// lib/server/negocio-config.ts
//
// Acceso server-only a `negocios.config` (JSONB) y a los datos públicos que
// necesitan el portal y el seguimiento. Usa el cliente service-role porque:
// - RLS permite SELECT de `negocios` solo a miembros (las páginas públicas no
//   tienen sesión) y NO tiene policy de UPDATE.
// - Las funciones de lectura pública SIEMPRE validan primero el token de
//   capacidad (portal_token del alumno / acceso_token del equipo) y que el
//   slug coincida con el negocio del token: nunca exponen datos de otro
//   negocio. Es la misma garantía que los RPC security-definer, sin ejecutar
//   SQL nuevo.
//
// Si la columna `negocios.config` no existe todavía, todas las funciones
// degradan a null / error amable; ver docs/ronda3-sql.md.

import "server-only";
import { createClient } from "@supabase/supabase-js";
import {
  colorSeguro,
  logoUrlSeguro,
  normalizarConfigNegocio,
  normalizarConfigParcial,
  getConfigPublica,
  type ConfigNegocio,
} from "@/lib/domain/config-negocio";
import type { Horarios } from "@/lib/domain/horarios";
import {
  decisionAprobacionCliente,
  puedeTransicionar,
} from "@/lib/domain/estados-reparacion";
import type { EstadoReparacion } from "@/lib/domain/estados-reparacion";
import { faltaColumnaDias } from "@/lib/domain/clases";
import { hoyArgentina } from "@/lib/domain/formato";

/** Cliente service-role (server-only). No se exporta. */
function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

/** Normaliza el JSONB crudo a ConfigNegocio (tolera null / columnas ausentes). */
function normalizarCrudo(crudo: unknown): ConfigNegocio {
  if (!crudo || typeof crudo !== "object") {
    return normalizarConfigNegocio(null);
  }
  return normalizarConfigNegocio(crudo as Partial<ConfigNegocio>);
}

/** Configuración del negocio para la pantalla de administración. */
export async function getConfigNegocioPorId(
  negocioId: string,
): Promise<ConfigNegocio | null> {
  try {
    const { data, error } = await admin()
      .from("negocios")
      .select("config")
      .eq("id", negocioId)
      .maybeSingle();
    if (error || !data) return null;
    return normalizarCrudo((data as { config?: unknown }).config);
  } catch {
    return null;
  }
}

/**
 * Cantidad de servicios activos del negocio (Ronda 10): la usa el interruptor
 * "Reservas online" para exigir al menos 1 servicio activo. Service-role para
 * leer sin depender de la sesión/RLS. Un error de query NO se convierte en 0:
 * se loguea y se propaga para no mostrar "Cargá un servicio" cuando en
 * realidad falló la lectura (p. ej. falta de grants de tabla).
 */
export async function contarServiciosActivos(
  negocioId: string,
): Promise<number> {
  const { data, error } = await admin()
    .from("servicios")
    .select("id")
    .eq("negocio_id", negocioId)
    .eq("activo", true);
  if (error) {
    console.error("[contarServiciosActivos]", error.message);
    throw new Error("No se pudieron contar los servicios activos.");
  }
  return (data ?? []).length;
}

/**
 * Guarda la configuración (valida el llamador con requireOwner antes).
 * MERGEA el patch sobre `negocios.config` existente: guardar la config pública
 * no borra `horarios` y guardar los horarios no borra WhatsApp, alias,
 * titular, logo, portada, color ni dirección.
 */
export async function guardarConfigNegocio(
  negocioId: string,
  config: Partial<ConfigNegocio>,
): Promise<{ ok: boolean; error?: string }> {
  try {
    const supabase = admin();
    const { data: actual, error: errorLectura } = await supabase
      .from("negocios")
      .select("config")
      .eq("id", negocioId)
      .maybeSingle();
    if (errorLectura) {
      console.error("[guardarConfigNegocio] lectura:", errorLectura.message);
      return {
        ok: false,
        error:
          "No se pudo guardar la configuración. Falta aplicar el SQL de docs/ronda3-sql.md.",
      };
    }
    const crudo =
      actual && typeof actual === "object" && "config" in actual
        ? (actual as { config?: unknown }).config
        : null;
    const configActual =
      crudo && typeof crudo === "object"
        ? (crudo as Record<string, unknown>)
        : {};
    const merged = { ...configActual, ...normalizarConfigParcial(config) };

    const { error } = await supabase
      .from("negocios")
      .update({ config: merged })
      .eq("id", negocioId);
    if (error) {
      console.error("[guardarConfigNegocio]", error.message);
      return {
        ok: false,
        error:
          "No se pudo guardar la configuración. Falta aplicar el SQL de docs/ronda3-sql.md.",
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      error:
        "No se pudo guardar la configuración. Falta aplicar el SQL de docs/ronda3-sql.md.",
    };
  }
}

export interface NegocioConConfig {
  negocioId: string;
  nombre: string;
  configPublica: ConfigNegocio | null;
}

/**
 * Config pública del negocio dueño del token del portal. Valida
 * `portal_token` y que el slug coincida con el negocio. Null si no hay match.
 */
export async function getConfigPublicaPorTokenPortal(
  slug: string,
  token: string,
): Promise<NegocioConConfig | null> {
  try {
    const supabase = admin();
    const { data: alumno, error: errorAlumno } = await supabase
      .from("gym_alumnos")
      .select("negocio_id")
      .eq("portal_token", token)
      .maybeSingle();
    if (errorAlumno || !alumno) return null;

    const { data: negocio, error: errorNegocio } = await supabase
      .from("negocios")
      .select("id, nombre, slug")
      .eq("id", (alumno as { negocio_id: string }).negocio_id)
      .maybeSingle();
    if (errorNegocio || !negocio) return null;
    const fila = negocio as { id: string; nombre: string; slug: string };
    if (fila.slug !== slug) return null;
    // La config se lee aparte: si `negocios.config` no existe todavía, el
    // portal sigue funcionando sin branding (degradado) en vez de fallar.
    const config = await getConfigNegocioPorId(fila.id);
    return {
      negocioId: fila.id,
      nombre: fila.nombre,
      configPublica: getConfigPublica(config),
    };
  } catch {
    return null;
  }
}

export interface PortalCuentaToken {
  vence: string | null;
  cuota: number | null;
  frecuencia_unidad: string | null;
  frecuencia_intervalo: number | null;
}

/** Clase del alumno para el portal (solo campos seguros). */
export interface PortalClase {
  nombre: string;
  dia_semana: number;
  /** Días de la clase (Ronda 9); ausente/null = solo `dia_semana`. */
  dias_semana?: number[] | null;
  hora: string;
  profesionalNombre: string | null;
}

export interface PortalExtra {
  configPublica: ConfigNegocio | null;
  negocioNombre: string;
  cuenta: PortalCuentaToken | null;
  claseHoy: { hora: string } | null;
  /** Nombre del profe asignado al alumno (solo nombre, campo seguro). */
  profesionalNombre: string | null;
  /** Foto del profe asignado (solo URL, campo seguro). */
  profesionalFotoUrl: string | null;
  /** Video-mensaje del profe para el alumno (solo URL, campo seguro). */
  mensajeVideoUrl: string | null;
  /** Fecha desde la que la cuota está congelada (Fase 4); null = sin congelar. */
  congeladoDesde: string | null;
  /** Clases grupales en las que está inscripto (solo campos seguros). */
  clasesAlumno: PortalClase[];
  /** Fechas (YYYY-MM-DD) con asistencia presente a clases. */
  diasAsistidos: string[];
}

/**
 * Datos extra del portal del alumno validados por token + slug: cuenta
 * (vence/cuota/frecuencia) y la clase de hoy si existe. Se leen con el cliente
 * service-role para no depender de una extensión del RPC (sin SQL nuevo); el
 * token y el slug se validan antes de devolver nada.
 */
export async function getPortalExtraPorToken(
  slug: string,
  token: string,
): Promise<PortalExtra | null> {
  try {
    const supabase = admin();
    const { data: alumno, error: errorAlumno } = await supabase
      .from("gym_alumnos")
      .select("negocio_id, cliente_id, profesional_id")
      .eq("portal_token", token)
      .maybeSingle();
    if (errorAlumno || !alumno) return null;
    const filaAlumno = alumno as {
      negocio_id: string;
      cliente_id: string;
      profesional_id: string | null;
    };

    const { data: negocio, error: errorNegocio } = await supabase
      .from("negocios")
      .select("id, nombre, slug")
      .eq("id", filaAlumno.negocio_id)
      .maybeSingle();
    if (errorNegocio || !negocio) return null;
    const filaNegocio = negocio as { id: string; nombre: string; slug: string };
    if (filaNegocio.slug !== slug) return null;

    // El profe del alumno se resuelve recién después de validar token + slug.
    // Solo se expone el NOMBRE y la FOTO (nunca teléfono ni notas).
    let profesionalNombre: string | null = null;
    let profesionalFotoUrl: string | null = null;
    if (filaAlumno.profesional_id) {
      const { data: profesional } = await supabase
        .from("profesionales")
        .select("nombre, foto_url")
        .eq("id", filaAlumno.profesional_id)
        .eq("negocio_id", filaNegocio.id)
        .maybeSingle();
      const filaProfe = profesional as {
        nombre?: string;
        foto_url?: string | null;
      } | null;
      profesionalNombre = filaProfe?.nombre ?? null;
      profesionalFotoUrl = filaProfe?.foto_url ?? null;
    }

    // Video-mensaje del profe para el alumno. Best-effort: si la columna
    // todavía no existe (SQL pendiente), el portal sigue sin el bloque.
    let mensajeVideoUrl: string | null = null;
    try {
      const { data: video, error: errorVideo } = await supabase
        .from("gym_alumnos")
        .select("mensaje_video_url")
        .eq("portal_token", token)
        .maybeSingle();
      if (errorVideo) {
        console.error(
          "[getPortalExtraPorToken] mensaje_video_url:",
          errorVideo.message,
        );
      } else {
        mensajeVideoUrl =
          (video as { mensaje_video_url?: string | null } | null)
            ?.mensaje_video_url ?? null;
      }
    } catch {
      mensajeVideoUrl = null;
    }

    // Congelamiento (Fase 4). Best-effort: si la columna todavía no existe
    // (SQL pendiente) el portal sigue mostrando la cuota normal.
    let congeladoDesde: string | null = null;
    try {
      const { data: congelado, error: errorCongelado } = await supabase
        .from("gym_alumnos")
        .select("congelado_desde")
        .eq("portal_token", token)
        .maybeSingle();
      if (errorCongelado) {
        console.error(
          "[getPortalExtraPorToken] congelado_desde:",
          errorCongelado.message,
        );
      } else {
        congeladoDesde =
          (congelado as { congelado_desde?: string | null } | null)
            ?.congelado_desde ?? null;
      }
    } catch {
      congeladoDesde = null;
    }

    const config = await getConfigNegocioPorId(filaNegocio.id);

    const { data: cliente } = await supabase
      .from("clientes")
      .select("vence, cuota, frecuencia_unidad, frecuencia_intervalo")
      .eq("id", filaAlumno.cliente_id)
      .eq("negocio_id", filaNegocio.id)
      .maybeSingle();
    const filaCliente = cliente as {
      vence: string | null;
      cuota: number | null;
      frecuencia_unidad: string | null;
      frecuencia_intervalo: number | null;
    } | null;
    const cuenta: PortalCuentaToken | null = filaCliente
      ? {
          vence: filaCliente.vence ?? null,
          cuota: filaCliente.cuota ?? null,
          frecuencia_unidad: filaCliente.frecuencia_unidad ?? null,
          frecuencia_intervalo: filaCliente.frecuencia_intervalo ?? null,
        }
      : null;

    const hoy = hoyArgentina();
    const { data: turno } = await supabase
      .from("turnos")
      .select("hora")
      .eq("negocio_id", filaNegocio.id)
      .eq("cliente_id", filaAlumno.cliente_id)
      .eq("fecha", hoy)
      .eq("estado", "confirmado")
      .order("hora", { ascending: true })
      .limit(1)
      .maybeSingle();
    const claseHoy = turno ? { hora: (turno as { hora: string }).hora } : null;

    // Clases grupales del alumno (Fase 4). Se leen recién después de validar
    // token + slug y solo exponen campos seguros: nombre, día, hora y nombre
    // del profe. Un error degrada a lista vacía (el portal sigue funcionando).
    let clasesAlumno: PortalClase[] = [];
    try {
      const { data: inscripciones, error: errorInscripciones } = await supabase
        .from("clase_inscripciones")
        .select("clase_id")
        .eq("negocio_id", filaNegocio.id)
        .eq("alumno_id", filaAlumno.cliente_id);
      if (errorInscripciones) {
        console.error(
          "[getPortalExtraPorToken] clase_inscripciones:",
          errorInscripciones.message,
        );
      } else {
        const claseIds = [
          ...new Set(
            ((inscripciones ?? []) as Array<{ clase_id: string }>).map(
              (fila) => fila.clase_id,
            ),
          ),
        ];
        if (claseIds.length > 0) {
          const columnasBase = "nombre, dia_semana, hora, profesional_id";
          const primera = await supabase
            .from("clases_grupales")
            .select(`${columnasBase}, dias_semana`)
            .eq("negocio_id", filaNegocio.id)
            .eq("activo", true)
            .in("id", claseIds);
          let clases: unknown = primera.data;
          let errorClases = primera.error;
          // SQL de la Ronda 9 sin correr: se reintenta sin `dias_semana` y la
          // app usa `dia_semana` como único día (mismo fallback que el dominio).
          if (errorClases && faltaColumnaDias(errorClases.message)) {
            const reintento = await supabase
              .from("clases_grupales")
              .select(columnasBase)
              .eq("negocio_id", filaNegocio.id)
              .eq("activo", true)
              .in("id", claseIds);
            clases = reintento.data;
            errorClases = reintento.error;
          }
          if (errorClases) {
            console.error(
              "[getPortalExtraPorToken] clases_grupales:",
              errorClases.message,
            );
          } else {
            const filasClase = (clases ?? []) as Array<{
              nombre: string;
              dia_semana: number;
              dias_semana?: number[] | null;
              hora: string;
              profesional_id: string | null;
            }>;
            const profeIds = [
              ...new Set(
                filasClase
                  .map((fila) => fila.profesional_id)
                  .filter((id): id is string => Boolean(id)),
              ),
            ];
            const nombrePorProfe = new Map<string, string>();
            if (profeIds.length > 0) {
              const { data: profes } = await supabase
                .from("profesionales")
                .select("id, nombre")
                .eq("negocio_id", filaNegocio.id)
                .in("id", profeIds);
              for (const profe of (profes ?? []) as Array<{
                id: string;
                nombre: string;
              }>) {
                nombrePorProfe.set(profe.id, profe.nombre);
              }
            }
            clasesAlumno = filasClase.map((fila) => ({
              nombre: fila.nombre,
              dia_semana: fila.dia_semana,
              ...(Array.isArray(fila.dias_semana)
                ? { dias_semana: fila.dias_semana }
                : {}),
              hora: fila.hora,
              profesionalNombre: fila.profesional_id
                ? (nombrePorProfe.get(fila.profesional_id) ?? null)
                : null,
            }));
          }
        }
      }
    } catch {
      clasesAlumno = [];
    }

    // Días con asistencia a clases (solo la fecha, sin datos sensibles).
    let diasAsistidos: string[] = [];
    try {
      const { data: asistencias, error: errorAsistencias } = await supabase
        .from("clase_asistencias")
        .select("fecha")
        .eq("negocio_id", filaNegocio.id)
        .eq("alumno_id", filaAlumno.cliente_id)
        .eq("presente", true);
      if (errorAsistencias) {
        console.error(
          "[getPortalExtraPorToken] clase_asistencias:",
          errorAsistencias.message,
        );
      } else {
        diasAsistidos = [
          ...new Set(
            ((asistencias ?? []) as Array<{ fecha: string }>).map(
              (fila) => fila.fecha,
            ),
          ),
        ].sort((a, b) => b.localeCompare(a));
      }
    } catch {
      diasAsistidos = [];
    }

    return {
      configPublica: getConfigPublica(config),
      negocioNombre: filaNegocio.nombre,
      cuenta,
      claseHoy,
      profesionalNombre,
      profesionalFotoUrl,
      mensajeVideoUrl,
      congeladoDesde,
      clasesAlumno,
      diasAsistidos,
    };
  } catch {
    return null;
  }
}

export interface TurnoPublicoToken {
  negocioNombre: string;
  profesionalNombre: string | null;
  profesionalFotoUrl: string | null;
  servicio: string;
  fecha: string;
  hora: string;
  /** Estado del turno (Ronda 10: "Tu turno" muestra "Cancelado"). */
  estado: string | null;
  direccion: string | null;
  whatsapp: string | null;
  /** Color principal del negocio (hex seguro) o null si no cargó. */
  color: string | null;
  /** URL del logo (solo http/https) o null si no cargó o es inválida. */
  logoUrl: string | null;
  /** Horarios configurados (campo seguro); ausente si el negocio no cargó. */
  horarios?: Horarios;
}

/**
 * Datos públicos de un turno validados por token + slug. Solo expone campos
 * seguros (nombre del negocio/profe, servicio, fecha/hora, estado, dirección y
 * WhatsApp del NEGOCIO). Nunca el teléfono del cliente ni notas. Un turno de
 * otro negocio o un token inválido devuelve null. Un turno cancelado SÍ se
 * devuelve (Ronda 10): "Tu turno" lo muestra como "Cancelado".
 */
export async function getTurnoPorToken(
  slug: string,
  token: string,
): Promise<TurnoPublicoToken | null> {
  try {
    const supabase = admin();
    const { data: turno, error: errorTurno } = await supabase
      .from("turnos")
      .select("negocio_id, servicio, fecha, hora, estado, profesional_id")
      .eq("acceso_token", token)
      .maybeSingle();
    if (errorTurno || !turno) return null;
    const filaTurno = turno as {
      negocio_id: string;
      servicio: string | null;
      fecha: string;
      hora: string;
      estado: string | null;
      profesional_id: string | null;
    };

    const { data: negocio, error: errorNegocio } = await supabase
      .from("negocios")
      .select("id, nombre, slug")
      .eq("id", filaTurno.negocio_id)
      .maybeSingle();
    if (errorNegocio || !negocio) return null;
    const filaNegocio = negocio as { id: string; nombre: string; slug: string };
    if (filaNegocio.slug !== slug) return null;

    let profesionalNombre: string | null = null;
    let profesionalFotoUrl: string | null = null;
    if (filaTurno.profesional_id) {
      const { data: profesional } = await supabase
        .from("profesionales")
        .select("nombre, foto_url")
        .eq("id", filaTurno.profesional_id)
        .eq("negocio_id", filaNegocio.id)
        .maybeSingle();
      const filaProfe = profesional as {
        nombre?: string;
        foto_url?: string | null;
      } | null;
      profesionalNombre = filaProfe?.nombre ?? null;
      profesionalFotoUrl = filaProfe?.foto_url ?? null;
    }

    const config = await getConfigNegocioPorId(filaNegocio.id);
    return {
      negocioNombre: filaNegocio.nombre,
      profesionalNombre,
      profesionalFotoUrl,
      servicio: filaTurno.servicio ?? "",
      fecha: filaTurno.fecha,
      hora: filaTurno.hora,
      estado: filaTurno.estado ?? null,
      direccion: config?.direccion?.trim() || null,
      whatsapp: config?.whatsapp?.trim() || null,
      color: colorSeguro(config),
      logoUrl: logoUrlSeguro(config),
      ...(config?.horarios ? { horarios: config.horarios } : {}),
    };
  } catch {
    return null;
  }
}

interface EquipoToken {
  equipoId: string;
  negocioId: string;
  negocioNombre: string;
  config: ConfigNegocio;
  estado: string;
  presupuesto: number | null;
  precioFinal: number | null;
  /** Nombre del técnico asignado (solo nombre, campo seguro). */
  tecnicoNombre: string | null;
  /** Foto del técnico asignado (solo URL, campo seguro). */
  tecnicoFotoUrl: string | null;
}

/**
 * Busca el equipo por token + orden + slug, validando todo junto. El token
 * por sí solo no alcanza: el equipo tiene que pertenecer al negocio cuyo slug
 * viene en la URL y su `numero_orden` tiene que coincidir con el de la URL.
 * Ante cualquier discrepancia devuelve null (la página muestra "no válido").
 */
async function buscarEquipoPorToken(
  slug: string,
  orden: string,
  token: string,
): Promise<EquipoToken | null> {
  try {
    const supabase = admin();
    const { data: equipo, error: errorEquipo } = await supabase
      .from("equipos")
      .select(
        "id, negocio_id, numero_orden, estado, presupuesto, precio_final, tecnico_id, tecnico_asignado",
      )
      .eq("acceso_token", token)
      .eq("numero_orden", orden)
      .maybeSingle();
    if (errorEquipo || !equipo) return null;
    const filaEquipo = equipo as {
      id: string;
      negocio_id: string;
      numero_orden: string;
      estado: string;
      presupuesto: number | null;
      precio_final: number | null;
      tecnico_id: string | null;
      tecnico_asignado: string | null;
    };
    // El orden de la URL debe ser el del equipo dueño del token.
    if (filaEquipo.numero_orden !== orden) return null;

    const { data: negocio, error: errorNegocio } = await supabase
      .from("negocios")
      .select("id, nombre, slug")
      .eq("id", filaEquipo.negocio_id)
      .maybeSingle();
    if (errorNegocio || !negocio) return null;
    const filaNegocio = negocio as { id: string; nombre: string; slug: string };
    // El negocio dueño del equipo debe tener el slug de la URL.
    if (filaNegocio.slug !== slug) return null;

    // Técnico asignado: el FK manda; si no hay, cae al legacy `tecnico_asignado`.
    let tecnicoNombre: string | null = null;
    let tecnicoFotoUrl: string | null = null;
    if (filaEquipo.tecnico_id) {
      const { data: tecnico } = await supabase
        .from("profesionales")
        .select("nombre, foto_url")
        .eq("id", filaEquipo.tecnico_id)
        .eq("negocio_id", filaNegocio.id)
        .maybeSingle();
      const filaTecnico = tecnico as {
        nombre?: string;
        foto_url?: string | null;
      } | null;
      tecnicoNombre = filaTecnico?.nombre ?? null;
      tecnicoFotoUrl = filaTecnico?.foto_url ?? null;
    } else {
      const legado = filaEquipo.tecnico_asignado?.trim() ?? "";
      tecnicoNombre = legado === "" ? null : legado;
    }

    // Config tolerante: si la columna falta, seguimiento sigue funcionando.
    const config = await getConfigNegocioPorId(filaNegocio.id);
    return {
      equipoId: filaEquipo.id,
      negocioId: filaNegocio.id,
      negocioNombre: filaNegocio.nombre,
      config: normalizarConfigNegocio(config),
      estado: filaEquipo.estado,
      presupuesto: filaEquipo.presupuesto,
      precioFinal: filaEquipo.precio_final,
      tecnicoNombre,
      tecnicoFotoUrl,
    };
  } catch {
    return null;
  }
}

/**
 * Fotos públicas del equipo (`url` + `tipo`). Solo campos seguros: nunca
 * teléfonos, notas ni ids internos. Un error degrada a lista vacía.
 */
async function getFotosPublicas(
  negocioId: string,
  equipoId: string,
): Promise<Array<{ url: string; tipo: string }>> {
  try {
    const { data, error } = await admin()
      .from("equipo_fotos")
      .select("url, tipo")
      .eq("negocio_id", negocioId)
      .eq("equipo_id", equipoId)
      .order("created_at", { ascending: true });
    if (error) {
      console.error("[getFotosPublicas]", error.message);
      return [];
    }
    return (data ?? []) as Array<{ url: string; tipo: string }>;
  } catch {
    return [];
  }
}

/**
 * Datos extra del seguimiento público (cobros + config + técnico + fotos),
 * validados por token + slug + orden. Devuelve null SOLO cuando el acceso no es
 * válido (para que la página muestre "Enlace no válido"); un error al leer
 * cobros o fotos degrada a lista vacía en vez de ocultar un enlace legítimo.
 */
export async function getDatosSeguimientoPorToken(
  slug: string,
  orden: string,
  token: string,
): Promise<{
  configPublica: ConfigNegocio | null;
  negocioNombre: string;
  estado: string;
  cobros: Array<{ monto: number }>;
  /** Nombre del técnico (solo nombre, campo seguro). */
  tecnicoNombre: string | null;
  /** Foto del técnico (solo URL, campo seguro). */
  tecnicoFotoUrl: string | null;
  /** Fotos del equipo público (solo url + tipo). */
  fotos: Array<{ url: string; tipo: string }>;
} | null> {
  const equipo = await buscarEquipoPorToken(slug, orden, token);
  if (!equipo) return null;

  try {
    const { data: cobros, error } = await admin()
      .from("cobros")
      .select("monto")
      .eq("negocio_id", equipo.negocioId)
      .eq("equipo_id", equipo.equipoId);
    if (error) {
      console.error("[getDatosSeguimientoPorToken] cobros:", error.message);
    }
    const fotos = await getFotosPublicas(equipo.negocioId, equipo.equipoId);
    return {
      configPublica: getConfigPublica(equipo.config),
      negocioNombre: equipo.negocioNombre,
      estado: equipo.estado,
      cobros: (cobros ?? []) as Array<{ monto: number }>,
      tecnicoNombre: equipo.tecnicoNombre,
      tecnicoFotoUrl: equipo.tecnicoFotoUrl,
      fotos,
    };
  } catch {
    return null;
  }
}

/** Resultado de la aprobación web del presupuesto. */
export type AprobacionResult = {
  ok: boolean;
  /** true si ya estaba aprobado (doble clic idempotente). */
  yaAprobado?: boolean;
  error?: string;
};

/**
 * Aprueba el presupuesto desde el seguimiento público. Valida token + negocio
 * + estado en el servidor; transiciona con el mapa y registra el historial.
 * Idempotente: si ya está aprobado no vuelve a escribir.
 */
export async function aprobarPresupuestoPorToken(
  slug: string,
  orden: string,
  token: string,
): Promise<AprobacionResult> {
  const equipo = await buscarEquipoPorToken(slug, orden, token);
  if (!equipo) {
    return {
      ok: false,
      error: "Este enlace ya no está disponible. Pedí uno nuevo en el taller.",
    };
  }

  const decision = decisionAprobacionCliente(equipo.estado);
  if (decision === "ya_aprobado") {
    return { ok: true, yaAprobado: true };
  }
  if (decision === "no_disponible") {
    return {
      ok: false,
      error:
        "El estado de la reparación cambió. Consultá con el taller antes de aprobar.",
    };
  }

  // La transición también se valida contra el mapa del dominio.
  if (
    !puedeTransicionar(
      equipo.estado as EstadoReparacion,
      "aprobado" as EstadoReparacion,
    )
  ) {
    return {
      ok: false,
      error:
        "El estado de la reparación cambió. Consultá con el taller antes de aprobar.",
    };
  }

  try {
    const supabase = admin();
    // El filtro por estado + select de la fila hace la aprobación idempotente
    // incluso ante dos requests concurrentes: el segundo update afecta 0 filas
    // y no se inserta historial duplicado.
    const { data: actualizado, error: errorUpdate } = await supabase
      .from("equipos")
      .update({ estado: "aprobado" })
      .eq("id", equipo.equipoId)
      .eq("negocio_id", equipo.negocioId)
      .eq("estado", "presupuesto_enviado")
      .select("id");
    if (errorUpdate) {
      console.error(
        "[aprobarPresupuestoPorToken] update:",
        errorUpdate.message,
      );
      return { ok: false, error: "No se pudo aprobar. Probá de nuevo." };
    }
    if (!actualizado || actualizado.length === 0) {
      // Otro request ya aprobó: idempotente, sin duplicar historial.
      return { ok: true, yaAprobado: true };
    }

    const { error: errorHistorial } = await supabase
      .from("reparaciones_historial")
      .insert({
        equipo_id: equipo.equipoId,
        negocio_id: equipo.negocioId,
        estado_anterior: "presupuesto_enviado",
        estado_nuevo: "aprobado",
        comentario: "Aprobado por el cliente (web)",
        usuario: "cliente",
      });
    if (errorHistorial) {
      console.error(
        "[aprobarPresupuestoPorToken] historial:",
        errorHistorial.message,
      );
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "No se pudo aprobar. Probá de nuevo." };
  }
}
