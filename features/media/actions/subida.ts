// features/media/actions/subida.ts
//
// Server Action que prepara una subida de media (fotos/videos) del negocio.
// Orden: slug → requireNegocio (sesión + membresía) → validar categoría/MIME/
// tamaño → firmar la subida con service-role. El cliente sube después el
// archivo con `uploadToSignedUrl` usando el token devuelto, así la service-role
// key nunca sale del servidor.
//
// El tamaño que llega del cliente (`bytes`) es una declaración: se valida acá
// para rechazar rápido lo obviamente inválido, pero la barrera final es el
// límite de 20 MB del bucket.

"use server";

import {
  extensionDesdeMime,
  rutaMedia,
  validarMedia,
  type CategoriaMedia,
} from "@/lib/domain/media";
import { firmarSubidaMedia, urlPublicaMedia } from "@/lib/server/media";
import { requireNegocio } from "@/lib/server/negocio";

export type SubidaResult =
  | { ok: true; path: string; token: string; urlPublica: string }
  | { ok: false; error: string };

export async function crearUrlSubida(
  _prev: SubidaResult | null,
  formData: FormData,
): Promise<SubidaResult> {
  const slug = String(formData.get("slug") ?? "").trim();
  if (!slug) return { ok: false, error: "Datos inválidos." };

  const negocio = await requireNegocio(slug);

  const categoriaRaw = String(formData.get("categoria") ?? "").trim();
  if (categoriaRaw !== "imagen" && categoriaRaw !== "video") {
    return { ok: false, error: "Categoría de archivo inválida." };
  }
  const categoria: CategoriaMedia = categoriaRaw;

  const mime = String(formData.get("mime") ?? "").trim();
  const bytes = Number(formData.get("bytes"));

  const validacion = validarMedia(categoria, mime, bytes);
  if (!validacion.ok) return { ok: false, error: validacion.error };

  const ext = extensionDesdeMime(mime);
  if (!ext) return { ok: false, error: "Formato de archivo no soportado." };

  const id = crypto.randomUUID();
  const path = rutaMedia(negocio.id, id, ext);

  const firmado = await firmarSubidaMedia(path);
  if (!firmado) {
    return {
      ok: false,
      error: "No se pudo preparar la subida. Probá de nuevo.",
    };
  }

  return {
    ok: true,
    path,
    token: firmado.token,
    urlPublica: urlPublicaMedia(path),
  };
}
