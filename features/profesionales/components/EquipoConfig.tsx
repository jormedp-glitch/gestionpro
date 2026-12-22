// features/profesionales/components/EquipoConfig.tsx
//
// Equipo del negocio (solo owner). Mobile-first y consistente con
// ConfigNegocio: una columna, labels visibles y textos en español rioplatense.
// El listado permite renombrar y activar/desactivar, pero NUNCA borrar (el
// borrado rompería asignaciones existentes). Las escrituras pasan por las
// Server Actions de features/profesionales (zod + requireNegocio + requireOwner
// + revalidatePath).

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  actualizarProfesional,
  alternarActivoProfesional,
  crearProfesional,
  type ProfesionalActionResult,
} from "@/features/profesionales/actions/profesionales";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import { SubirArchivo } from "@/features/media/components/SubirArchivo";
import { etiquetaRolPorRubro } from "@/lib/domain/profesionales";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { Input } from "@/lib/ui/input";
import { toast } from "@/lib/ui/toast";

const RESULTADO_INICIAL: ProfesionalActionResult = { ok: false };

/** Formulario de edición de un integrante (se cierra al guardar). */
function FormularioEditar({
  slug,
  profesional,
  onCerrar,
}: {
  slug: string;
  profesional: Profesional;
  onCerrar: () => void;
}) {
  const [state, action, pending] = useActionState(
    actualizarProfesional,
    RESULTADO_INICIAL,
  );
  const ultimo = useRef<ProfesionalActionResult | null>(null);
  const [fotoUrl, setFotoUrl] = useState(profesional.foto_url ?? "");

  useEffect(() => {
    if (ultimo.current === state) return;
    ultimo.current = state;
    if (state.ok) {
      toast("Integrante actualizado ✓", { duration: 3000 });
      onCerrar();
    } else if (state.error) {
      toast(state.error, { duration: 4000 });
    }
  }, [state, onCerrar]);

  return (
    <form action={action} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={profesional.id} />
      <Input
        name="nombre"
        aria-label="Nombre"
        placeholder="Nombre y apellido"
        defaultValue={profesional.nombre}
        required
      />
      <Input
        name="foto_url"
        aria-label="Foto (URL)"
        placeholder="Foto (URL, opcional) https://..."
        value={fotoUrl}
        onChange={(e) => setFotoUrl(e.target.value)}
      />
      <SubirArchivo
        slug={slug}
        categoria="imagen"
        valor={fotoUrl}
        onCambio={setFotoUrl}
        etiqueta="foto"
      />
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
          {pending ? "Guardando..." : "Guardar integrante"}
        </Button>
      </div>
    </form>
  );
}

/** Una fila del equipo: nombre, estado, renombrar y activar/desactivar. */
function FilaProfesional({
  slug,
  profesional,
}: {
  slug: string;
  profesional: Profesional;
}) {
  const [editando, setEditando] = useState(false);
  const [stateToggle, actionToggle, pendingToggle] = useActionState(
    alternarActivoProfesional,
    RESULTADO_INICIAL,
  );

  const ultimoToggle = useRef<ProfesionalActionResult | null>(null);
  useEffect(() => {
    if (ultimoToggle.current === stateToggle) return;
    ultimoToggle.current = stateToggle;
    if (stateToggle.ok) {
      toast(
        profesional.activo
          ? "Integrante desactivado ✓"
          : "Integrante activado ✓",
        { duration: 3000 },
      );
    } else if (stateToggle.error) {
      toast(stateToggle.error, { duration: 4000 });
    }
  }, [stateToggle, profesional.activo]);

  return (
    <div className="px-4 py-3">
      <div className="flex items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="truncate font-medium">{profesional.nombre}</span>
            <Badge variant={profesional.activo ? "accent" : "secondary"}>
              {profesional.activo ? "Activo" : "Inactivo"}
            </Badge>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-1.5">
          <button
            type="button"
            onClick={() => setEditando((valor) => !valor)}
            title="Editar nombre"
            aria-label={`Editar nombre de ${profesional.nombre}`}
            className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
          >
            ✏️ Editar
          </button>
          <form action={actionToggle}>
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="id" value={profesional.id} />
            <input
              type="hidden"
              name="activo"
              value={profesional.activo ? "false" : "true"}
            />
            <button
              type="submit"
              disabled={pendingToggle}
              className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs disabled:opacity-50"
            >
              {profesional.activo ? "Desactivar" : "Activar"}
            </button>
          </form>
        </div>
      </div>

      {editando && (
        <FormularioEditar
          slug={slug}
          profesional={profesional}
          onCerrar={() => setEditando(false)}
        />
      )}
    </div>
  );
}

