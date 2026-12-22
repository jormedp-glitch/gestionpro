// features/clases/components/GestionClases.tsx
//
// Clases grupales del gimnasio (Fase 4, client component). Recibe las clases,
// inscripciones y asistencias de hoy ya leídas en el Server Component; el alta,
// edición, activación, inscripción y lista de asistencia pasan por las Server
// Actions de features/clases/actions. La inscripción va por RPC atómica (el
// cupo nunca se sobrevende), por eso la UI confía en el resultado del server.
//
// Mobile-first: tarjetas por día, botones grandes y diálogos para cada flujo.
// Con 0 clases muestra un estado vacío; el resto del módulo no cambia.

"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import {
  actualizarClase,
  alternarActivoClase,
  crearClase,
  desinscribirAlumno,
  inscribirAlumno,
  marcarAsistencia,
  type ClaseActionResult,
} from "@/features/clases/actions/clases";
import type {
  ClaseAsistencia,
  ClaseGrupal,
  ClaseInscripcion,
} from "@/features/clases/data/clases";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import { diaDeSemana } from "@/lib/domain/agenda";
import type { Horarios } from "@/lib/domain/horarios";
import {
  DIAS_SEMANA,
  DIAS_SEMANA_CORTOS,
  ORDEN_DIAS_SEMANA,
  avisoFueraDeHorario,
  claseEsHoy,
  claseLlena,
  clasesOrdenadas,
  diasDeClase,
  etiquetaDias,
  normalizarDiasSemana,
} from "@/lib/domain/clases";
import { formatFecha, formatHora } from "@/lib/domain/formato";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { Dialog, DialogContent, DialogTitle } from "@/lib/ui/dialog";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";
import { toast } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";

const CLASE_ACTION_INICIAL = { ok: false } as ClaseActionResult;

/** Días del formulario en orden lunes..domingo con etiqueta corta y larga. */
const DIAS_FORM = ORDEN_DIAS_SEMANA.map((dia) => ({
  dia,
  corto: DIAS_SEMANA_CORTOS[dia],
  largo: DIAS_SEMANA[dia],
}));

/**
 * Clases agrupadas por día de la semana, solo con los días que tienen clases.
 * Una clase de varios días aparece en el grupo de CADA uno de sus días.
 */
function agruparPorDia(
  clases: ClaseGrupal[],
): Array<{ dia: number; etiqueta: string; clases: ClaseGrupal[] }> {
  return DIAS_SEMANA.map((etiqueta, dia) => ({
    dia,
    etiqueta,
    clases: clases
      .filter((clase) => diasDeClase(clase).includes(dia))
      .sort(
        (a, b) =>
          a.hora.localeCompare(b.hora) || a.nombre.localeCompare(b.nombre),
      ),
  })).filter((grupo) => grupo.clases.length > 0);
}

