// features/servicios/components/ServiciosCatalogo.tsx
//
// Catálogo de servicios editable y mobile-first (peluquería y taller): cards
// con precio y duración, alta/edición en un Dialog y baja con confirmación.
// Sin tablas: pensado para usarse con el pulgar desde el celular. Las
// escrituras pasan por las Server Actions de features/servicios (zod +
// requireNegocio + revalidatePath).

"use client";

import { useEffect, useRef, useState, useActionState } from "react";
import {
  actualizarServicio,
  crearServicio,
  eliminarServicio,
  type ServicioActionResult,
} from "@/features/servicios/actions/servicios";
import type { Servicio } from "@/features/servicios/data/servicios";
import { formatARS } from "@/lib/domain/formato";
import { etiquetaTipoPuesto } from "@/lib/domain/puestos";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/lib/ui/dialog";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";

const CLASE_SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

/** Formulario de alta/edición de un servicio. */
function ServicioModal({
  slug,
  servicio,
  mostrarPuesto,
  onClose,
  onToast,
}: {
  slug: string;
  servicio?: Servicio;
  mostrarPuesto: boolean;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const editando = servicio != null;
  const [stateCrear, actionCrear, pendingCrear] = useActionState(
    crearServicio,
    { ok: false } as ServicioActionResult,
  );
  const [stateEditar, actionEditar, pendingEditar] = useActionState(
    actualizarServicio,
    { ok: false } as ServicioActionResult,
  );
  const state = editando ? stateEditar : stateCrear;
  const formAction = editando ? actionEditar : actionCrear;
  const pending = editando ? pendingEditar : pendingCrear;
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast(editando ? "Servicio actualizado ✓" : "Servicio agregado ✓");
    onClose();
  }, [state, editando, onToast, onClose]);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-w-[440px] p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          {editando ? "✏️ Editar servicio" : "＋ Nuevo servicio"}
        </DialogTitle>
        <DialogDescription>
          Precio y duración son valores de referencia: al cobrar podés
          ajustarlos.
        </DialogDescription>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          {servicio && (
            <input type="hidden" name="servicio_id" value={servicio.id} />
          )}
          <Input
            name="nombre"
            placeholder="Nombre del servicio"
            aria-label="Nombre del servicio"
            required
            defaultValue={servicio?.nombre ?? ""}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              type="number"
              inputMode="decimal"
              name="precio"
              placeholder="Precio $"
              aria-label="Precio"
              min={0}
              required
              defaultValue={servicio?.precio ?? ""}
            />
            <Input
              type="number"
              name="duracion_min"
              placeholder="Duración (min)"
              aria-label="Duración en minutos"
              min={1}
              required
              defaultValue={servicio?.duracion_min ?? ""}
            />
          </div>
          {mostrarPuesto && (
            <div className="flex flex-col gap-1">
              <label
                htmlFor="servicio-puesto"
                className="text-xs font-medium text-muted-foreground"
              >
                Necesita
              </label>
              <select
                id="servicio-puesto"
                name="puesto_tipo"
                defaultValue={servicio?.puesto_tipo ?? ""}
                className={CLASE_SELECT}
              >
                <option value="">Ninguno</option>
                <option value="silla">Silla</option>
                <option value="lavatorio">Lavatorio</option>
                <option value="otro">Otro</option>
              </select>
            </div>
          )}
          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
            <input type="hidden" name="activo" value="false" />
            <input
              type="checkbox"
              name="activo"
              value="on"
              defaultChecked={servicio?.activo ?? true}
              className="h-4 w-4 accent-accent"
            />
            Servicio activo
          </label>

          {!state.ok && state.error && (
            <p
              role="alert"
              className="m-0 text-sm text-red-600 dark:text-red-400"
            >
              {state.error}
            </p>
          )}

          <div className="mt-4 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={pending}
              className="rounded-[10px]"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="accent"
              disabled={pending}
              className="rounded-[10px] font-bold"
            >
              {pending ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

/** Botón de baja con confirmación. */
function EliminarServicioBoton({
  slug,
  servicio,
  onToast,
}: {
  slug: string;
  servicio: Servicio;
  onToast: (msg: string) => void;
}) {
  const [state, formAction, pending] = useActionState(eliminarServicio, {
    ok: false,
  } as ServicioActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast("Servicio eliminado ✓");
  }, [state, onToast]);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (!window.confirm(`¿Eliminar "${servicio.nombre}"?`)) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="servicio_id" value={servicio.id} />
      <button
        type="submit"
        disabled={pending}
        title="Eliminar servicio"
        aria-label={`Eliminar servicio ${servicio.nombre}`}
        className="cursor-pointer rounded-lg border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
      >
        🗑️
      </button>
    </form>
  );
}

export function ServiciosCatalogo({
  slug,
  servicios,
  onToast,
  mostrarPuesto = false,
}: {
  slug: string;
  servicios: Servicio[];
  onToast: (msg: string) => void;
  mostrarPuesto?: boolean;
}) {
  const [modal, setModal] = useState<null | { servicio?: Servicio }>(null);

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <div>
          <h2 className="m-0 font-serif text-[1.3rem]">🧾 Servicios</h2>
          <p className="m-0 text-sm text-muted-foreground">
            Precio y duración de referencia para turnos y cobros.
          </p>
        </div>
        <Button
          variant="accent"
          onClick={() => setModal({})}
          className="rounded-[10px] font-bold"
        >
          + Servicio
        </Button>
      </div>

      <Card className="overflow-hidden p-0">
        {servicios.length === 0 ? (
          <EmptyState
            title="Sin servicios todavía"
            description="Agregá tu primer servicio con su precio y duración."
            action={
              <Button variant="accent" onClick={() => setModal({})}>
                + Servicio
              </Button>
            }
          />
        ) : (
          <div className="divide-y divide-border/60">
            {servicios.map((servicio) => (
              <div
                key={servicio.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="truncate font-medium">
                      {servicio.nombre}
                    </span>
                    {!servicio.activo && (
                      <Badge variant="secondary">Inactivo</Badge>
                    )}
                  </div>
                  <p className="m-0 text-sm text-muted-foreground">
                    {formatARS(servicio.precio)} · {servicio.duracion_min} min
                    {mostrarPuesto && servicio.puesto_tipo
                      ? ` · ${etiquetaTipoPuesto(servicio.puesto_tipo)}`
                      : ""}
                  </p>
                </div>
                <div className="flex shrink-0 gap-1.5">
                  <button
                    type="button"
                    onClick={() => setModal({ servicio })}
                    title="Editar servicio"
                    aria-label={`Editar servicio ${servicio.nombre}`}
                    className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
                  >
                    ✏️
                  </button>
                  <EliminarServicioBoton
                    slug={slug}
                    servicio={servicio}
                    onToast={onToast}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      {modal && (
        <ServicioModal
          slug={slug}
          servicio={modal.servicio}
          mostrarPuesto={mostrarPuesto}
          onClose={() => setModal(null)}
          onToast={onToast}
        />
      )}
    </div>
  );
}
