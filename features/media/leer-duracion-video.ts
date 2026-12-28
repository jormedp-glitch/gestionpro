// features/media/leer-duracion-video.ts
//
// Util de navegador: lee la duración (en segundos) de un video local usando sus
// metadatos, sin subir el archivo. Si no se puede leer (error, formato no
// soportado o timeout) devuelve null para no bloquear la subida.

const TIMEOUT_MS = 5000;

export function leerDuracionVideo(file: File): Promise<number | null> {
  return new Promise((resolve) => {
    if (
      typeof document === "undefined" ||
      typeof URL.createObjectURL !== "function"
    ) {
      resolve(null);
      return;
    }

    const url = URL.createObjectURL(file);
    const video = document.createElement("video");
    let terminado = false;

    const finalizar = (duracion: number | null) => {
      if (terminado) return;
      terminado = true;
      clearTimeout(temporizador);
      video.removeAttribute("src");
      URL.revokeObjectURL(url);
      resolve(duracion);
    };

    const temporizador = setTimeout(() => finalizar(null), TIMEOUT_MS);
    video.preload = "metadata";
    video.muted = true;
    video.onloadedmetadata = () => {
      const duracion = video.duration;
      finalizar(Number.isFinite(duracion) && duracion > 0 ? duracion : null);
    };
    video.onerror = () => finalizar(null);
    video.src = url;
  });
}