/** Alta y edición de una clase en un solo diálogo. */
function ClaseFormDialog({
  slug,
  clase,
  profesionales,
  horarios = null,
  onClose,
}: {
  slug: string;
  clase?: ClaseGrupal | null;
  profesionales: Profesional[];
  horarios?: Horarios | null;
  onClose: () => void;
}) {
  const esEdicion = Boolean(clase);
  const [state, formAction, pending] = useActionState(
    esEdicion ? actualizarClase : crearClase,
    CLASE_ACTION_INICIAL,
  );
  const manejado = useRef(false);
  // Editar una clase vieja carga su único día tildado; el alta arranca en lunes.
  const [dias, setDias] = useState<number[]>(() =>
    clase ? diasDeClase(clase) : [1],
  );
  const [hora, setHora] = useState(formatHora(clase?.hora ?? "09:00"));
  const [duracion, setDuracion] = useState(String(clase?.duracion_min ?? 60));

  function alternarDia(dia: number) {
    setDias((actuales) =>
      normalizarDiasSemana(
        actuales.includes(dia)
          ? actuales.filter((valor) => valor !== dia)
          : [...actuales, dia],
      ),
    );
  }

  const horaValida = /^([01]\d|2[0-3]):[0-5]\d$/.test(hora);
  const duracionNum = Number(duracion);
  const avisoHorario =
    horarios && horaValida && Number.isInteger(duracionNum) && duracionNum > 0
      ? avisoFueraDeHorario(dias, hora, duracionNum, horarios)
      : null;

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    toast(esEdicion ? "Clase actualizada ✓" : "Clase creada ✓", {
      duration: 3000,
    });
    onClose();
  }, [state, esEdicion, onClose]);

  const profesActivos = profesionales.filter((p) => p.activo);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[480px] p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          {esEdicion ? "Editar clase" : "+ Nueva clase"}
        </DialogTitle>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          {esEdicion && clase && (
            <input type="hidden" name="id" value={clase.id} />
          )}

          <Input
            name="nombre"
            placeholder="Nombre de la clase"
            required
            maxLength={80}
            defaultValue={clase?.nombre ?? ""}
          />
          <Input
            name="grupo"
            placeholder="Grupo (opcional)"
            maxLength={60}
            defaultValue={clase?.grupo ?? ""}
          />

          <div className="flex flex-col gap-1">
            <span className="text-xs font-medium text-muted-foreground">
              Días
            </span>
            <div className="flex flex-wrap gap-2">
              {DIAS_FORM.map(({ dia, corto, largo }) => {
                const activo = dias.includes(dia);
                return (
                  <label
                    key={dia}
                    className={cn(
                      "flex cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-sm transition-colors",
                      activo
                        ? "border-accent bg-accent/10 text-accent-ink"
                        : "border-input bg-background text-muted-foreground",
                    )}
                  >
                    <input
                      type="checkbox"
                      name="dias_semana"
                      value={dia}
                      checked={activo}
                      onChange={() => alternarDia(dia)}
                      aria-label={largo}
                      className="size-4 accent-accent"
                    />
                    {corto}
                  </label>
                );
              })}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Hora
              <Input
                type="time"
                name="hora"
                required
                value={hora}
                onChange={(e) => setHora(e.target.value)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Duración (min)
              <Input
                type="number"
                name="duracion_min"
                min={1}
                required
                value={duracion}
                onChange={(e) => setDuracion(e.target.value)}
              />
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2">
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Cupo
              <Input
                type="number"
                name="cupo"
                min={1}
                required
                defaultValue={String(clase?.cupo ?? 10)}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs text-muted-foreground">
              Profesor
              <select
                name="profesional_id"
                defaultValue={clase?.profesional_id ?? ""}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <option value="">Sin asignar</option>
                {profesActivos.map((profe) => (
                  <option key={profe.id} value={profe.id}>
                    {profe.nombre}
                  </option>
                ))}
              </select>
            </label>
          </div>

          {avisoHorario && (
            <p className="m-0 text-xs font-medium text-amber-700 dark:text-amber-400">
              {avisoHorario}
            </p>
          )}

          {!state.ok && state.error && (
            <p className="m-0 text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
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

/** Botón que activa o desactiva una clase. */
function AlternarActivoBoton({
  slug,
  clase,
}: {
  slug: string;
  clase: ClaseGrupal;
}) {
  const [state, formAction, pending] = useActionState(
    alternarActivoClase,
    CLASE_ACTION_INICIAL,
  );
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    toast(clase.activo ? "Clase desactivada" : "Clase activada", {
      duration: 3000,
    });
  }, [state, clase.activo]);

  useEffect(() => {
    if (state.error) toast(state.error, { duration: 3000 });
  }, [state.error]);

  return (
    <form action={formAction} className="contents">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={clase.id} />
      <input
        type="hidden"
        name="activo"
        value={clase.activo ? "false" : "true"}
      />
      <button
        type="submit"
        disabled={pending}
        className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
      >
        {clase.activo ? "Desactivar" : "Activar"}
      </button>
    </form>
  );
}

/** Quita a un alumno de la clase. */
function QuitarInscripto({
  slug,
  claseId,
  alumnoId,
}: {
  slug: string;
  claseId: string;
  alumnoId: string;
}) {
  const [state, formAction, pending] = useActionState(
    desinscribirAlumno,
    CLASE_ACTION_INICIAL,
  );
  const avisado = useRef<ClaseActionResult | null>(null);

  useEffect(() => {
    if (!state.error || avisado.current === state) return;
    avisado.current = state;
    toast(state.error, { duration: 3000 });
  }, [state]);

  return (
    <form action={formAction} className="contents">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="clase_id" value={claseId} />
      <input type="hidden" name="alumno_id" value={alumnoId} />
      <button
        type="submit"
        disabled={pending}
        className="cursor-pointer rounded-lg border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
      >
        Quitar
      </button>
    </form>
  );
}

/** Alta de un alumno a la clase (select de no inscriptos + Inscribir). */
function InscribirForm({
  slug,
  clase,
  disponibles,
}: {
  slug: string;
  clase: ClaseGrupal;
  disponibles: Array<{ id: string; nombre: string }>;
}) {
  const [state, formAction, pending] = useActionState(
    inscribirAlumno,
    CLASE_ACTION_INICIAL,
  );
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    toast("Alumno inscripto ✓", { duration: 3000 });
  }, [state]);

  return (
    <form action={formAction} className="mt-3 flex flex-col gap-2">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="clase_id" value={clase.id} />
      <div className="flex flex-wrap gap-2">
        <select
          name="alumno_id"
          required
          disabled={pending || disponibles.length === 0}
          defaultValue=""
          aria-label="Alumno a inscribir"
          className="min-w-0 flex-1 rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
        >
          <option value="" disabled>
            Elegí un alumno
          </option>
          {disponibles.map((alumno) => (
            <option key={alumno.id} value={alumno.id}>
              {alumno.nombre}
            </option>
          ))}
        </select>
        <Button
          type="submit"
          variant="accent"
          size="sm"
          disabled={pending || disponibles.length === 0}
          className="rounded-[10px] font-bold"
        >
          {pending ? "..." : "Inscribir"}
        </Button>
      </div>
      {state.error && (
        <p role="alert" className="m-0 text-xs text-red-600 dark:text-red-400">
          {state.error}
        </p>
      )}
    </form>
  );
}

