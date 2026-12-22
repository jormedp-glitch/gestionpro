// features/puestos/components/PuestosConfig.tsx
//
// Puestos del negocio (solo owner y solo peluquería): sillas, lavatorios y
// otros recursos físicos. Mobile-first y consistente con EquipoConfig: una
// columna, labels visibles y textos en español rioplatense. El listado permite
// editar y activar/desactivar, pero NUNCA borrar (el borrado rompería turnos
// que los referencien). Las escrituras pasan por las Server Actions de
// features/puestos (zod + requireNegocio + requireOwner + revalidatePath).

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  actualizarPuesto,
  alternarActivoPuesto,
  crearPuesto,
  type PuestoActionResult,
} from "@/features/puestos/actions/puestos";
import type { Puesto } from "@/features/puestos/data/puestos";
import { etiquetaTipoPuesto, TIPOS_PUESTO } from "@/lib/domain/puestos";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { Input } from "@/lib/ui/input";
import { toast } from "@/lib/ui/toast";

const RESULTADO_INICIAL: PuestoActionResult = { ok: false };

const CLASE_SELECT =
  "flex h-9 w-full rounded-md border border-input bg-background px-3 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";

/** Opciones de tipo de puesto reutilizables en alta y edición. */
function OpcionesTipo() {
  return (
    <>
      {TIPOS_PUESTO.map((tipo) => (
        <option key={tipo} value={tipo}>
          {etiquetaTipoPuesto(tipo)}
        </option>
      ))}
    </>
  );
}

/** Formulario de edición de un puesto (se cierra al guardar). */
function FormularioEditar({
  slug,
  puesto,
  onCerrar,
}: {
  slug: string;
  puesto: Puesto;
  onCerrar: () => void;
}) {
  const [state, action, pending] = useActionState(
    actualizarPuesto,
    RESULTADO_INICIAL,
  );
  const ultimo = useRef<PuestoActionResult | null>(null);

  useEffect(() => {
    if (ultimo.current === state) return;
    ultimo.current = state;
    if (state.ok) {
      toast("Puesto actualizado ✓", { duration: 3000 });
      onCerrar();
    } else if (state.error) {
      toast(state.error, { duration: 4000 });
    }
  }, [state, onCerrar]);

  return (
    <form action={action} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={puesto.id} />
      <Input
        name="nombre"
        aria-label="Nombre"
        placeholder="Nombre del puesto"
        defaultValue={puesto.nombre}
        required
      />
      <select
        name="tipo"
        aria-label="Tipo de puesto"
        defaultValue={puesto.tipo}
        className={CLASE_SELECT}
      >
        <OpcionesTipo />
      </select>
      <div className="flex justify-end gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={onCerrar}
          disabled={pending}
          className="rounded-[10px]"
        >
          Cancelar
        </Button>
        <Button
          type="submit"
          variant="accent"
          size="sm"
          disabled={pending}
          className="rounded-[10px] font-bold"
        >
          {pending ? "Guardando..." : "Guardar puesto"}
        </Button>
      </div>
    </form>
  );
}

/** Una fila del puesto: nombre, tipo, estado, editar y activar/desactivar. */
function FilaPuesto({ slug, puesto }: { slug: string; puesto: Puesto }) {
  const [editando, setEditando] = useState(false);
  const [stateToggle, actionToggle, pendingToggle] = useActionState(
    alternarActivoPuesto,
    RESULTADO_INICIAL,
  );

  const ultimoToggle = useRef<PuestoActionResult | null>(null);
  useEffect(() => {
    if (ultimoToggle.current === stateToggle) return;
    ultimoToggle.current = stateToggle;
    if (stateToggle.ok) {
      toast(puesto.activo ? "Puesto desactivado ✓" : "Puesto activado ✓", {
        duration: 3000,
      });
    } else if (stateToggle.error) {
      toast(stateToggle.error, { duration: 4000 });
    }
  }, [stateToggle, puesto.activo]);

  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium">{puesto.nombre}</span>
            <Badge variant="outline">{etiquetaTipoPuesto(puesto.tipo)}</Badge>
            <Badge variant={puesto.activo ? "accent" : "secondary"}>
              {puesto.activo ? "Activo" : "Inactivo"}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEditando((valor) => !valor)}
            title="Editar puesto"
            aria-label={`Editar puesto ${puesto.nombre}`}
            className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
          >
            ✏️ Editar
          </button>
          <form action={actionToggle}>
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={puesto.id} />
            <input
              type="hidden"
              name="activo"
              value={puesto.activo ? "false" : "true"}
            />
            <button
              type="submit"
              disabled={pendingToggle}
              className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs disabled:opacity-50"
            >
              {puesto.activo ? "Desactivar" : "Activar"}
            </button>
          </form>
        </div>
      </div>

      {editando && (
        <FormularioEditar
          slug={slug}
          puesto={puesto}
          onCerrar={() => setEditando(false)}
        />
      )}
    </div>
  );
}

/** Formulario de alta de un puesto (nombre + tipo). */
function FormularioAgregar({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(
    crearPuesto,
    RESULTADO_INICIAL,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const ultimo = useRef<PuestoActionResult | null>(null);

  useEffect(() => {
    if (ultimo.current === state) return;
    ultimo.current = state;
    if (state.ok) {
      formRef.current?.reset();
      toast("Puesto agregado ✓", { duration: 3000 });
    } else if (state.error) {
      toast(state.error, { duration: 4000 });
    }
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <div className="flex flex-col gap-1">
        <label
          htmlFor="puesto-nombre"
          className="text-xs font-medium text-muted-foreground"
        >
          Nombre
        </label>
        <Input
          id="puesto-nombre"
          name="nombre"
          placeholder="Ej: Silla 1, Lavatorio 2"
          required
        />
      </div>
      <div className="flex flex-col gap-1">
        <label
          htmlFor="puesto-tipo"
          className="text-xs font-medium text-muted-foreground"
        >
          Tipo
        </label>
        <select
          id="puesto-tipo"
          name="tipo"
          defaultValue="silla"
          className={CLASE_SELECT}
        >
          <OpcionesTipo />
        </select>
      </div>

      {!state.ok && state.error && (
        <p role="alert" className="m-0 text-sm text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}

      <div className="flex justify-end">
        <Button
          type="submit"
          variant="accent"
          disabled={pending}
          className="rounded-[10px] font-bold"
        >
          {pending ? "Agregando..." : "Agregar puesto"}
        </Button>
      </div>
    </form>
  );
}

export function PuestosConfig({
  slug,
  puestos,
}: {
  slug: string;
  puestos: Puesto[];
}) {
  return (
    <div className="mx-auto max-w-2xl px-4 pb-8">
      <h2 className="mb-1 font-serif text-[1.3rem]">🪑 Puestos</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Sillas y lavatorios que se reservan en los turnos. No se eliminan: se
        desactivan para no romper turnos existentes.
      </p>

      <Card className="overflow-hidden p-0">
        {puestos.length === 0 ? (
          <p className="m-0 px-4 py-6 text-sm text-muted-foreground">
            Todavía no agregaste puestos.
          </p>
        ) : (
          <div className="divide-y divide-border/60">
            {puestos.map((puesto) => (
              <FilaPuesto key={puesto.id} slug={slug} puesto={puesto} />
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4 p-4 sm:p-6">
        {/* Se remonta al crecer la lista (tras agregar): limpia los campos
            controlados sin setState dentro de un efecto. */}
        <FormularioAgregar key={puestos.length} slug={slug} />
      </Card>
    </div>
  );
}
