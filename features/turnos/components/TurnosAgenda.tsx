// features/turnos/components/TurnosAgenda.tsx
//
// Agenda de turnos navegable (client component, issue #189). Recibe TODOS los
// turnos del negocio ya leídos en el Server Component (R8) y muestra los del
// día seleccionado; la semana visible (lunes a domingo) sale de
// `diasDeLaSemana` y el estado `dia` arranca en `hoy` (inyectado, sin
// Date.now()). Las escrituras (completar) pasan por la Server Action (R9);
// demora/recordatorio solo abren WhatsApp con los builders del dominio
// (R3/R4, sin fetch del cliente). Migrado a primitivas lib/ui + tokens
// (fase5-ui P6): cero estilos inline (REQ-TT-3); EmptyState cuando el día
// visible no tiene turnos (REQ-FS-2); el color por prop se eliminó (tokens).
//
// #190 (ABM de la agenda): cada fila muestra acciones según el estado —
// confirmado: Listo/Editar/Cancelar/No vino; cancelado y no_asistio: Eliminar;
// completado: ninguna. La edición reusa NuevoTurnoModal en modo edición.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  cancelarTurno,
  completarTurno,
  eliminarTurno,
  marcarNoAsistio,
} from "@/features/turnos/actions/turnos";
import type { TurnoActionResult } from "@/features/turnos/actions/turnos";
import { NuevoTurnoModal } from "@/features/turnos/components/NuevoTurnoModal";
import { diaDeSemana, diasDeLaSemana, sumarDias } from "@/lib/domain/agenda";
import { esDiaCerrado, type Horarios } from "@/lib/domain/horarios";
import { claseEstadoTurno } from "@/lib/domain/estados-turno";
import {
  mensajeTurnoCancelado,
  mensajeTurnoConfirmado,
} from "@/lib/domain/mensajes";
import {
  ETIQUETAS_TIPO_TURNO,
  ICONO_TIPO_TURNO,
  esTipoTurno,
  etiquetaEstadoTurno,
  sinCerrar,
} from "@/lib/domain/turnos";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { linkDeApp } from "@/lib/domain/origen";
import { formatFecha, formatHora } from "@/lib/domain/formato";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { cn } from "@/lib/ui/utils";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Servicio } from "@/features/servicios/data/servicios";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import type { Puesto } from "@/features/puestos/data/puestos";

/**
 * Botón de fila (#190): envía una Server Action de turno (slug + turno_id) y
 * avisa con toast al confirmarse. `confirmar` pide validación con el
 * window.confirm del navegador antes de enviar (cancelar / eliminar).
 */
function AccionTurnoBoton({
  accion,
  slug,
  turnoId,
  etiqueta,
  descripcion,
  confirmar,
  toastOk,
  showToast,
  className,
  extra,
}: {
  accion: (
    prev: TurnoActionResult,
    formData: FormData,
  ) => Promise<TurnoActionResult>;
  slug: string;
  turnoId: string;
  etiqueta: string;
  /** title + aria-label del botón; opcional para no pisar el nombre visible. */
  descripcion?: string;
  /** Texto del confirm previo; sin esto el envío es directo. */
  confirmar?: string;
  toastOk: string;
  showToast: (msg: string) => void;
  className: string;
  /** Campos extra del form (p. ej. alcance/serie_id para anular la serie). */
  extra?: Array<{ name: string; value: string }>;
}) {
  const [state, formAction] = useActionState(accion, {
    ok: false,
  } as TurnoActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    showToast(toastOk);
  }, [state, showToast, toastOk]);

  return (
    <form action={formAction}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="turno_id" value={turnoId} />
      {extra?.map((field) => (
        <input
          key={field.name}
          type="hidden"
          name={field.name}
          value={field.value}
        />
      ))}
      <button
        type="submit"
        title={descripcion}
        aria-label={descripcion}
        onClick={(e) => {
          // Si el usuario cancela el confirm, el form no se envía.
          if (confirmar && !window.confirm(confirmar)) e.preventDefault();
        }}
        className={className}
      >
        {etiqueta}
      </button>
    </form>
  );
}

