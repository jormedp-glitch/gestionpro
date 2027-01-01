// lib/server/ip-cliente.ts
//
// IP confiable del cliente para los límites por IP de las páginas públicas de
// reservas (Ronda 11). Solo se confían cabeceras que el hosting (Vercel) agrega
// y no reenvía del cliente: `x-real-ip` y `x-vercel-forwarded-for`. NUNCA se
// usa el primer valor de `x-forwarded-for` (lo puede escribir el cliente).
// Si no hay una IP válida (net.isIP) devuelve IP_DESCONOCIDA.

import { headers } from "next/headers";
import { isIP } from "node:net";

export const IP_DESCONOCIDA = "desconocida";

/**
 * Toma la primera IP válida de un valor de cabecera (admite lista separada por
 * comas, p. ej. `x-vercel-forwarded-for`). Devuelve null si no hay IP válida.
 */
export function primeraIpValida(
  valor: string | null | undefined,
): string | null {
  if (!valor) return null;
  const primera = valor.split(",")[0]?.trim() ?? "";
  return primera && isIP(primera) ? primera : null;
}

/** IP del pedido actual o IP_DESCONOCIDA si no se pudo resolver. */
export async function ipDelPedido(): Promise<string> {
  try {
    const cabeceras = await headers();
    const candidatas = [
      cabeceras.get("x-real-ip"),
      cabeceras.get("x-vercel-forwarded-for"),
    ];
    for (const cruda of candidatas) {
      const ip = primeraIpValida(cruda);
      if (ip) return ip;
    }
  } catch {
    // Runtime sin headers (tests, scripts): se trata como IP desconocida.
  }
  return IP_DESCONOCIDA;
}
