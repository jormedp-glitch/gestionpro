// lib/domain/config-negocio.ts
//
// Configuración pública del negocio (Ronda 3). Vive en `negocios.config`
// (JSONB) y solo contiene datos que el negocio QUIERE mostrar al público:
// WhatsApp de contacto, alias/CBU para transferencias, titular de la cuenta,
// logo y color principal.
//
// Dominio puro y determinista: sin Next ni Supabase. La validación de entrada
// (zod) y el recorte a datos seguros viven acá para que la pantalla de
// configuración y las páginas públicas usen EXACTAMENTE las mismas reglas.

import { z } from "zod";
import { telefonoIncompleto } from "./wa";
import { normalizarHorarios, type Horarios } from "./horarios";

/** Configuración completa del negocio (persistida en `negocios.config`). */
export interface ConfigNegocio {
  /** WhatsApp de contacto del negocio (vacío = sin botón público). */
  whatsapp: string;
  /** Alias o CBU para transferencias (vacío = no se muestra). */
  alias: string;
  /** Nombre del titular de la cuenta. */
  titular: string;
  /** URL del logo (http/https). Vacío = sin logo. */
  logoUrl: string;
  /** Color principal en hex (#RRGGBB o #RGB). Vacío = color del rubro. */
  color: string;
  /** Dirección física del negocio (opcional; se usa en recordatorios). */
  direccion: string;
  /** Imagen de portada del hero público (solo URL https, opcional). */
  portadaUrl: string;
  /** Horarios de atención (Ronda 9). Ausente = comportamiento default. */
  horarios?: Horarios;
  /**
   * Interruptor "Reservas online" (Ronda 10). SIEMPRE booleano JSON real
   * (`true`/`false`), NUNCA texto: el SQL lo compara contra `'true'::jsonb`.
   * Ausente = apagado.
   */
  reservas_online?: boolean;
  /**
   * Timestamp ISO del último "visto" del contador "Reservas nuevas" (Ronda
   * 10). Ausente o inválido = nunca abrió la sección.
   */
  reservas_vistas_hasta?: string;
}

/** Configuración sin datos (negocio que nunca cargó nada). */
export const CONFIG_NEGOCIO_DEFAULT: ConfigNegocio = {
  whatsapp: "",
  alias: "",
  titular: "",
  logoUrl: "",
  color: "",
  direccion: "",
  portadaUrl: "",
};

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

/** True si el valor es un color hex válido (#RGB o #RRGGBB). */
export function esColorHex(valor: string): boolean {
  return HEX_COLOR.test(valor.trim());
}

/** True si la URL del logo es http(s) y por lo tanto segura para <img>. */
export function esUrlHttp(valor: string): boolean {
  return /^https?:\/\/\S+$/i.test(valor.trim());
}

/**
 * Esquema de entrada del formulario de configuración. Todas las reglas son
 * del lado del servidor y se reusan en la pantalla:
 * - WhatsApp: si hay valor, no puede parecer incompleto (menos de 10 dígitos).
 * - Alias/CBU: sin espacios.
 * - Color: hex válido.
 * - Logo: URL http(s).
 */
export const configNegocioSchema = z
  .object({
    whatsapp: z.string().trim().max(40).default(""),
    alias: z.string().trim().max(80).default(""),
    titular: z.string().trim().max(120).default(""),
    logoUrl: z.string().trim().max(500).default(""),
    color: z.string().trim().max(9).default(""),
    direccion: z.string().trim().max(160).default(""),
    portadaUrl: z.string().trim().max(500).default(""),
  })
  .superRefine((valor, ctx) => {
    if (valor.whatsapp && telefonoIncompleto(valor.whatsapp)) {
      ctx.addIssue({
        code: "custom",
        path: ["whatsapp"],
        message: "Revisá el WhatsApp: parece incompleto.",
      });
    }
    if (valor.alias && /\s/.test(valor.alias)) {
      ctx.addIssue({
        code: "custom",
        path: ["alias"],
        message: "El alias/CBU no puede tener espacios.",
      });
    }
    if (valor.color && !esColorHex(valor.color)) {
      ctx.addIssue({
        code: "custom",
        path: ["color"],
        message: "El color debe ser un hex válido (ej: #A78BFA).",
      });
    }
    if (valor.logoUrl && !esUrlHttp(valor.logoUrl)) {
      ctx.addIssue({
        code: "custom",
        path: ["logoUrl"],
        message: "El logo debe ser una URL http(s).",
      });
    }
    if (valor.portadaUrl && !/^https:\/\/\S+$/i.test(valor.portadaUrl)) {
      ctx.addIssue({
        code: "custom",
        path: ["portadaUrl"],
        message: "La portada debe ser una URL https.",
      });
    }
  });

