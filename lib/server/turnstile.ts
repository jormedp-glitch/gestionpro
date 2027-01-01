// lib/server/turnstile.ts
//
// Verificación anti-robot con Cloudflare Turnstile (Ronda 12). Solo servidor.
//
// Modo desactivado (deploy seguro aunque las claves se carguen después):
// si falta NEXT_PUBLIC_TURNSTILE_SITE_KEY o TURNSTILE_SECRET_KEY, la página no
// muestra el widget y acá se deja pasar sin llamar a Cloudflare (se avisa una
// vez por proceso con console.warn).
//
// Modo activo: se valida el token contra siteverify con el secret y la IP
// confiable del pedido (remoteip). Cualquier falla (token ausente, rechazo,
// error de red) devuelve ok:false y el caller rechaza la reserva.

const URL_SITEVERIFY =
  "https://challenges.cloudflare.com/turnstile/v0/siteverify";

/** Mensaje único que ve el cliente cuando no se pudo verificar (sin detalles). */
export const MENSAJE_TURNSTILE =
  "No pudimos verificar que sos una persona. Recargá la página y probá de nuevo.";

let avisoDesactivadoEmitido = false;

/** Solo tests: vuelve a permitir el console.warn del modo desactivado. */
export function reiniciarAvisoTurnstileParaTests(): void {
  avisoDesactivadoEmitido = false;
}

export interface ConfigTurnstile {
  /** true solo si están las dos claves (site key y secret). */
  activo: boolean;
  siteKey: string | null;
  secret: string | null;
}

/** Lee la configuración de Turnstile desde el entorno (sin cachear). */
export function configTurnstile(): ConfigTurnstile {
  const siteKey = process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || "";
  const secret = process.env.TURNSTILE_SECRET_KEY?.trim() || "";
  return {
    activo: Boolean(siteKey && secret),
    siteKey: siteKey || null,
    secret: secret || null,
  };
}

export type ResultadoTurnstile =
  { ok: true } | { ok: false; motivo: "sin_token" | "rechazado" | "error_red" };

/**
 * Verifica el token de Turnstile. `ip` es la IP confiable del pedido (se omite
 * `remoteip` si es null/undefined o "desconocida"). Nunca loguea el token.
 */
export async function verificarTurnstile(
  token: string | null | undefined,
  ip: string | null | undefined,
): Promise<ResultadoTurnstile> {
  const config = configTurnstile();
  if (!config.activo || !config.secret) {
    if (!avisoDesactivadoEmitido) {
      avisoDesactivadoEmitido = true;
      console.warn(
        "[turnstile] Modo desactivado: faltan NEXT_PUBLIC_TURNSTILE_SITE_KEY o TURNSTILE_SECRET_KEY.",
      );
    }
    return { ok: true };
  }

  const respuesta = typeof token === "string" ? token.trim() : "";
  if (!respuesta) return { ok: false, motivo: "sin_token" };

  const cuerpo: Record<string, string> = {
    secret: config.secret,
    response: respuesta,
  };
  const ipLimpia = ip?.trim();
  if (ipLimpia && ipLimpia !== "desconocida") cuerpo.remoteip = ipLimpia;

  try {
    const res = await fetch(URL_SITEVERIFY, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(cuerpo),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      console.error("[turnstile] siteverify HTTP:", res.status);
      return { ok: false, motivo: "error_red" };
    }
    const datos = (await res.json()) as {
      success?: boolean;
      "error-codes"?: string[];
    };
    if (datos.success === true) return { ok: true };
    console.error(
      "[turnstile] rechazado:",
      Array.isArray(datos["error-codes"])
        ? datos["error-codes"].join(",")
        : "sin_codigo",
    );
    return { ok: false, motivo: "rechazado" };
  } catch (error) {
    console.error("[turnstile]", error);
    return { ok: false, motivo: "error_red" };
  }
}
