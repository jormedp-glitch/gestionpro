// features/reparaciones/components/FotosEquipo.tsx
//
// Bloque "Fotos" del detalle de una reparación (client). Muestra las fotos de
// ingreso/reparado con su etiqueta y permite eliminarlas, y —mientras no se
// llegue al tope— subir una nueva con SubirArchivo + un selector de tipo. Las
// mutaciones son Server Actions (zod + membresía + negocio_id). Mobile-first y
// con los tokens/primitivas del resto de la app.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  agregarFotoEquipo,
  eliminarFotoEquipo,
  type FotoActionResult,
} from "@/features/reparaciones/actions/fotos";
import type { EquipoFoto } from "@/features/reparaciones/data/fotos";
import { SubirArchivo } from "@/features/media/components/SubirArchivo";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { toast } from "@/lib/ui/toast";

const RESULTADO_INICIAL: FotoActionResult = { ok: false };
const MAX_FOTOS = 4;

/** Alta de una foto: sube el archivo y luego la asocia a la orden. */
function FormularioAgregarFoto({
  slug,
  equipoId,
}: {
  slug: string;
  equipoId: string;
}) {
  const [url, setUrl] = useState("");
  const [tipo, setTipo] = useState<"ingreso" | "reparado">("ingreso");
  const [state, action, pending] = useActionState(
    async (prev: FotoActionResult, formData: FormData) => {
      const resultado = await agregarFotoEquipo(prev, formData);
      // Limpia la carga para la siguiente foto. Se hace al confirmar la action
      // (y no remontando por `key` o en un efecto) para que una revalidación
      // tardía no pise la selección de tipo que el usuario ya eligió.
      if (resultado.ok) {
        setUrl("");
        setTipo("ingreso");
      }
      return resultado;
    },
    RESULTADO_INICIAL,
  );
  const ultimo = useRef<FotoActionResult | null>(null);

  useEffect(() => {
    if (ultimo.current === state) return;
    ultimo.current = state;
    if (state.ok) {
      toast("Foto agregada ✓", { duration: 3000 });
    } else if (state.error) {
      toast(state.error, { duration: 4000 });
    }
  }, [state]);

  return (
    <form
      action={action}
      className="mt-3 flex flex-col gap-2 border-t border-border/60 pt-3"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="equipo_id" value={equipoId} />
      <input type="hidden" name="url" value={url} />
      <SubirArchivo
        slug={slug}
        categoria="imagen"
        valor={url}
        onCambio={setUrl}
        etiqueta="foto"
      />
      <div className="flex flex-wrap items-end gap-2">
        <div className="flex flex-col gap-1">
          <label htmlFor="foto-tipo" className="text-xs text-muted-foreground">
            Tipo
          </label>
          <select
            id="foto-tipo"
            name="tipo"
            value={tipo}
            onChange={(e) => setTipo(e.target.value as "ingreso" | "reparado")}
            className="rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <option value="ingreso">Ingreso</option>
            <option value="reparado">Reparado</option>
          </select>
        </div>
        <Button
          type="submit"
          variant="accent"
          size="sm"
          disabled={pending || !url}
          className="rounded-[10px] font-bold"
        >
          {pending ? "Agregando..." : "Agregar foto"}
        </Button>
      </div>
      {!state.ok && state.error && (
        <p role="alert" className="m-0 text-xs text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}

export function FotosEquipo({
  slug,
  equipoId,
  fotos,
}: {
  slug: string;
  equipoId: string;
  fotos: EquipoFoto[];
}) {
  const [stateEliminar, actionEliminar] = useActionState(
    eliminarFotoEquipo,
    RESULTADO_INICIAL,
  );
  const ultimoEliminar = useRef<FotoActionResult | null>(null);

  useEffect(() => {
    if (ultimoEliminar.current === stateEliminar) return;
    ultimoEliminar.current = stateEliminar;
    if (stateEliminar.ok) {
      toast("Foto eliminada ✓", { duration: 3000 });
    } else if (stateEliminar.error) {
      toast(stateEliminar.error, { duration: 4000 });
    }
  }, [stateEliminar]);

  return (
    <Card className="mb-3 p-4">
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-semibold">📷 Fotos</h2>
        <span className="text-xs text-muted-foreground">
          {fotos.length}/{MAX_FOTOS}
        </span>
      </div>

      {fotos.length === 0 ? (
        <p className="m-0 text-sm text-muted-foreground">Sin fotos cargadas.</p>
      ) : (
        <div className="grid grid-cols-2 gap-2">
          {fotos.map((foto) => (
            <div
              key={foto.id}
              className="overflow-hidden rounded-lg border border-border"
            >
              <div className="relative aspect-square bg-muted">
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img
                  src={foto.url}
                  alt={
                    foto.tipo === "reparado"
                      ? "Estado reparado"
                      : "Ingreso del equipo"
                  }
                  className="h-full w-full object-cover"
                />
                <span className="absolute top-1 left-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
                  {foto.tipo === "reparado" ? "Reparado" : "Ingreso"}
                </span>
              </div>
              <form
                action={actionEliminar}
                className="flex justify-end p-1"
                onSubmit={(e) => {
                  if (!confirm("¿Eliminar esta foto?")) e.preventDefault();
                }}
              >
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="foto_id" value={foto.id} />
                <input type="hidden" name="equipo_id" value={equipoId} />
                <button
                  type="submit"
                  aria-label="Eliminar foto"
                  className="rounded-md px-2 py-1 text-xs text-red-600 transition-colors hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-400/10"
                >
                  Eliminar
                </button>
              </form>
            </div>
          ))}
        </div>
      )}

      {fotos.length < MAX_FOTOS ? (
        <FormularioAgregarFoto slug={slug} equipoId={equipoId} />
      ) : (
        <p className="m-0 mt-3 text-xs text-muted-foreground">
          Llegaste al máximo de {MAX_FOTOS} fotos.
        </p>
      )}
    </Card>
  );
}