/** Formulario de alta de un integrante (nombre + foto). */
function FormularioAgregar({ slug }: { slug: string }) {
  const [state, action, pending] = useActionState(
    crearProfesional,
    RESULTADO_INICIAL,
  );
  const formRef = useRef<HTMLFormElement>(null);
  const [fotoUrl, setFotoUrl] = useState("");
  const ultimo = useRef<ProfesionalActionResult | null>(null);

  useEffect(() => {
    if (ultimo.current === state) return;
    ultimo.current = state;
    if (state.ok) {
      formRef.current?.reset();
      toast("Integrante agregado ✓", { duration: 3000 });
    } else if (state.error) {
      toast(state.error, { duration: 4000 });
    }
  }, [state]);

  return (
    <form ref={formRef} action={action} className="flex flex-col gap-3">
      <input type="hidden" name="slug" value={slug} />
      <div className="flex flex-col gap-1">
        <label
          htmlFor="equipo-nombre"
          className="text-xs font-medium text-muted-foreground"
        >
          Nombre
        </label>
        <Input
          id="equipo-nombre"
          name="nombre"
          placeholder="Nombre y apellido"
          required
        />
      </div>
      <div className="flex flex-col gap-1">
        <label
          htmlFor="equipo-foto"
          className="text-xs font-medium text-muted-foreground"
        >
          Foto (URL, opcional)
        </label>
        <Input
          id="equipo-foto"
          name="foto_url"
          placeholder="https://..."
          value={fotoUrl}
          onChange={(e) => setFotoUrl(e.target.value)}
        />
        <SubirArchivo
          slug={slug}
          categoria="imagen"
          valor={fotoUrl}
          onCambio={setFotoUrl}
          etiqueta="foto"
        />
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
          {pending ? "Agregando..." : "Agregar al equipo"}
        </Button>
      </div>
    </form>
  );
}

export function EquipoConfig({
  slug,
  rubro,
  profesionales,
}: {
  slug: string;
  rubro: string;
  profesionales: Profesional[];
}) {
  const rol = etiquetaRolPorRubro(rubro);

  return (
    <div className="mx-auto max-w-2xl px-4 pb-8">
      <h2 className="mb-1 font-serif text-[1.3rem]">👥 Equipo · {rol}</h2>
      <p className="mb-4 text-sm text-muted-foreground">
        Asigná turnos y reparaciones a cada integrante. No se eliminan: se
        desactivan para no romper asignaciones.
      </p>

      <Card className="overflow-hidden p-0">
        {profesionales.length === 0 ? (
          <p className="m-0 px-4 py-6 text-sm text-muted-foreground">
            Todavía no agregaste a nadie del equipo.
          </p>
        ) : (
          <div className="divide-y divide-border/60">
            {profesionales.map((profesional) => (
              <FilaProfesional
                key={profesional.id}
                slug={slug}
                profesional={profesional}
              />
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-4 p-4 sm:p-6">
        {/* Se remonta al crecer el equipo (tras agregar): limpia los campos
            controlados sin setState dentro de un efecto. */}
        <FormularioAgregar key={profesionales.length} slug={slug} />
      </Card>
    </div>
  );
}
