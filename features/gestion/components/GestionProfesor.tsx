// features/gestion/components/GestionProfesor.tsx
//
// Módulo único de gestión del profesor/gimnasio: alumnos con cuota, vence y
// estado, cobro de la cuota EN el contexto del alumno (sin pestaña "Cobros")
// y entrenamientos (rutinas + biblioteca) como sección interna. Un solo
// acceso desde la navegación; el cobro nunca obliga a salir del módulo.

"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { RutinasGym } from "@/features/gym/components/RutinasGym";
import { BibliotecaEjercicios } from "@/features/gym/components/BibliotecaEjercicios";
import { AlumnoModal } from "@/features/gym/components/AlumnoModal";
import {
  CopiarLinkPortalBoton,
  EliminarAlumnoBoton,
  EnviarPortalBoton,
} from "@/features/gym/components/AlumnosGym";
import { RegistrarCobroModal } from "@/features/cobros/components/RegistrarCobroModal";
import { GestionClases } from "@/features/clases/components/GestionClases";
import type {
  ClaseAsistencia,
  ClaseGrupal,
  ClaseInscripcion,
} from "@/features/clases/data/clases";
import {
  congelarCuota,
  descongelarCuota,
  type CongelamientoActionResult,
} from "@/features/gym/actions/congelamiento";
import type {
  GymAlumno,
  GymAsignacion,
  GymEjercicio,
  GymProgresoResumen,
  GymRutina,
} from "@/features/gym/data/gym";
import type { Cobro } from "@/features/cobros/data/cobros";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import { ServiciosCatalogo } from "@/features/servicios/components/ServiciosCatalogo";
import type { Servicio } from "@/features/servicios/data/servicios";
import { estadoAlumno } from "@/lib/domain/congelamiento";
import type { Horarios } from "@/lib/domain/horarios";
import { formatARS, formatFecha } from "@/lib/domain/formato";
import { mensajeCuotaVencida } from "@/lib/domain/mensajes";
import { totalCobradoDelMes } from "@/lib/domain/ingresos";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Badge } from "@/lib/ui/badge";
import { Button, buttonVariants } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";
import { toast, Toaster } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";

type Seccion = "alumnos" | "entrenamientos" | "clases" | "servicios";

const ETIQUETA_SECCION: Record<Seccion, string> = {
  alumnos: "Alumnos",
  entrenamientos: "Entrenamientos",
  clases: "Clases",
  servicios: "Servicios",
};

const ETIQUETA_ESTADO: Record<string, { texto: string; clase: string }> = {
  activo: {
    texto: "Al día",
    clase: "bg-emerald-400/15 text-emerald-700 dark:text-emerald-400",
  },
  vence_pronto: {
    texto: "Vence pronto",
    clase: "bg-amber-400/15 text-amber-700 dark:text-amber-400",
  },
  vencido: {
    texto: "Vencido",
    clase: "bg-red-400/15 text-red-600 dark:text-red-400",
  },
  // Un alumno sin vence NO puede figurar "Al día": no se le puede atribuir
  // una cuota vigente.
  sin_vencimiento: {
    texto: "Sin vencimiento",
    clase: "bg-muted text-muted-foreground",
  },
  // Cuota congelada: se muestra aparte, nunca como vencida (Fase 4).
  congelada: {
    texto: "Congelada",
    clase: "bg-sky-400/15 text-sky-700 dark:text-sky-400",
  },
};

const UNIDAD_FRECUENCIA: Record<string, string> = {
  dia: "día",
  semana: "semana",
  mes: "mes",
  anio: "año",
};

function textoFrecuencia(unidad: string | null, intervalo: number | null) {
  const u = UNIDAD_FRECUENCIA[unidad ?? "mes"] ?? "mes";
  const n = intervalo ?? 1;
  return n === 1 ? `Cada ${u}` : `Cada ${n} ${u}s`;
}