export function TurnosAgenda({
  slug,
  rubro,
  negocioNombre,
  turnos,
  hoy,
  ahora,
  servicios,
  clientes,
  disciplina,
  profesionales,
  puestos,
  entregas,
  horarios,
  esOwner = false,
  onNuevoTurno,
  showToast,
}: {
  slug: string;
  /** Rubro del negocio: default del aviso en el modal de edición (#190). */
  rubro: string;
  negocioNombre: string;
  turnos: Turno[];
  hoy: string;
  /** Hora actual en hora argentina (HH:MM) para detectar turnos sin cerrar. */
  ahora: string;
  /** Catálogo de servicios (peluquería/taller): botones en alta/edición. */
  servicios?: Servicio[];
  /** Clientes para el buscador del alta/edición. */
  clientes?: Array<{ id: string; nombre: string; telefono: string | null }>;
  /** Disciplina del negocio: servicio por defecto editable del profe. */
  disciplina?: string | null;
  /** Equipo del negocio (Ronda 5): filtro y nombre por turno. */
  profesionales?: Profesional[];
  /** Puestos físicos (Ronda 7): nombre del puesto reservado en cada turno. */
  puestos?: Puesto[];
  /** Horarios de atención (Ronda 9): oculta días cerrados sin agenda. */
  horarios?: Horarios | null;
  /** Solo el dueño puede forzar turnos fuera del horario. */
  esOwner?: boolean;
  /** Entregas prometidas de reparaciones: read-only, marcadas aparte. */
  entregas?: Array<{
    id: string;
    fecha_estimada_entrega: string | null;
    estado: string;
    numero_orden: string;
    categoria: string;
    marca: string | null;
    clientes: { nombre: string; telefono: string } | null;
  }>;
  /** Abre el alta de turno con la fecha del día visible. */
  onNuevoTurno: (fecha: string) => void;
  showToast: (msg: string) => void;
}) {
  // Día visible de la agenda; arranca en hoy y se mueve con el strip semanal.
  const [dia, setDia] = useState(hoy);
  // Turno que se está editando (#190); null = sin modal de edición.
  const [turnoEnEdicion, setTurnoEnEdicion] = useState<Turno | null>(null);
  // Filtro por profesional (Ronda 5): solo se muestra con 2+ activos.
  const [filtroProfesional, setFiltroProfesional] = useState("todos");

  const profesionalesActivos = (profesionales ?? []).filter((p) => p.activo);
  const nombreProfesional = new Map(
    (profesionales ?? []).map((p) => [p.id, p.nombre]),
  );
  const nombrePuesto = new Map(
    (puestos ?? []).map((puesto) => [puesto.id, puesto.nombre]),
  );
  const mostrarFiltroProfesional = profesionalesActivos.length >= 2;

  const semana = diasDeLaSemana(dia);
  const turnosDelDia = turnos
    .filter(
      (t) =>
        t.fecha === dia &&
        (filtroProfesional === "todos" ||
          t.profesional_id === filtroProfesional),
    )
    .sort((a, b) => a.hora.localeCompare(b.hora));
  const entregasDelDia = (entregas ?? []).filter(
    (e) => e.fecha_estimada_entrega === dia && e.estado !== "entregado",
  );

  // Cantidad de turnos por fecha: badge del strip (sin badge si es 0).
  const turnosPorFecha = new Map<string, number>();
  for (const t of turnos) {
    turnosPorFecha.set(t.fecha, (turnosPorFecha.get(t.fecha) ?? 0) + 1);
  }

  // Con horarios configurados se ocultan los días cerrados salvo que tengan
  // agenda (turnos o entregas prometidas). Sin configuración se mantiene el
  // comportamiento histórico: el domingo se muestra solo si tiene agenda.
  const semanaVisible = semana.filter((d) => {
    const tieneActividad =
      turnosPorFecha.has(d.fecha) ||
      (entregas ?? []).some(
        (e) => e.fecha_estimada_entrega === d.fecha && e.estado !== "entregado",
      );
    if (tieneActividad) return true;
    if (horarios) return !esDiaCerrado(horarios, d.fecha);
    return diaDeSemana(d.fecha) !== 0;
  });

  return (
    <div>
      <div className="mb-5 flex items-center justify-between">
        <h2 className="font-serif text-[1.6rem]">
          📅 Agenda — {formatFecha(dia)}
        </h2>
        <Button
          variant="accent"
          onClick={() => onNuevoTurno(dia)}
          className="rounded-[10px] font-bold"
        >
          + Nuevo turno
        </Button>
      </div>

      {/* Strip semanal (lunes a domingo): ◀ / ▶ mueven de a semanas, cada día
          salta a su fecha y el badge cuenta sus turnos. Mobile-first: scrollea
          en horizontal sin romper el layout (p-1 para que no se corte el
          badge de la esquina). */}
      <div className="mb-4 flex items-center gap-2">
        <button
          type="button"
          aria-label="Semana anterior"
          onClick={() => setDia(sumarDias(dia, -7))}
          className="cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          ◀
        </button>
        <div className="flex min-w-0 flex-1 gap-1 overflow-x-auto p-1">
          {semanaVisible.map((d) => {
            const cantidad = turnosPorFecha.get(d.fecha) ?? 0;
            const seleccionado = d.fecha === dia;
            const esHoy = d.fecha === hoy;
            return (
              <button
                key={d.fecha}
                type="button"
                onClick={() => setDia(d.fecha)}
                aria-label={
                  cantidad > 0
                    ? `${d.etiqueta} ${d.numeroDia}, ${cantidad} turno${cantidad === 1 ? "" : "s"}`
                    : `${d.etiqueta} ${d.numeroDia}`
                }
                aria-current={esHoy ? "date" : undefined}
                className={cn(
                  "relative flex shrink-0 cursor-pointer flex-col items-center rounded-lg px-3 py-1.5 text-xs transition-colors",
                  seleccionado
                    ? "bg-accent/15 font-medium text-accent-ink"
                    : "text-muted-foreground",
                )}
              >
                <span>{d.etiqueta}</span>
                <span className="text-sm font-bold">{d.numeroDia}</span>
                {/* Hoy se marca con un punto aunque no sea el día elegido. */}
                {esHoy && (
                  <span
                    className="absolute bottom-0.5 size-1 rounded-full bg-accent"
                    aria-hidden="true"
                  />
                )}
                {cantidad > 0 && (
                  <span className="absolute -top-1 -right-1 rounded-full bg-accent px-1 text-[0.6rem] font-bold text-accent-foreground">
                    {cantidad}
                  </span>
                )}
              </button>
            );
          })}
        </div>
        <button
          type="button"
          aria-label="Semana siguiente"
          onClick={() => setDia(sumarDias(dia, 7))}
          className="cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
        >
          ▶
        </button>
        {/* Vuelta rápida a hoy, solo cuando se navegó a otro día. */}
        {dia !== hoy && (
          <Button variant="outline" size="sm" onClick={() => setDia(hoy)}>
            Hoy
          </Button>
        )}
      </div>

      {/* Filtro por profesional (Ronda 5): solo con 2+ activos. */}
      {mostrarFiltroProfesional && (
        <div className="mb-4 flex flex-wrap items-center gap-2">
          <label
            htmlFor="agenda-filtro-profesional"
            className="text-xs text-muted-foreground"
          >
            Profesional
          </label>
          <select
            id="agenda-filtro-profesional"
            value={filtroProfesional}
            onChange={(e) => setFiltroProfesional(e.target.value)}
            aria-label="Filtrar turnos por profesional"
            className="rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <option value="todos">Todos</option>
            {profesionalesActivos.map((profesional) => (
              <option key={profesional.id} value={profesional.id}>
                {profesional.nombre}
              </option>
            ))}
          </select>
        </div>
      )}

      <Card className="overflow-hidden p-0">
        {turnosDelDia.length === 0 && entregasDelDia.length === 0 && (
          <EmptyState title="Sin turnos este día" />
        )}
        {turnosDelDia.map((t) => {
          const telefono = t.telefono;
          const lugar = t.lugar?.trim() ?? "";
          const nombreTecnico = t.profesional_id
            ? (nombreProfesional.get(t.profesional_id) ?? null)
            : null;
          // Demora/Recordar son avisos de un turno vigente: en un turno ya
          // resuelto (completado/cancelado/no vino) no aplican.
          const vigente = t.estado === "confirmado";
          const cancelado = t.estado === "cancelado";
          const online = t.origen === "online";
          const tipo = t.tipo && esTipoTurno(t.tipo) ? t.tipo : null;
          const esTarea = tipo !== null && tipo !== "turno";
          return (
            <div
              key={t.id}
              className="flex flex-col gap-2 border-b border-border/60 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0">
                <span className="mr-3 font-bold text-accent-ink">
                  {formatHora(t.hora)}
                </span>
                {esTarea && tipo ? (
                  <>
                    <span
                      className={cn(
                        "font-medium",
                        cancelado && "text-muted-foreground line-through",
                      )}
                    >
                      {ICONO_TIPO_TURNO[tipo]} {t.servicio}
                    </span>
                    {t.cliente_nombre.trim() && (
                      <span className="ml-2 text-sm text-muted-foreground">
                        · {t.cliente_nombre}
                      </span>
                    )}
                    <span className="ml-2 rounded-full bg-muted px-2 py-0.5 text-xs text-muted-foreground">
                      {ETIQUETAS_TIPO_TURNO[tipo]}
                    </span>
                  </>
                ) : (
                  <>
                    {/* Sin teléfono el turno es un compromiso interno (#179):
                        📌; con teléfono hay a quién avisarle: 👤. */}
                    <span
                      className={cn(
                        "font-medium",
                        cancelado && "text-muted-foreground line-through",
                      )}
                    >
                      {telefono ? "👤" : "📌"} {t.cliente_nombre}
                    </span>
                    <span className="ml-2 text-sm text-muted-foreground">
                      · {t.servicio} ({t.duracion}min)
                    </span>
                  </>
                )}
                {/* Lugar de la clase/prestación (rubro profesor): solo si
                    tiene texto. */}
                {lugar && (
                  <span className="ml-2 text-sm text-muted-foreground">
                    · 📍 {lugar}
                  </span>
                )}
                {nombreTecnico && (
                  <span className="ml-2 text-sm text-muted-foreground">
                    · 🧑‍🔧 {nombreTecnico}
                  </span>
                )}
                {t.puesto_id && (
                  <span className="ml-2 text-sm text-muted-foreground">
                    · {nombrePuesto.get(t.puesto_id) ?? "Puesto"}
                  </span>
                )}
                {/* Marca "Online" (Ronda 10): reserva hecha desde la página
                    pública. */}
                {online && (
                  <span className="ml-2 rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-400">
                    Online
                  </span>
                )}
                {/* Estado visible (#190): cancelado / no vino quedan en la
                    agenda y el color los distingue de un vistazo. */}
                <span
                  className={cn("ml-2 text-xs", claseEstadoTurno(t.estado))}
                >
                  {etiquetaEstadoTurno(t.estado)}
                </span>
                {sinCerrar(t, hoy, ahora) && (
                  <span className="ml-2 rounded-full bg-amber-400/15 px-2 py-0.5 text-xs font-medium text-amber-700 dark:text-amber-400">
                    Sin cerrar
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2 sm:justify-end">
                {vigente && telefono && (
                  <button
                    type="button"
                    aria-label="Avisar por WhatsApp"
                    onClick={() =>
                      window.open(
                        buildWhatsAppLink(
                          telefono,
                          mensajeTurnoConfirmado(
                            negocioNombre,
                            t.cliente_nombre || "cliente",
                            formatFecha(t.fecha),
                            formatHora(t.hora),
                            t.profesional_id
                              ? (nombreProfesional.get(t.profesional_id) ??
                                  null)
                              : null,
                            t.acceso_token
                              ? linkDeApp(`/${slug}/turno/${t.acceso_token}`)
                              : null,
                          ),
                        ),
                        "_blank",
                      )
                    }
                    className="cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                  >
                    📲 Avisar por WhatsApp
                  </button>
                )}
                {cancelado && telefono && (
                  <button
                    type="button"
                    aria-label="Avisar cancelación por WhatsApp"
                    onClick={() =>
                      window.open(
                        buildWhatsAppLink(
                          telefono,
                          mensajeTurnoCancelado(
                            negocioNombre,
                            t.cliente_nombre || "cliente",
                            formatFecha(t.fecha),
                            formatHora(t.hora),
                            nombreTecnico,
                          ),
                        ),
                        "_blank",
                      )
                    }
                    className="cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                  >
                    📲 Avisar cancelación
                  </button>
                )}
                {vigente && (
                  <>
                    <AccionTurnoBoton
                      accion={completarTurno}
                      slug={slug}
                      turnoId={t.id}
                      etiqueta="Atendido"
                      toastOk="Completado ✓"
                      showToast={showToast}
                      className="cursor-pointer rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-700 dark:text-emerald-400"
                    />
                    <AccionTurnoBoton
                      accion={marcarNoAsistio}
                      slug={slug}
                      turnoId={t.id}
                      etiqueta="No vino"
                      descripcion="Marcar que no vino"
                      toastOk="Marcado: no vino"
                      showToast={showToast}
                      className="cursor-pointer rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-400"
                    />
                    <AccionTurnoBoton
                      accion={cancelarTurno}
                      slug={slug}
                      turnoId={t.id}
                      etiqueta="Anular"
                      descripcion="Anular turno"
                      confirmar="¿Anular este turno?"
                      toastOk="Turno anulado ✓"
                      showToast={showToast}
                      className="cursor-pointer rounded-lg border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
                    />
                    {t.serie_id && (
                      <AccionTurnoBoton
                        accion={cancelarTurno}
                        slug={slug}
                        turnoId={t.id}
                        etiqueta="Anular serie"
                        descripcion="Anular toda la serie"
                        confirmar="¿Anular toda la serie?"
                        toastOk="Serie anulada ✓"
                        showToast={showToast}
                        className="cursor-pointer rounded-lg border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
                        extra={[
                          { name: "alcance", value: "serie" },
                          { name: "serie_id", value: String(t.serie_id) },
                        ]}
                      />
                    )}
                    <button
                      type="button"
                      title="Editar turno"
                      aria-label="Editar turno"
                      onClick={() => setTurnoEnEdicion(t)}
                      className="cursor-pointer rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground"
                    >
                      ✏️ Editar
                    </button>
                  </>
                )}
                {(cancelado || t.estado === "no_asistio") && (
                  <AccionTurnoBoton
                    accion={eliminarTurno}
                    slug={slug}
                    turnoId={t.id}
                    etiqueta="🗑️ Eliminar"
                    descripcion="Eliminar turno"
                    confirmar="¿Eliminar este turno?"
                    toastOk="Turno eliminado ✓"
                    showToast={showToast}
                    className="cursor-pointer rounded-lg border border-red-400/25 bg-red-400/10 px-2.5 py-1 text-xs text-red-600 dark:text-red-400"
                  />
                )}
              </div>
            </div>
          );
        })}
        {/* Entregas prometidas de Reparaciones: read-only y marcadas aparte. */}
        {entregasDelDia.map((entrega) => (
          <div
            key={`entrega-${entrega.id}`}
            className="flex items-start justify-between gap-3 border-b border-dashed border-border/60 bg-muted/20 px-4 py-3"
          >
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span aria-hidden="true" className="text-lg">
                  🔧
                </span>
                <span className="text-sm font-medium">Entrega prometida</span>
                <span className="rounded-full bg-amber-400/15 px-2 py-0.5 text-xs text-amber-700 dark:text-amber-400">
                  Taller
                </span>
              </div>
              <div className="mt-0.5 text-sm text-muted-foreground">
                {entrega.clientes?.nombre || "Sin cliente"} ·{" "}
                {entrega.categoria}
                {entrega.marca ? ` ${entrega.marca}` : ""} · N°{" "}
                {entrega.numero_orden}
              </div>
            </div>
            <a
              href={`/${slug}/reparaciones/${entrega.id}`}
              className="shrink-0 text-xs text-accent-ink hover:underline"
            >
              Ver
            </a>
          </div>
        ))}
      </Card>

      {/* Edición (#190): el modal reusa el alta y guarda con actualizarTurno. */}
      {turnoEnEdicion && (
        <NuevoTurnoModal
          slug={slug}
          rubro={rubro}
          fechaInicial={turnoEnEdicion.fecha}
          hoy={hoy}
          turno={turnoEnEdicion}
          turnosExistentes={turnos}
          servicios={servicios}
          clientes={clientes}
          disciplina={disciplina}
          profesionales={profesionales}
          puestos={puestos}
          horarios={horarios}
          esOwner={esOwner}
          onClose={() => setTurnoEnEdicion(null)}
          onToast={showToast}
        />
      )}
    </div>
  );
}
