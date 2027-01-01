// features/reservas/actions/rate-limit.ts
//
// Límites de intentos por IP de las páginas públicas de reservas (Ronda 11).
// Viven en la base (tabla public.rate_limite + RPC rate_limite_consumir en
// docs/ronda11-sql.md), así funcionan entre ejecuciones e instancias distintas
// de Vercel. La ventana es fija y alineada al reloj (ver el SQL).
//
// Cada operación tiene su ventana y su tope (constantes ajustables abajo). La
// clave es operación + IP (más el slug en crear y disponibilidad, que son
// operaciones atadas al negocio). En cancelar y en la página del turno NO se
// incluye el slug: lo controla el cliente (campo oculto / URL) y no define el
// objetivo del RPC, así que incluirlo permitiría evadir el límite rotándolo.
// Si la IP no se pudo resolver se usa 'desconocida' con un tope más estricto
// (todas esas requests comparten la misma clave por operación).
//
// Ante una falla del RPC cada llamador decide: crear reserva rechaza
// (fail-closed); disponibilidad, cancelación y "Tu turno" dejan pasar y el
// error queda registrado en el log (fail-open).

import { createHash } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import { IP_DESCONOCIDA } from "@/lib/server/ip-cliente";

/**
 * Sal fija para la huella de la IP (Ronda 12). Se puede sobreescribir con la
 * variable de entorno opcional RATE_LIMIT_SALT; si no está definida se usa
 * este texto fijo del código. La IP nunca se guarda en texto plano.
 */
export const SAL_RATE_LIMIT_POR_DEFECTO = "gestionpro:rate-limit:v1";

export type OperacionLimite = "crear" | "disponibilidad" | "cancelar" | "turno";

export interface ConfigLimite {
  /** Ventana en segundos. */
  ventanaSeg: number;
  /** Máximo de intentos por IP conocida dentro de la ventana. */
  max: number;
  /** Máximo cuando la IP no se pudo resolver (más estricto). */
  maxDesconocida: number;
}

/** Topes por operación (ajustables acá; el SQL recibe ventana y tope). */
export const LIMITES_RESERVA: Record<OperacionLimite, ConfigLimite> = {
  crear: { ventanaSeg: 10 * 60, max: 10, maxDesconocida: 3 },
  disponibilidad: { ventanaSeg: 60, max: 60, maxDesconocida: 20 },
  cancelar: { ventanaSeg: 10 * 60, max: 10, maxDesconocida: 3 },
  turno: { ventanaSeg: 10 * 60, max: 30, maxDesconocida: 10 },
};

/** Mensaje único al superar el límite (sin revelar datos de otros). */
export const MENSAJE_DEMASIADOS_INTENTOS =
  "Hiciste muchos intentos seguidos. Esperá unos minutos y volvé a probar.";

function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

export type ResultadoLimite =
  { permitido: true } | { permitido: false; motivo: "tope" | "error" };

/**
 * Clave estable: operación + huella de la IP y, cuando la operación está
 * atada al negocio, el slug (`null`/vacío = sin slug). La IP nunca viaja en
 * texto plano: se guarda su huella (sha256 con sal, 16 hex).
 */
export function claveLimite(
  operacion: OperacionLimite,
  slug: string | null,
  ip: string,
): string {
  const huella = huellaIp(ip);
  const slugLimpio = (slug ?? "").trim().slice(0, 120);
  return slugLimpio
    ? `reserva:${operacion}:${slugLimpio}:${huella}`
    : `reserva:${operacion}:${huella}`;
}

export function esIpDesconocida(ip: string): boolean {
  const limpia = ip.trim();
  return limpia === "" || limpia === IP_DESCONOCIDA;
}

/**
 * Huella corta de la IP para la clave del rate limit: sha256(sal:ip) en hex,
 * truncado a 16 caracteres. La IP desconocida queda como 'desconocida'.
 */
export function huellaIp(ip: string): string {
  if (esIpDesconocida(ip)) return IP_DESCONOCIDA;
  const sal = process.env.RATE_LIMIT_SALT?.trim() || SAL_RATE_LIMIT_POR_DEFECTO;
  return createHash("sha256")
    .update(`${sal}:${ip.trim()}`)
    .digest("hex")
    .slice(0, 16);
}

/**
 * Registra un intento y dice si entra en el tope. `permitido: false` con
 * `motivo: "tope"` es límite superado; con `motivo: "error"` es falla del RPC
 * (el llamador decide fail-open o fail-closed).
 */
export async function consumirLimiteReserva(
  operacion: OperacionLimite,
  slug: string | null,
  ip: string,
): Promise<ResultadoLimite> {
  const config = LIMITES_RESERVA[operacion];
  const max = esIpDesconocida(ip) ? config.maxDesconocida : config.max;
  const clave = claveLimite(operacion, slug, ip);
  try {
    const supabase = admin();
    const { data, error } = await supabase.rpc("rate_limite_consumir", {
      p_clave: clave,
      p_ventana_seg: config.ventanaSeg,
      p_max: max,
    });
    if (error) {
      console.error("[rate-limit] rpc:", error.message);
      return { permitido: false, motivo: "error" };
    }
    return data === true
      ? { permitido: true }
      : { permitido: false, motivo: "tope" };
  } catch (error) {
    console.error("[rate-limit]", error);
    return { permitido: false, motivo: "error" };
  }
}
