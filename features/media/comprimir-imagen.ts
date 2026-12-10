// features/media/comprimir-imagen.ts
//
// Util de navegador: comprime una imagen en el cliente antes de subirla,
// redimensionando al lado máximo y exportando WebP. Si el navegador no soporta
// la compresión (o el blob sale vacío) devuelve el archivo original, nunca
// falla la subida por esto. Solo se importa desde componentes "use client".

import { calcularLadoReducido } from "@/lib/domain/media";

const CALIDAD_WEBP = 0.82;

type Contexto2D = {
  drawImage: (
    imagen: ImageBitmap,
    dx: number,
    dy: number,
    ancho: number,
    alto: number,
  ) => void;
};

/**
 * Comprime `file` como WebP con el lado mayor en `maxLado` (por defecto 1280).
 * Devuelve el original si algo falla o si el resultado queda vacío.
 */
export async function comprimirImagen(
  file: File,
  maxLado = 1280,
): Promise<Blob> {
  let bitmap: ImageBitmap | null = null;
  try {
    bitmap = await createImageBitmap(file);
    const { ancho, alto } = calcularLadoReducido(
      bitmap.width,
      bitmap.height,
      maxLado,
    );
    if (ancho <= 0 || alto <= 0) return file;

    const usaOffscreen = typeof OffscreenCanvas !== "undefined";
    const lienzo = usaOffscreen
      ? new OffscreenCanvas(ancho, alto)
      : crearLienzoHtml(ancho, alto);

    const contexto = (
      lienzo as unknown as {
        getContext(tipo: "2d"): Contexto2D | null;
      }
    ).getContext("2d");
    if (!contexto) return file;

    contexto.drawImage(bitmap, 0, 0, ancho, alto);

    const blob = usaOffscreen
      ? await (lienzo as OffscreenCanvas).convertToBlob({
          type: "image/webp",
          quality: CALIDAD_WEBP,
        })
      : await blobDeCanvasHtml(lienzo as HTMLCanvasElement);

    return blob && blob.size > 0 ? blob : file;
  } catch {
    return file;
  } finally {
    bitmap?.close();
  }
}

function crearLienzoHtml(ancho: number, alto: number): HTMLCanvasElement {
  const lienzo = document.createElement("canvas");
  lienzo.width = ancho;
  lienzo.height = alto;
  return lienzo;
}

function blobDeCanvasHtml(lienzo: HTMLCanvasElement): Promise<Blob | null> {
  return new Promise((resolve) => {
    lienzo.toBlob((blob) => resolve(blob), "image/webp", CALIDAD_WEBP);
  });
}
