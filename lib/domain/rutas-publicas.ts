// lib/domain/rutas-publicas.ts
//
// Decisión PURA de ruta pública del gate optimista (proxy.ts): sin sesión solo
// pasan /login, el seguimiento público, el portal del alumno, el turno público
// (link de WhatsApp, Fase 2) y los favicons por negocio (branding). El
// enforcement real vive en el DAL + RLS (fase 1) y, en el portal y el turno, en
// los helpers server-only/RPC que validan token + slug + negocio (R15).

/**
 * Ruta pública de reservas de un negocio (sin origin): `/[slug]/reservar`.
 * Única fuente para el link que se copia/comparte desde Configuración.
 */
export function rutaReservasPublica(slug: string): string {
  return `/${slug}/reservar`;
}

/**
 * true si `pathname` debe ser alcanzable SIN sesión:
 *  - `/login` (login);
 *  - `/[slug]/seguimiento/[orden]` (token por query, D-11);
 *  - `/[slug]/portal/[token]` (token = capacidad, AD-2/R13);
 *  - `/[slug]/turno/[token]` (token = capacidad, link de WhatsApp, Fase 2);
 *  - `/[slug]/reservar` (reserva online pública, Ronda 10; sin token: la
 *    página y sus server actions validan el interruptor y el negocio);
 *  - `/.../icon` (favicon público por negocio, discovery #197).
 *
 * Requiere el segmento del token (length >= 3): `/[slug]/turno` a secas NO es
 * público; sin token no hay capacidad que mostrar.
 */
export function esRutaPublica(pathname: string): boolean {
  const segments = pathname.split("/").filter(Boolean);
  return (
    pathname === "/login" ||
    (segments.length === 2 && segments[1] === "reservar") ||
    (segments.length >= 3 &&
      (segments[1] === "seguimiento" ||
        segments[1] === "portal" ||
        segments[1] === "turno")) ||
    (segments.length >= 2 && segments[segments.length - 1] === "icon")
  );
}
