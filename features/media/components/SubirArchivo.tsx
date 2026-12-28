// features/media/components/SubirArchivo.tsx
//
// Componente cliente para subir una foto o un video del negocio desde el
// formulario. Flujo: valida MIME/tamaño en el cliente → (video) lee la duración
// de los metadatos y la valida → (si es imagen) comprime a WebP → pide una URL
// firmada al Server Action → sube el archivo con `uploadToSignedUrl` del
// cliente de Supabase → avisa la URL pública con `onCambio`.
//
// No reemplaza el input de URL: convive como alternativa. Mobile-first y con
// los mismos tokens que Button/Card del resto de la app.

"use client";

import { useId, useState, type ChangeEvent } from "react";
import { crearUrlSubida } from "@/features/media/actions/subida";
import { comprimirImagen } from "@/features/media/comprimir-imagen";
import { leerDuracionVideo } from "@/features/media/leer-duracion-video";
import {
  MIME_IMAGEN,
  MIME_VIDEO,
  validarDuracionVideo,
  validarMedia,
  type CategoriaMedia,
} from "@/lib/domain/media";
import { supabase } from "@/lib/supabase/client";
import { buttonVariants } from "@/lib/ui/button";
import { cn } from "@/lib/ui/utils";

const BUCKET = "negocio-media";

const ACEPTA: Record<CategoriaMedia, string> = {
  imagen: MIME_IMAGEN.join(","),
  video: MIME_VIDEO.join(","),
};

export function SubirArchivo({
  slug,
  categoria,
  valor,
  onCambio,
  etiqueta,
  id,
}: {
  slug: string;
  categoria: CategoriaMedia;
  valor: string;
  onCambio: (url: string) => void;
  etiqueta?: string;
  id?: string;
}) {
  const idGenerado = useId();
  const inputId = id ?? `subir-${idGenerado}`;
  const [subiendo, setSubiendo] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const nombre = etiqueta ?? (categoria === "imagen" ? "foto" : "video");

  async function alElegir(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // Permitir volver a elegir el mismo archivo después de un error.
    event.target.value = "";
    if (!file) return;

    setError(null);
    const validacionOriginal = validarMedia(categoria, file.type, file.size);
    if (!validacionOriginal.ok) {
      setError(validacionOriginal.error);
      return;
    }

    setSubiendo(true);
    try {
      if (categoria === "video") {
        const duracion = await leerDuracionVideo(file);
        const validacionDuracion = validarDuracionVideo(duracion);
        if (!validacionDuracion.ok) {
          setError(validacionDuracion.error);
          return;
        }
      }

      let archivo: File = file;
      if (categoria === "imagen") {
        const comprimido = await comprimirImagen(file);
        archivo = new File([comprimido], file.name, {
          type: comprimido.type || file.type,
        });
        const validacionComprimido = validarMedia(
          categoria,
          archivo.type,
          archivo.size,
        );
        if (!validacionComprimido.ok) {
          setError(validacionComprimido.error);
          return;
        }
      }

      const formData = new FormData();
      formData.set("slug", slug);
      formData.set("categoria", categoria);
      formData.set("mime", archivo.type);
      formData.set("bytes", String(archivo.size));

      const firmado = await crearUrlSubida(null, formData);
      if (!firmado.ok) {
        setError(firmado.error);
        return;
      }

      const { error: errorSubida } = await supabase.storage
        .from(BUCKET)
        .uploadToSignedUrl(firmado.path, firmado.token, archivo, {
          contentType: archivo.type,
          upsert: false,
        });
      if (errorSubida) {
        setError("No se pudo subir el archivo. Probá de nuevo.");
        return;
      }

      onCambio(firmado.urlPublica);
    } catch {
      setError("No se pudo subir el archivo. Probá de nuevo.");
    } finally {
      setSubiendo(false);
    }
  }

  return (
    <div className="flex flex-col gap-1.5">
      <input
        id={inputId}
        type="file"
        accept={ACEPTA[categoria]}
        onChange={alElegir}
        disabled={subiendo}
        className="sr-only"
      />
      <div className="flex items-center gap-2">
        <label
          htmlFor={inputId}
          className={cn(
            buttonVariants({ variant: "outline", size: "sm" }),
            "cursor-pointer rounded-[10px]",
            subiendo && "pointer-events-none opacity-50",
          )}
        >
          {subiendo ? "Subiendo…" : `Subir ${nombre}`}
        </label>
        {valor &&
          (categoria === "imagen" ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              src={valor}
              alt={nombre}
              className="h-10 w-10 rounded-md border border-border object-cover"
            />
          ) : (
            <video
              src={valor}
              muted
              playsInline
              preload="metadata"
              className="h-10 w-16 rounded-md border border-border object-cover"
            />
          ))}
      </div>
      {error && (
        <p className="m-0 text-xs text-red-600 dark:text-red-400">{error}</p>
      )}
    </div>
  );
}