/** Normaliza cualquier entrada a la forma canónica (trims, color minúscula). */
export function normalizarConfigNegocio(
  entrada: Partial<ConfigNegocio> | null | undefined,
): ConfigNegocio {
  const normalizada: ConfigNegocio = {
    whatsapp: (entrada?.whatsapp ?? "").trim(),
    alias: (entrada?.alias ?? "").trim(),
    titular: (entrada?.titular ?? "").trim(),
    logoUrl: (entrada?.logoUrl ?? "").trim(),
    color: (entrada?.color ?? "").trim().toLowerCase(),
    direccion: (entrada?.direccion ?? "").trim(),
    portadaUrl: (entrada?.portadaUrl ?? "").trim(),
  };
  // Los horarios solo se incluyen si están cargados y son válidos: sin ellos
  // la config queda igual que antes y el negocio usa el comportamiento default.
  const horarios = normalizarHorarios(entrada?.horarios);
  if (horarios) normalizada.horarios = horarios;
  // Ronda 10: solo se copian si existen (no alteran `getConfigPublica`, que
  // decide si hay algo cargado mirando las claves presentes).
  if (typeof entrada?.reservas_online === "boolean") {
    normalizada.reservas_online = entrada.reservas_online;
  }
  if (
    typeof entrada?.reservas_vistas_hasta === "string" &&
    Number.isFinite(Date.parse(entrada.reservas_vistas_hasta))
  ) {
    normalizada.reservas_vistas_hasta = entrada.reservas_vistas_hasta;
  }
  return normalizada;
}

/**
 * Normaliza SOLO las claves presentes en la entrada (patch parcial). Se usa
 * para mergear un guardado sobre la config existente sin pisar las claves que
 * ese guardado no toca (p. ej. guardar los horarios no borra WhatsApp/alias).
 */
export function normalizarConfigParcial(
  entrada: Partial<ConfigNegocio> | null | undefined,
): Partial<ConfigNegocio> {
  if (!entrada) return {};
  const parcial: Partial<ConfigNegocio> = {};
  if (entrada.whatsapp !== undefined) {
    parcial.whatsapp = String(entrada.whatsapp).trim();
  }
  if (entrada.alias !== undefined) {
    parcial.alias = String(entrada.alias).trim();
  }
  if (entrada.titular !== undefined) {
    parcial.titular = String(entrada.titular).trim();
  }
  if (entrada.logoUrl !== undefined) {
    parcial.logoUrl = String(entrada.logoUrl).trim();
  }
  if (entrada.color !== undefined) {
    parcial.color = String(entrada.color).trim().toLowerCase();
  }
  if (entrada.direccion !== undefined) {
    parcial.direccion = String(entrada.direccion).trim();
  }
  if (entrada.portadaUrl !== undefined) {
    parcial.portadaUrl = String(entrada.portadaUrl).trim();
  }
  if (entrada.horarios !== undefined) {
    const horarios = normalizarHorarios(entrada.horarios);
    if (horarios) parcial.horarios = horarios;
  }
  // Ronda 10: boolean real, nunca texto (el SQL compara contra 'true'::jsonb).
  if (typeof entrada.reservas_online === "boolean") {
    parcial.reservas_online = entrada.reservas_online;
  }
  if (
    typeof entrada.reservas_vistas_hasta === "string" &&
    Number.isFinite(Date.parse(entrada.reservas_vistas_hasta))
  ) {
    parcial.reservas_vistas_hasta = entrada.reservas_vistas_hasta;
  }
  return parcial;
}

/**
 * Datos seguros para mostrar al público. Devuelve `null` si no hay nada
 * cargado (así las pantallas ocultan el bloque en vez de mostrar vacíos).
 */
export function getConfigPublica(
  config: Partial<ConfigNegocio> | null | undefined,
): ConfigNegocio | null {
  if (!config) return null;
  const normalizada = normalizarConfigNegocio(config);
  const tieneAlgo = Object.values(normalizada).some((valor) => valor !== "");
  return tieneAlgo ? normalizada : null;
}

/** Color de marca válido o null (evita inyectar estilos no-hex). */
export function colorSeguro(
  config: Partial<ConfigNegocio> | null | undefined,
): string | null {
  const color = (config?.color ?? "").trim();
  return color && esColorHex(color) ? color : null;
}

/**
 * URL de logo segura o null: solo http(s) (mismo criterio que `colorSeguro`:
 * evita inyectar URLs no válidas en páginas públicas).
 */
export function logoUrlSeguro(
  config: Partial<ConfigNegocio> | null | undefined,
): string | null {
  const url = (config?.logoUrl ?? "").trim();
  return url && esUrlHttp(url) ? url : null;
}