/** Congela o descongela la cuota de un alumno (Fase 4). */
function CongelarBoton({
  slug,
  clienteId,
  congelado,
  showToast,
}: {
  slug: string;
  clienteId: string;
  congelado: boolean;
  showToast: (msg: string) => void;
}) {
  const [state, formAction, pending] = useActionState(
    congelado ? descongelarCuota : congelarCuota,
    { ok: false } as CongelamientoActionResult,
  );
  const manejado = useRef(false);
  const errorAvisado = useRef<CongelamientoActionResult | null>(null);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    showToast(congelado ? "Cuota descongelada ✓" : "Cuota congelada ✓");
  }, [state, congelado, showToast]);

  useEffect(() => {
    if (!state.error || errorAvisado.current === state) return;
    errorAvisado.current = state;
    showToast(state.error);
  }, [state, showToast]);

  return (
    <form
      action={formAction}
      onSubmit={(e) => {
        if (
          congelado &&
          !window.confirm(
            "¿Descongelar la cuota? Se sumarán los días congelados al vencimiento.",
          )
        ) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="cliente_id" value={clienteId} />
      <button
        type="submit"
        disabled={pending}
        className={cn(
          "cursor-pointer rounded-lg border px-2.5 py-1 text-xs",
          congelado
            ? "border-sky-400/30 bg-sky-400/10 text-sky-700 dark:text-sky-400"
            : "border-border bg-muted/40",
        )}
      >
        {congelado ? "☀️ Descongelar" : "❄️ Congelar"}
      </button>
    </form>
  );
}

export function GestionProfesor({
  slug,
  alumnos,
  asignaciones,
  rutinas,
  ejercicios,
  cobros,
  hoy,
  progreso = [],
  profesionales = [],
  gruposDisponibles = [],
  clases = [],
  inscripcionesClases = [],
  asistenciasHoy = [],
  horarios = null,
  servicios,
}: {
  slug: string;
  alumnos: GymAlumno[];
  /** Asignaciones activas (una por alumno) para reflejar la rutina en la lista. */
  asignaciones: GymAsignacion[];
  rutinas: GymRutina[];
  ejercicios: GymEjercicio[];
  cobros: Cobro[];
  hoy: string;
  /** Progreso resumido: permite prellenar el IMC al editar un alumno. */
  progreso?: GymProgresoResumen[];
  /** Equipo del negocio (Ronda 5): profe a cargo y filtros. */
  profesionales?: Profesional[];
  /** Grupos/categorías ya usados (datalist + filtro). */
  gruposDisponibles?: string[];
  /** Clases grupales del negocio (Fase 4). */
  clases?: ClaseGrupal[];
  /** Inscripciones a clases grupales (Fase 4). */
  inscripcionesClases?: ClaseInscripcion[];
  /** Asistencias registradas hoy (Fase 4: pasar lista). */
  asistenciasHoy?: ClaseAsistencia[];
  /** Horarios de atención (Ronda 9): aviso en clases fuera de horario. */
  horarios?: Horarios | null;
  /**
   * Catálogo de servicios (Ronda 10, flag usaServicios): si viene, se muestra
   * la pestaña "Servicios" (profe). Gimnasio no lo recibe.
   */
  servicios?: Servicio[];
}) {
  const showToast = (msg: string) => toast(msg, { duration: 3000 });
  const secciones: readonly Seccion[] = servicios
    ? ["alumnos", "entrenamientos", "clases", "servicios"]
    : ["alumnos", "entrenamientos", "clases"];
  const [seccion, setSeccion] = useState<Seccion>("alumnos");
  const [busqueda, setBusqueda] = useState("");
  const [filtroEstado, setFiltroEstado] = useState<
    "todos" | "activo" | "vence_pronto" | "vencido" | "congelada"
  >("todos");
  const [filtroProfe, setFiltroProfe] = useState("todos");
  const [filtroGrupo, setFiltroGrupo] = useState("todos");
  const [cobrarA, setCobrarA] = useState<GymAlumno | null>(null);
  const [editarAlumno, setEditarAlumno] = useState<GymAlumno | null>(null);

  const asignacionPorCliente = new Map(
    asignaciones.map((a) => [a.cliente_id, a]),
  );
  const [altaAlumno, setAltaAlumno] = useState(false);

  // `progreso` viene por fecha desc: la primera medición de cada alumno es la
  // más reciente. Alimenta la vista previa de IMC del modal de edición.
  const ultimoPesoPorCliente = progreso.reduce((mapa, p) => {
    if (!mapa.has(p.cliente_id)) mapa.set(p.cliente_id, p.peso);
    return mapa;
  }, new Map<string, number>());

  const totalMes = totalCobradoDelMes(cobros, hoy.slice(0, 7));
  const nombrePorCliente = new Map(
    alumnos.map((a) => [a.cliente_id, a.cliente?.nombre ?? "Alumno"]),
  );
  const profesActivos = profesionales.filter((p) => p.activo);
  const nombreProfe = new Map(profesionales.map((p) => [p.id, p.nombre]));
  // Filtro por profe solo con 2+ activos (con 0/1 no cambia nada).
  const mostrarFiltroProfe = profesActivos.length >= 2;
  const mostrarFiltroGrupo = gruposDisponibles.length > 0;
  const ultimosCobros = cobros.slice(0, 5);
  // Un alumno sin `vence` tiene su propio estado (gris), no "Al día". El
  // congelamiento gana sobre el vencimiento (Fase 4).
  const estadoDe = (a: GymAlumno) =>
    estadoAlumno(
      {
        vence: a.cliente?.vence ?? null,
        congelado_desde: a.congelado_desde,
      },
      hoy,
    );
  const conteos = { activo: 0, vence_pronto: 0, vencido: 0 };
  for (const alumno of alumnos) {
    const estado = estadoDe(alumno);
    // Sin vencimiento ni congelada no suman en los contadores de cuota.
    if (estado !== "sin_vencimiento" && estado !== "congelada") {
      conteos[estado] += 1;
    }
  }
  // Orden: vencidos, vence pronto, al día, congeladas y, al final, sin
  // vencimiento.
  const prioridad = {
    vencido: 0,
    vence_pronto: 1,
    activo: 2,
    congelada: 3,
    sin_vencimiento: 4,
  };
  const texto = busqueda.trim().toLowerCase();
  const alumnosFiltrados = alumnos
    .filter((a) => {
      if (filtroEstado !== "todos" && estadoDe(a) !== filtroEstado) {
        return false;
      }
      if (filtroProfe !== "todos" && (a.profesional_id ?? "") !== filtroProfe) {
        return false;
      }
      if (filtroGrupo !== "todos" && (a.grupo ?? "") !== filtroGrupo) {
        return false;
      }
      if (texto === "") return true;
      return (
        (a.cliente?.nombre ?? "").toLowerCase().includes(texto) ||
        (a.cliente?.telefono ?? "").includes(texto)
      );
    })
    .sort((a, b) => {
      const pa = prioridad[estadoDe(a)];
      const pb = prioridad[estadoDe(b)];
      if (pa !== pb) return pa - pb;
      return (a.cliente?.vence ?? "9999-12-31").localeCompare(
        b.cliente?.vence ?? "9999-12-31",
      );
    });

  function recordarCuota(alumno: GymAlumno) {
    const telefono = alumno.cliente?.telefono;
    if (!telefono) {
      showToast("El alumno no tiene teléfono cargado.");
      return;
    }
    window.open(
      buildWhatsAppLink(
        telefono,
        mensajeCuotaVencida(
          alumno.cliente?.nombre ?? "alumno",
          formatFecha(alumno.cliente?.vence ?? ""),
          Number(alumno.cliente?.cuota ?? 0),
        ),
      ),
      "_blank",
    );
  }

  return (
    <div className="mx-auto max-w-[960px] px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 font-serif text-[1.6rem]">🏃 Alumnos</h1>
          <p className="m-0 text-sm text-muted-foreground">
            Total del mes:{" "}
            <span className="font-bold text-accent-ink">
              {formatARS(totalMes)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="accent"
            size="sm"
            onClick={() => setAltaAlumno(true)}
            className="rounded-[10px] font-bold"
          >
            + Agregar
          </Button>
          <div className="flex gap-1 rounded-xl border border-border p-1">
            {secciones.map((valor) => (
              <button
                key={valor}
                type="button"
                aria-pressed={seccion === valor}
                onClick={() => setSeccion(valor)}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  seccion === valor
                    ? "bg-accent/15 text-accent-ink"
                    : "text-muted-foreground",
                )}
              >
                {ETIQUETA_SECCION[valor]}
              </button>
            ))}
          </div>
        </div>
      </div>

      {seccion === "servicios" && servicios ? (
        <div className="rounded-xl border border-border bg-card p-4">
          <ServiciosCatalogo
            slug={slug}
            servicios={servicios}
            onToast={showToast}
          />
        </div>
      ) : seccion === "entrenamientos" ? (
        <div className="space-y-8">
          <RutinasGym slug={slug} rutinas={rutinas} showToast={showToast} />
          <BibliotecaEjercicios
            slug={slug}
            ejercicios={ejercicios}
            showToast={showToast}
          />
        </div>
      ) : seccion === "clases" ? (
        <GestionClases
          slug={slug}
          clases={clases}
          inscripciones={inscripcionesClases}
          asistenciasHoy={asistenciasHoy}
          alumnos={alumnos.map((alumno) => ({
            id: alumno.cliente_id,
            nombre: alumno.cliente?.nombre ?? "Alumno",
          }))}
          profesionales={profesionales}
          hoy={hoy}
          horarios={horarios}
        />
      ) : (
        <>
          <div className="mb-4 grid grid-cols-3 gap-2">
            {(
              [
                [
                  "activo",
                  "Al día",
                  conteos.activo,
                  "text-emerald-700 dark:text-emerald-400",
                ],
                [
                  "vence_pronto",
                  "Vence pronto",
                  conteos.vence_pronto,
                  "text-amber-700 dark:text-amber-400",
                ],
                [
                  "vencido",
                  "Vencidos",
                  conteos.vencido,
                  "text-red-600 dark:text-red-400",
                ],
              ] as const
            ).map(([valor, etiqueta, cantidad, color]) => {
              const activo = filtroEstado === valor;
              return (
                <button
                  key={valor}
                  type="button"
                  aria-pressed={activo}
                  onClick={() => setFiltroEstado(activo ? "todos" : valor)}
                  className={cn(
                    "rounded-xl border-2 p-3 text-center transition",
                    activo ? "border-accent shadow-md" : "border-transparent",
                    color,
                  )}
                >
                  <div className="text-2xl font-bold">{cantidad}</div>
                  <div className="mt-1 text-xs leading-tight">{etiqueta}</div>
                </button>
              );
            })}
          </div>

          <Input
            type="search"
            placeholder="Buscar alumno..."
            aria-label="Buscar alumno"
            value={busqueda}
            onChange={(e) => setBusqueda(e.target.value)}
            className="mb-4"
          />

          <div className="mb-4 flex flex-wrap items-center gap-2">
            <button
              type="button"
              aria-pressed={filtroEstado === "congelada"}
              onClick={() =>
                setFiltroEstado(
                  filtroEstado === "congelada" ? "todos" : "congelada",
                )
              }
              className={cn(
                "rounded-md border px-3 py-2 text-sm transition-colors",
                filtroEstado === "congelada"
                  ? "border-sky-400/40 bg-sky-400/10 text-sky-700 dark:text-sky-400"
                  : "border-input bg-background",
              )}
            >
              ❄️ Congeladas
            </button>
            {mostrarFiltroProfe && (
              <select
                value={filtroProfe}
                onChange={(e) => setFiltroProfe(e.target.value)}
                aria-label="Filtrar por profe"
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="todos">Todos los profes</option>
                {profesActivos.map((profe) => (
                  <option key={profe.id} value={profe.id}>
                    {profe.nombre}
                  </option>
                ))}
              </select>
            )}
            {mostrarFiltroGrupo && (
              <select
                value={filtroGrupo}
                onChange={(e) => setFiltroGrupo(e.target.value)}
                aria-label="Filtrar por grupo"
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="todos">Todos los grupos</option>
                {gruposDisponibles.map((grupo) => (
                  <option key={grupo} value={grupo}>
                    {grupo}
                  </option>
                ))}
              </select>
            )}
          </div>

          {alumnosFiltrados.length === 0 ? (
            <EmptyState
              title={
                alumnos.length === 0
                  ? "Sin alumnos todavía"
                  : "Sin alumnos que coincidan"
              }
              description="Cargá alumnos desde el alta para gestionar su cuota."
              action={
                <Button variant="accent" onClick={() => setAltaAlumno(true)}>
                  + Agregar alumno
                </Button>
              }
            />
          ) : (
            <div className="space-y-2">
              {alumnosFiltrados.map((alumno) => {
                const cliente = alumno.cliente;
                const nombre = cliente?.nombre ?? "Sin nombre";
                const estado = estadoDe(alumno);
                const info = ETIQUETA_ESTADO[estado];
                const congelado = estado === "congelada";
                const asignacion = asignacionPorCliente.get(alumno.cliente_id);
                const profeNombre = alumno.profesional_id
                  ? (nombreProfe.get(alumno.profesional_id) ?? null)
                  : null;
                const rutina =
                  asignacion?.rutina ??
                  (asignacion
                    ? rutinas.find((r) => r.id === asignacion.rutina_id)
                    : undefined);
                return (
                  <Card key={alumno.cliente_id} className="p-4">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="truncate font-medium">{nombre}</span>
                          <Badge
                            className={cn("border-transparent", info.clase)}
                          >
                            {info.texto}
                          </Badge>
                        </div>
                        <p className="m-0 mt-0.5 text-sm text-muted-foreground">
                          {cliente?.telefono ? `📱 ${cliente.telefono}` : "—"}
                        </p>
                        <p className="m-0 text-sm">
                          Cuota:{" "}
                          <span className="font-medium">
                            {formatARS(Number(cliente?.cuota ?? 0))}
                          </span>
                          {" · "}
                          {cliente?.vence
                            ? `Vence ${formatFecha(cliente.vence)}`
                            : "Sin vencimiento"}
                        </p>
                        <p className="m-0 text-xs text-muted-foreground">
                          {textoFrecuencia(
                            cliente?.frecuencia_unidad ?? null,
                            cliente?.frecuencia_intervalo ?? null,
                          )}
                        </p>
                        {(profeNombre || alumno.grupo) && (
                          <p className="m-0 text-sm text-muted-foreground">
                            {profeNombre ? `🧑‍🏫 ${profeNombre}` : ""}
                            {profeNombre && alumno.grupo ? " · " : ""}
                            {alumno.grupo ? `🏷️ ${alumno.grupo}` : ""}
                          </p>
                        )}
                        {congelado && alumno.congelado_desde && (
                          <p className="m-0 text-xs text-sky-700 dark:text-sky-400">
                            ❄️ Congelada desde{" "}
                            {formatFecha(alumno.congelado_desde)}
                          </p>
                        )}
                        <p className="m-0 text-sm">
                          {rutina ? (
                            <>
                              🏋️{" "}
                              <span className="font-medium">
                                {rutina.nombre}
                              </span>
                              {" · "}Sesión {asignacion?.sesion_actual ?? 1}/
                              {rutina.sesiones_total}
                            </>
                          ) : (
                            <span className="text-muted-foreground">
                              Sin rutina asignada
                            </span>
                          )}
                        </p>
                      </div>
                      <div className="flex shrink-0 flex-col items-end gap-2">
                        <Button
                          variant="accent"
                          size="sm"
                          onClick={() =>
                            congelado
                              ? showToast("Descongelá primero.")
                              : setCobrarA(alumno)
                          }
                          className="rounded-[10px] font-bold"
                        >
                          💵 Cobrar
                        </Button>
                        {/* La asignación de rutina vive en la ficha del alumno
                            (DetalleAlumno): el módulo consolidado la expone
                            acá para no perder el flujo. */}
                        <a
                          href={`/${slug}/gym/alumnos/${alumno.cliente_id}`}
                          className={cn(
                            buttonVariants({ variant: "outline", size: "sm" }),
                            "rounded-[10px]",
                          )}
                        >
                          📋 Ver ficha
                        </a>
                      </div>
                    </div>
                    <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border/60 pt-3">
                      {(estado === "vencido" || estado === "vence_pronto") && (
                        <button
                          type="button"
                          onClick={() => recordarCuota(alumno)}
                          aria-label={`Recordar cuota de ${nombre} por WhatsApp`}
                          className="cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                        >
                          📲 Recordar cuota
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setEditarAlumno(alumno)}
                        aria-label="Editar alumno"
                        title="Editar alumno"
                        className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
                      >
                        ✏️ Editar
                      </button>
                      <CongelarBoton
                        slug={slug}
                        clienteId={alumno.cliente_id}
                        congelado={congelado}
                        showToast={showToast}
                      />
                      <CopiarLinkPortalBoton
                        slug={slug}
                        portalToken={alumno.portal_token}
                        showToast={showToast}
                        conTexto
                      />
                      <EnviarPortalBoton
                        slug={slug}
                        portalToken={alumno.portal_token}
                        nombre={nombre}
                        telefono={cliente?.telefono}
                        showToast={showToast}
                        conTexto
                      />
                      <EliminarAlumnoBoton
                        slug={slug}
                        clienteId={alumno.cliente_id}
                        showToast={showToast}
                        conTexto
                      />
                    </div>
                  </Card>
                );
              })}
            </div>
          )}

          {ultimosCobros.length > 0 && (
            <Card className="mt-5 overflow-hidden p-0">
              <h2 className="m-0 px-4 py-3 font-serif text-[1.15rem]">
                🧾 Últimos cobros
              </h2>
              <div className="divide-y divide-border/60">
                {ultimosCobros.map((cobro) => (
                  <div
                    key={cobro.id}
                    className="flex items-center justify-between gap-3 px-4 py-2.5 text-sm"
                  >
                    <div className="min-w-0">
                      <p className="m-0 truncate font-medium">
                        {cobro.cliente_id
                          ? (nombrePorCliente.get(cobro.cliente_id) ?? "—")
                          : "—"}
                      </p>
                      <p className="m-0 text-xs text-muted-foreground">
                        {formatFecha(cobro.fecha)}
                        {cobro.concepto ? ` · ${cobro.concepto}` : ""}
                      </p>
                    </div>
                    <span className="shrink-0 font-bold text-accent-ink">
                      {formatARS(Number(cobro.monto))}
                    </span>
                  </div>
                ))}
              </div>
            </Card>
          )}
        </>
      )}

      {cobrarA && (
        <RegistrarCobroModal
          slug={slug}
          clienteId={cobrarA.cliente_id}
          clienteNombre={cobrarA.cliente?.nombre ?? "Alumno"}
          vence={cobrarA.cliente?.vence}
          hoy={hoy}
          // Cero tipeo: monto = cuota del alumno y concepto = su plan.
          montoInicial={Number(cobrarA.cliente?.cuota ?? 0) || undefined}
          conceptoInicial={
            cobrarA.cliente?.plan?.trim()
              ? `Cuota ${cobrarA.cliente.plan.trim()}`
              : undefined
          }
          onClose={() => setCobrarA(null)}
          onToast={showToast}
        />
      )}

      {altaAlumno && (
        <AlumnoModal
          slug={slug}
          profesionales={profesionales}
          gruposDisponibles={gruposDisponibles}
          onClose={() => setAltaAlumno(false)}
          onToast={showToast}
        />
      )}

      {editarAlumno && (
        <AlumnoModal
          slug={slug}
          alumno={editarAlumno}
          profesionales={profesionales}
          gruposDisponibles={gruposDisponibles}
          ultimoPesoKg={
            ultimoPesoPorCliente.get(editarAlumno.cliente_id) ?? null
          }
          onClose={() => setEditarAlumno(null)}
          onToast={showToast}
        />
      )}

      <Toaster />
    </div>
  );
}
