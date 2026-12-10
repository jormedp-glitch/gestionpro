// lib/server/media.ts
//
// Acceso server-only a Supabase Storage para la media del negocio (fotos y
// videos). Usa el cliente service-role porque:
// - Las escrituras a Storage se autorizan con una URL firmada generada en el
//   servidor; el cliente nunca ve la service-role key.
// - La RLS de `storage.objects` exige membresía del negocio para insert/delete;
//   la URL firmada se emite solo después de validar membresía (el caller ya
//   pasó por requireNegocio).
//
// El cliente service-role es privado (no se exporta), igual que en
// lib/server/negocio-config.ts. Este archivo es distinto de
// lib/supabase/admin.ts (que tiene un guard de exports exactos).

import "server-only";
import { createClient } from "@supabase/supabase-js";

/** Bucket público de fotos y videos del negocio. */
export const BUCKET = "negocio-media";

/** Cliente service-role (server-only). No se exporta. */
function admin() {
  return createClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.SUPABASE_SERVICE_ROLE_KEY!,
    { auth: { autoRefreshToken: false, persistSession: false } },
  );
}

/**
 * Firma una subida para el path exacto. Devuelve `{ token, path }` (el
 * `signedUrl` que también devuelve la librería se ignora: el cliente sube con
 * `uploadToSignedUrl`). Null en error (queda logueado).
 */
export async function firmarSubidaMedia(
  path: string,
): Promise<{ token: string; path: string } | null> {
  try {
    const { data, error } = await admin()
      .storage.from(BUCKET)
      .createSignedUploadUrl(path);
    if (error || !data) {
      console.error("[firmarSubidaMedia]", error?.message ?? "sin datos");
      return null;
    }
    return { token: data.token, path: data.path };
  } catch (error) {
    console.error("[firmarSubidaMedia]", error);
    return null;
  }
}

/**
 * URL pública del objeto (lectura anónima; el bucket es público). Recorta la
 * barra final del env para no duplicar `//` en el path.
 */
export function urlPublicaMedia(path: string): string {
  const base = (process.env.NEXT_PUBLIC_SUPABASE_URL ?? "").replace(/\/+$/, "");
  return `${base}/storage/v1/object/public/${BUCKET}/${path}`;
}
