// lib/domain/media.ts
//
// Reglas puras de la media del negocio (fotos y videos): tipos MIME
// permitidos, límites de tamaño por categoría, extensión y ruta del objeto en
// Supabase Storage, y el cálculo del lado reducido para comprimir imágenes.
//
// Dominio puro y determinista: sin Next, sin Supabase, sin navegador. Lo usan
// el Server Action de subida (servidor) y el componente de subida (cliente)
// con EXACTAMENTE las mismas reglas.

export const LIMITE_IMAGEN_MB = 5;
export const LIMITE_VIDEO_MB = 20;
export const LIMITE_VIDEO_SEG = 60;

export const MIME_IMAGEN = ["image/jpeg", "image/png", "image/webp"] as const;
export const MIME_VIDEO = ["video/mp4", "video/quicktime"] as const;

export type CategoriaMedia = "imagen" | "video";

export type ResultadoValidacion = { ok: true } | { ok: false; error: string };

/** Mapa MIME → extensión del archivo. */
const EXTENSION_POR_MIME: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
  "video/mp4": "mp4",
  "video/quicktime": "mov",
};

function normalizarMime(mime: string): string {
  return mime.trim().toLowerCase();
}

/** True si el MIME es una imagen permitida. */
export function esMimeImagen(mime: string): boolean {
  return (MIME_IMAGEN as readonly string[]).includes(normalizarMime(mime));
}

/** True si el MIME es un video permitido. */
export function esMimeVideo(mime: string): boolean {
  return (MIME_VIDEO as readonly string[]).includes(normalizarMime(mime));
}

/** Extensión del archivo para un MIME permitido; null si no se soporta. */
export function extensionDesdeMime(mime: string): string | null {
  return EXTENSION_POR_MIME[normalizarMime(mime)] ?? null;
}

/**
 * Valida la duración de un video en segundos. Una duración no legible
 * (null, undefined, NaN, infinita o <= 0) no bloquea la subida.
 */
export function validarDuracionVideo(
  duracionSegundos: number | null | undefined,
): ResultadoValidacion {
  if (
    duracionSegundos === null ||
    duracionSegundos === undefined ||
    !Number.isFinite(duracionSegundos) ||
    duracionSegundos <= 0
  ) {
    return { ok: true };
  }
  if (duracionSegundos > LIMITE_VIDEO_SEG) {
    return {
      ok: false,
      error: `El video dura más de ${LIMITE_VIDEO_SEG} segundos. Recortalo o elegí uno más corto.`,
    };
  }
  return { ok: true };
}

/**
 * Valida el MIME, el tamaño y (opcionalmente) la duración de un archivo contra
 * su categoría. Los mensajes de error son para mostrar al usuario (español
 * rioplatense).
 */
export function validarMedia(
  categoria: CategoriaMedia,
  mime: string,
  bytes: number,
  duracionSegundos?: number | null,
): ResultadoValidacion {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return { ok: false, error: "El archivo está vacío o es inválido." };
  }

  if (categoria === "imagen") {
    if (!esMimeImagen(mime)) {
      return {
        ok: false,
        error: "Formato de imagen no permitido. Usá JPG, PNG o WebP.",
      };
    }
    if (bytes > LIMITE_IMAGEN_MB * 1024 * 1024) {
      return {
        ok: false,
        error: `La foto pesa más de ${LIMITE_IMAGEN_MB} MB. Probá con una más liviana.`,
      };
    }
    return { ok: true };
  }

  if (!esMimeVideo(mime)) {
    return {
      ok: false,
      error: "Formato de video no permitido. Usá MP4 o MOV.",
    };
  }
  if (bytes > LIMITE_VIDEO_MB * 1024 * 1024) {
    return {
      ok: false,
      error: `El video pesa más de ${LIMITE_VIDEO_MB} MB. Probá con uno más liviano.`,
    };
  }
  return validarDuracionVideo(duracionSegundos);
}

/**
 * Calcula el tamaño reducido manteniendo la proporción: el lado mayor queda en
 * `maxLado` como máximo. Nunca agranda. Con lados no positivos devuelve 0/0.
 */
export function calcularLadoReducido(
  ancho: number,
  alto: number,
  maxLado = 1280,
): { ancho: number; alto: number } {
  if (ancho <= 0 || alto <= 0 || maxLado <= 0) {
    return { ancho: 0, alto: 0 };
  }

  const mayor = Math.max(ancho, alto);
  if (mayor <= maxLado) {
    return { ancho: Math.round(ancho), alto: Math.round(alto) };
  }

  const factor = maxLado / mayor;
  return {
    ancho: Math.max(1, Math.round(ancho * factor)),
    alto: Math.max(1, Math.round(alto * factor)),
  };
}

/**
 * Ruta del objeto en el bucket: `{negocio_id}/{id}.{ext}`. El primer segmento
 * es el `negocio_id`, que las policies de Storage validan contra la membresía.
 */
export function rutaMedia(negocioId: string, id: string, ext: string): string {
  return `${negocioId}/${id}.${ext}`;
}
