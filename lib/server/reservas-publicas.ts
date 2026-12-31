// lib/server/reservas-publicas.ts
//
// Datos públicos de la página /[slug]/reservar (Ronda 10). Server-only:
// usa el cliente service-role (la página no tiene sesión) y valida el
// interruptor `negocios.config.reservas_online` + rubro antes de exponer
// nada. Solo devuelve datos públicos del negocio (nombre, color, dirección,
// WhatsApp), catálogo de servicios activos y profesionales activos si el rubro
// pide elegir profesional. NUNCA datos de clientes.

import "server-only";
import { createClient } from "@supabase/supabase-js";
import {
  colorSeguro,
  logoUrlSeguro,
  normalizarConfigNegocio,
  type ConfigNegocio,
} from "@/lib/domain/config-negocio";
import {
  DIAS_MAXIMOS_RESERVA,
  configReservas,
  fechaHoraTucuman,
  reservasOnlineActivas,
  type ConfigReservasRubro,
} from "@/lib/domain/reservas";
import { leerHorariosDeConfig, type Horarios } from "@/lib/domain/horarios";
import { sumarDias } from "@/lib/domain/agenda";

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export interface ServicioReservaPublica {
  id: string;
  nombre: string;
  /** `servicios.duracion_min` es nullable: NULL => 60 min. */
  duracion_min: number | null;
  precio: number;
  puesto_tipo: "silla" | "lavatorio" | "otro" | null;
}

export interface ProfesionalReservaPublica {
  id: string;
  nombre: string;
  foto_url: string | null;
}

export interface PaginaReservas {
  negocioNombre: string;
  color: string | null;
  /** URL del logo (solo http/https) o null si no cargó o es inválida. */
  logoUrl: string | null;
  direccion: string | null;
  whatsapp: string | null;
  config: ConfigReservasRubro;
  /** Horarios de atención configurados (para explicar días cerrados). */
  horarios: Horarios | null;
  servicios: ServicioReservaPublica[];
  profesionales: ProfesionalReservaPublica[];
  /** Fecha mínima y máxima para elegir (hora de Tucumán, hoy..hoy+30). */
  fechaMin: string;
  fechaMax: string;
}

/**
 * Resuelve la página pública de reservas de un negocio. Devuelve null SOLO
 * cuando es un "no disponible" de negocio: no existe, el rubro no tiene
 * reservas online, el interruptor está apagado o hay 0 servicios activos.
 * Los errores de query (permisos, red, schema) se loguean y se propagan: NO
 * se disfrazan de "Este negocio todavía no recibe reservas online".
 */
export async function getPaginaReservas(
  slug: string,
): Promise<PaginaReservas | null> {
  const supabase = admin();
  const { data: negocio, error: errorNegocio } = await supabase
    .from("negocios")
    .select("id, nombre, slug, rubro, config")
    .eq("slug", slug)
    .maybeSingle();
  if (errorNegocio) {
    console.error("[reservas-publicas] negocios:", errorNegocio.message);
    throw new Error("No se pudo cargar la página de reservas.");
  }
  if (!negocio) return null;

  const fila = negocio as {
    id: string;
    nombre: string;
    slug: string;
    rubro: string;
    config?: unknown;
  };
  const config = configReservas(fila.rubro);
  if (!config) return null;

  const crudo =
    fila.config && typeof fila.config === "object" ? fila.config : {};
  if (!reservasOnlineActivas(crudo)) return null;

  const [serviciosRes, profesionalesRes] = await Promise.all([
    supabase
      .from("servicios")
      .select("id, nombre, duracion_min, precio, puesto_tipo")
      .eq("negocio_id", fila.id)
      .eq("activo", true)
      .order("orden")
      .order("nombre"),
    config.pideProfesional
      ? supabase
          .from("profesionales")
          .select("id, nombre, foto_url")
          .eq("negocio_id", fila.id)
          .eq("activo", true)
          .order("nombre")
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (serviciosRes.error) {
    console.error("[reservas-publicas] servicios:", serviciosRes.error.message);
    throw new Error("No se pudieron cargar los servicios para reservar.");
  }
  if (profesionalesRes.error) {
    console.error(
      "[reservas-publicas] profesionales:",
      profesionalesRes.error.message,
    );
    throw new Error("No se pudieron cargar los profesionales para reservar.");
  }

  const servicios = (
    (serviciosRes.data ?? []) as Array<{
      id: string;
      nombre: string;
      duracion_min: number | null;
      precio: number | null;
      puesto_tipo: string | null;
    }>
  ).map((s) => ({
    id: s.id,
    nombre: s.nombre,
    duracion_min:
      s.duracion_min === null || s.duracion_min === undefined
        ? null
        : Number(s.duracion_min),
    precio: Number(s.precio ?? 0),
    puesto_tipo:
      s.puesto_tipo === "silla" ||
      s.puesto_tipo === "lavatorio" ||
      s.puesto_tipo === "otro"
        ? (s.puesto_tipo as "silla" | "lavatorio" | "otro")
        : null,
  }));
  if (servicios.length === 0) return null;

  const profesionales = (
    (profesionalesRes.data ?? []) as Array<{
      id: string;
      nombre: string;
      foto_url: string | null;
    }>
  ).map((p) => ({
    id: p.id,
    nombre: p.nombre,
    foto_url: p.foto_url ?? null,
  }));

  const configPublica = normalizarConfigNegocio(
    crudo as Partial<ConfigNegocio>,
  );
  const hoy = fechaHoraTucuman(new Date()).fecha;

  return {
    negocioNombre: fila.nombre,
    color: colorSeguro(configPublica),
    logoUrl: logoUrlSeguro(configPublica),
    direccion: configPublica.direccion.trim() || null,
    whatsapp: configPublica.whatsapp.trim() || null,
    config,
    horarios: leerHorariosDeConfig(crudo),
    servicios,
    profesionales,
    fechaMin: hoy,
    fechaMax: sumarDias(hoy, DIAS_MAXIMOS_RESERVA),
  };
}