/** Panel de inscriptos de una clase. */
function InscriptosDialog({
  slug,
  clase,
  inscripciones,
  alumnos,
  onClose,
}: {
  slug: string;
  clase: ClaseGrupal;
  inscripciones: ClaseInscripcion[];
  alumnos: Array<{ id: string; nombre: string }>;
  onClose: () => void;
}) {
  const nombrePorId = new Map(alumnos.map((a) => [a.id, a.nombre]));
  const deLaClase = inscripciones.filter((i) => i.clase_id === clase.id);
  const inscriptos = deLaClase.map((i) => ({
    id: i.alumno_id,
    nombre: nombrePorId.get(i.alumno_id) ?? "Alumno",
  }));
  const yaInscriptos = new Set(deLaClase.map((i) => i.alumno_id));
  const disponibles = alumnos.filter((a) => !yaInscriptos.has(a.id));
  const llena = claseLlena(clase.cupo, inscriptos.length);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-[520px] overflow-y-auto p-6">
        <DialogTitle className="font-serif text-[1.3rem]">
          Inscriptos · {clase.nombre}
        </DialogTitle>
        <p className="m-0 text-xs text-muted-foreground">
          {inscriptos.length}/{clase.cupo} lugares ocupados
        </p>

        {inscriptos.length === 0 ? (
          <p className="m-0 text-sm text-neutral-600">
            Todavía no hay alumnos inscriptos.
          </p>
        ) : (
          <div className="divide-y divide-border/60 rounded-xl border border-border/60">
            {inscriptos.map((alumno) => (
              <div
                key={alumno.id}
                className="flex items-center justify-between gap-3 px-3 py-2 text-sm"
              >
                <span className="min-w-0 truncate">{alumno.nombre}</span>
                <QuitarInscripto
                  slug={slug}
                  claseId={clase.id}
                  alumnoId={alumno.id}
                />
              </div>
            ))}
          </div>
        )}

        {llena ? (
          <p className="m-0 text-sm font-medium text-amber-700 dark:text-amber-400">
            La clase está llena.
          </p>
        ) : disponibles.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">
            Todos los alumnos ya están inscriptos.
          </p>
        ) : (
          <InscribirForm slug={slug} clase={clase} disponibles={disponibles} />
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="rounded-[10px]"
          >
            Cerrar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Un inscripto con su checkbox "Presente" (upsert por fecha). */
function AsistenciaToggle({
  slug,
  claseId,
  alumnoId,
  nombre,
  fecha,
  presente,
}: {
  slug: string;
  claseId: string;
  alumnoId: string;
  nombre: string;
  fecha: string;
  presente: boolean;
}) {
  const [state, formAction, pending] = useActionState(
    marcarAsistencia,
    CLASE_ACTION_INICIAL,
  );
  const formRef = useRef<HTMLFormElement>(null);

  return (
    <form
      ref={formRef}
      action={formAction}
      className="flex items-center justify-between gap-3 border-b border-border/60 py-2 last:border-b-0"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="clase_id" value={claseId} />
      <input type="hidden" name="alumno_id" value={alumnoId} />
      <input type="hidden" name="fecha" value={fecha} />
      <input
        type="hidden"
        name="presente"
        value={presente ? "false" : "true"}
      />
      <label className="flex cursor-pointer items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={presente}
          disabled={pending}
          onChange={() => formRef.current?.requestSubmit()}
          className="size-4"
        />
        {nombre}
      </label>
      {state.error ? (
        <span role="alert" className="text-xs text-red-600 dark:text-red-400">
          {state.error}
        </span>
      ) : (
        <span
          className={cn(
            "text-xs",
            presente
              ? "text-emerald-700 dark:text-emerald-400"
              : "text-muted-foreground",
          )}
        >
          {presente ? "Presente" : "Ausente"}
        </span>
      )}
    </form>
  );
}

/** Pasar lista de la clase de hoy. */
function PasarListaDialog({
  slug,
  clase,
  inscripciones,
  asistenciasHoy,
  alumnos,
  hoy,
  onClose,
}: {
  slug: string;
  clase: ClaseGrupal;
  inscripciones: ClaseInscripcion[];
  asistenciasHoy: ClaseAsistencia[];
  alumnos: Array<{ id: string; nombre: string }>;
  hoy: string;
  onClose: () => void;
}) {
  const nombrePorId = new Map(alumnos.map((a) => [a.id, a.nombre]));
  const inscriptos = inscripciones.filter((i) => i.clase_id === clase.id);
  const presentes = new Set(
    asistenciasHoy
      .filter((a) => a.clase_id === clase.id && a.presente)
      .map((a) => a.alumno_id),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-[520px] overflow-y-auto p-6">
        <DialogTitle className="font-serif text-[1.3rem]">
          Pasar lista · {clase.nombre}
        </DialogTitle>
        <p className="m-0 text-xs text-muted-foreground">
          {etiquetaDias(diasDeClase(clase))} {formatHora(clase.hora)} ·{" "}
          {formatFecha(hoy)}
        </p>

        {inscriptos.length === 0 ? (
          <p className="m-0 text-sm text-neutral-600">
            No hay alumnos inscriptos para pasar lista.
          </p>
        ) : (
          <div className="rounded-xl border border-border/60 px-3">
            {inscriptos.map((inscripto) => (
              <AsistenciaToggle
                key={inscripto.alumno_id}
                slug={slug}
                claseId={clase.id}
                alumnoId={inscripto.alumno_id}
                nombre={nombrePorId.get(inscripto.alumno_id) ?? "Alumno"}
                fecha={hoy}
                presente={presentes.has(inscripto.alumno_id)}
              />
            ))}
          </div>
        )}

        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            onClick={onClose}
            className="rounded-[10px]"
          >
            Cerrar
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

export function GestionClases({
  slug,
  clases,
  inscripciones,
  asistenciasHoy,
  alumnos,
  profesionales,
  hoy,
  horarios = null,
}: {
  slug: string;
  clases: ClaseGrupal[];
  inscripciones: ClaseInscripcion[];
  asistenciasHoy: ClaseAsistencia[];
  alumnos: Array<{ id: string; nombre: string }>;
  profesionales: Profesional[];
  hoy: string;
  /** Horarios de atención (Ronda 9): aviso si la clase cae fuera del día. */
  horarios?: Horarios | null;
}) {
  const [filtroProfe, setFiltroProfe] = useState("todos");
  const [nuevaClase, setNuevaClase] = useState(false);
  const [editando, setEditando] = useState<ClaseGrupal | null>(null);
  const [inscriptosDe, setInscriptosDe] = useState<ClaseGrupal | null>(null);
  const [pasandoLista, setPasandoLista] = useState<ClaseGrupal | null>(null);

  const diaHoy = diaDeSemana(hoy);
  const nombrePorProfe = new Map(profesionales.map((p) => [p.id, p.nombre]));
  const inscriptosPorClase = new Map<string, number>();
  for (const inscripcion of inscripciones) {
    inscriptosPorClase.set(
      inscripcion.clase_id,
      (inscriptosPorClase.get(inscripcion.clase_id) ?? 0) + 1,
    );
  }

  const mostrarFiltroProfe = profesionales.length >= 1;
  const clasesFiltradas =
    filtroProfe === "todos"
      ? clasesOrdenadas(clases)
      : clasesOrdenadas(clases).filter(
          (clase) => clase.profesional_id === filtroProfe,
        );
  const grupos = agruparPorDia(clasesFiltradas);

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 font-serif text-[1.6rem]">🧘 Clases</h1>
          <p className="m-0 text-sm text-muted-foreground">
            Armá tus clases semanales, inscribí alumnos y pasá lista.
          </p>
        </div>
        <Button
          variant="accent"
          onClick={() => setNuevaClase(true)}
          className="rounded-[10px] font-bold"
        >
          + Nueva clase
        </Button>
      </div>

      {mostrarFiltroProfe && (
        <div className="mb-4 flex flex-wrap gap-2">
          <select
            value={filtroProfe}
            onChange={(e) => setFiltroProfe(e.target.value)}
            aria-label="Filtrar por profe"
            className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
          >
            <option value="todos">Todos los profes</option>
            {profesionales.map((profe) => (
              <option key={profe.id} value={profe.id}>
                {profe.nombre}
              </option>
            ))}
          </select>
        </div>
      )}

      {clases.length === 0 ? (
        <EmptyState
          title="Sin clases todavía"
          description="Creá tu primera clase grupal y asignale día, hora y profe."
          action={
            <Button variant="accent" onClick={() => setNuevaClase(true)}>
              + Nueva clase
            </Button>
          }
        />
      ) : grupos.length === 0 ? (
        <EmptyState
          title="Sin clases de ese profe"
          description="Probá con otro profe o cambiá el filtro."
        />
      ) : (
        <div className="space-y-5">
          {grupos.map((grupo) => (
            <div key={grupo.dia}>
              <h2 className="m-0 mb-2 font-serif text-[1.15rem]">
                {grupo.etiqueta}
              </h2>
              <div className="space-y-2">
                {grupo.clases.map((clase) => {
                  const inscriptos = inscriptosPorClase.get(clase.id) ?? 0;
                  const profeNombre = clase.profesional_id
                    ? (nombrePorProfe.get(clase.profesional_id) ?? null)
                    : null;
                  const dias = diasDeClase(clase);
                  // "Pasar lista" solo en el grupo del día de hoy y si la clase
                  // se dicta hoy y está activa (desactivarla lo oculta).
                  const esHoy = grupo.dia === diaHoy && claseEsHoy(clase, hoy);
                  const puedePasarLista = clase.activo && esHoy;
                  // Aviso (no bloqueante): días de la clase fuera del horario
                  // de atención configurado para ESE día.
                  const avisoHorario = avisoFueraDeHorario(
                    dias,
                    clase.hora,
                    clase.duracion_min,
                    horarios,
                  );
                  return (
                    <Card key={clase.id} className="p-4">
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="font-medium">{clase.nombre}</span>
                            {clase.grupo && (
                              <span className="text-xs text-muted-foreground">
                                🏷️ {clase.grupo}
                              </span>
                            )}
                            <Badge
                              className={cn(
                                "border-transparent",
                                clase.activo
                                  ? "bg-emerald-400/15 text-emerald-700 dark:text-emerald-400"
                                  : "bg-muted text-muted-foreground",
                              )}
                            >
                              {clase.activo ? "Activa" : "Inactiva"}
                            </Badge>
                          </div>
                          {avisoHorario && (
                            <p className="m-0 mt-1 text-xs font-medium text-amber-700 dark:text-amber-400">
                              {avisoHorario}
                            </p>
                          )}
                          <p className="m-0 mt-1 text-sm text-muted-foreground">
                            {etiquetaDias(dias)} · {formatHora(clase.hora)} ·{" "}
                            {clase.duracion_min} min ·{" "}
                            <span
                              className={cn(
                                "font-medium",
                                claseLlena(clase.cupo, inscriptos)
                                  ? "text-red-600 dark:text-red-400"
                                  : "text-foreground",
                              )}
                            >
                              {inscriptos}/{clase.cupo}
                            </span>
                            {profeNombre ? ` · 🧑‍🏫 ${profeNombre}` : ""}
                          </p>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                        <button
                          type="button"
                          onClick={() => setEditando(clase)}
                          className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
                        >
                          ✏️ Editar
                        </button>
                        <AlternarActivoBoton slug={slug} clase={clase} />
                        <button
                          type="button"
                          onClick={() => setInscriptosDe(clase)}
                          className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
                        >
                          👥 Inscriptos
                        </button>
                        {puedePasarLista && (
                          <button
                            type="button"
                            onClick={() => setPasandoLista(clase)}
                            className="cursor-pointer rounded-lg border border-accent/30 bg-accent/10 px-2.5 py-1 text-xs font-medium text-accent-ink"
                          >
                            ✅ Pasar lista
                          </button>
                        )}
                      </div>
                    </Card>
                  );
                })}
              </div>
            </div>
          ))}
        </div>
      )}

      {nuevaClase && (
        <ClaseFormDialog
          slug={slug}
          profesionales={profesionales}
          horarios={horarios}
          onClose={() => setNuevaClase(false)}
        />
      )}

      {editando && (
        <ClaseFormDialog
          slug={slug}
          clase={editando}
          profesionales={profesionales}
          horarios={horarios}
          onClose={() => setEditando(null)}
        />
      )}

      {inscriptosDe && (
        <InscriptosDialog
          slug={slug}
          clase={inscriptosDe}
          inscripciones={inscripciones}
          alumnos={alumnos}
          onClose={() => setInscriptosDe(null)}
        />
      )}

      {pasandoLista && (
        <PasarListaDialog
          slug={slug}
          clase={pasandoLista}
          inscripciones={inscripciones}
          asistenciasHoy={asistenciasHoy}
          alumnos={alumnos}
          hoy={hoy}
          onClose={() => setPasandoLista(null)}
        />
      )}
    </div>
  );
}
