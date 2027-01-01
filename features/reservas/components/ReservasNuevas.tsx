// features/reservas/components/ReservasNuevas.tsx
//
// Sección "Reservas nuevas" del dashboard (Ronda 10 + Ronda 12). Lista los
// turnos con origen 'online' (más recientes primero) y, al abrirse, llama a la
// Server Action `marcarReservasVistas` que guarda `reservas_vistas_hasta` en
// `negocios.config` y limpia el contador del menú. No carga al montar el
// dashboard: solo cuando el dueño abre esta sección.
//
// Ronda 12: cada fila permite "Bloquear teléfono" (con confirmación y opción
// de anular también sus turnos futuros) y hay selección múltiple para "Anular
// seleccionadas" (misma anulación de siempre, sin abrir WhatsApp en lote).

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import { marcarReservasVistas } from "@/features/reservas/actions/reservas";
import {
  anularTurnosSeleccionados,
  bloquearTelefono,
  type BloqueoActionResult,
} from "@/features/reservas/actions/bloqueados";
import {
  contarReservasNuevas,
  esTurnoFuturoNoCancelado,
  esTurnoOnline,
  telefonoClave,
} from "@/lib/domain/reservas";
import { claseEstadoTurno } from "@/lib/domain/estados-turno";
import { etiquetaEstadoTurno } from "@/lib/domain/turnos";
import {
  formatFecha,
  formatFechaHoraArgentina,
  formatHora,
} from "@/lib/domain/formato";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { cn } from "@/lib/ui/utils";
import type { Turno } from "@/features/turnos/data/turnos";

const CLASE_BOTON_ACCION =
  "min-h-9 cursor-pointer rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40";

/** Diálogo de confirmación: bloquear el teléfono y, opcionalmente, anular futuros. */
function BloqueoTelefonoDialog({
  slug,
  telefono,
  nombre,
  onClose,
  onDone,
}: {
  slug: string;
  telefono: string;
  nombre: string;
  onClose: () => void;
  onDone: (anulados: number) => void;
}) {
  const [state, formAction, pending] = useActionState(bloquearTelefono, {
    ok: false,
  } as BloqueoActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onDone(state.anulados ?? 0);
  }, [state, onDone]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      role="presentation"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="bloquear-telefono-titulo"
        className="w-full max-w-sm rounded-2xl border border-border bg-background p-5 shadow-xl"
      >
        <h2
          id="bloquear-telefono-titulo"
          className="m-0 font-serif text-[1.2rem]"
        >
          Bloquear teléfono
        </h2>
        <p className="m-0 mt-1 text-sm text-muted-foreground">
          No se van a poder hacer más reservas online con el teléfono{" "}
          <span className="font-medium text-foreground">{telefono}</span>
          {nombre ? ` (${nombre})` : ""}.
        </p>
        <form action={formAction} className="mt-4 flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="telefono" value={telefono} />
          <label className="flex cursor-pointer items-start gap-2 text-sm">
            <input
              type="checkbox"
              name="anular_futuros"
              value="1"
              className="mt-0.5 size-4"
            />
            <span>Anular también sus turnos futuros</span>
          </label>
          {state.error && (
            <p
              role="alert"
              className="m-0 text-sm text-red-600 dark:text-red-400"
            >
              {state.error}
            </p>
          )}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={onClose}
              disabled={pending}
              className={CLASE_BOTON_ACCION}
            >
              Cancelar
            </button>
            <button
              type="submit"
              disabled={pending}
              className="inline-flex min-h-9 cursor-pointer items-center justify-center rounded-lg bg-accent px-3 text-xs font-bold text-accent-foreground transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
              {pending ? "Bloqueando…" : "Bloquear teléfono"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function ReservasNuevas({
  slug,
  turnos,
  vistasHasta,
  onVistas,
  hoy,
  showToast,
}: {
  slug: string;
  turnos: Turno[];
  /** `reservas_vistas_hasta` previo: marca cuáles son "nuevas" en la lista. */
  vistasHasta: string | null;
  /** Callback para limpiar el contador del menú tras marcar vistas. */
  onVistas?: () => void;
  /** Fecha de hoy en hora argentina (para "online futuras"). */
  hoy: string;
  /** Aviso al usuario (toast del shell). */
  showToast?: (msg: string) => void;
}) {
  const router = useRouter();
  const [seleccionados, setSeleccionados] = useState<Set<string>>(new Set());
  const [bloqueo, setBloqueo] = useState<{
    telefono: string;
    nombre: string;
  } | null>(null);

  useEffect(() => {
    let activo = true;
    void marcarReservasVistas(slug).then((resultado) => {
      if (activo && resultado.ok) onVistas?.();
    });
    return () => {
      activo = false;
    };
  }, [slug, onVistas]);

  const [anularState, anularAction, anulando] = useActionState(
    anularTurnosSeleccionados,
    { ok: false } as BloqueoActionResult,
  );
  const anularManejado = useRef(false);

  useEffect(() => {
    if (!anularState.ok) {
      anularManejado.current = false;
      return;
    }
    if (anularManejado.current) return;
    anularManejado.current = true;
    const cantidad = anularState.anulados ?? 0;
    showToast?.(
      cantidad === 1 ? "Se anuló 1 turno." : `Se anularon ${cantidad} turnos.`,
    );
    setSeleccionados(new Set());
    router.refresh();
  }, [anularState, showToast, router]);

  const reservas = turnos
    .filter((turno) => esTurnoOnline(turno))
    .sort((a, b) => {
      const ca = a.created_at ? Date.parse(a.created_at) : 0;
      const cb = b.created_at ? Date.parse(b.created_at) : 0;
      return cb - ca;
    });
  const nuevas = new Set(
    reservas
      .filter(
        (turno) =>
          turno.estado === "confirmado" &&
          (vistasHasta === null ||
            (turno.created_at
              ? Date.parse(turno.created_at) > Date.parse(vistasHasta)
              : false)),
      )
      .map((turno) => turno.id),
  );
  const cantidadNuevas = contarReservasNuevas(reservas, vistasHasta);

  const idsFuturas = reservas
    .filter((turno) => esTurnoFuturoNoCancelado(turno, hoy))
    .map((turno) => turno.id);
  const todasFuturasSeleccionadas =
    idsFuturas.length > 0 && idsFuturas.every((id) => seleccionados.has(id));
  const seleccionadas = reservas.filter((turno) => seleccionados.has(turno.id));
  const cantidadSeleccionadas = seleccionadas.length;

  function alternarSeleccion(id: string) {
    setSeleccionados((previos) => {
      const siguiente = new Set(previos);
      if (siguiente.has(id)) siguiente.delete(id);
      else siguiente.add(id);
      return siguiente;
    });
  }

  function alternarTodasFuturas() {
    setSeleccionados((previos) => {
      const siguiente = new Set(previos);
      for (const id of idsFuturas) {
        if (todasFuturasSeleccionadas) siguiente.delete(id);
        else siguiente.add(id);
      }
      return siguiente;
    });
  }

  return (
    <div>
      <h1 className="mb-1 font-serif text-[1.6rem]">Reservas nuevas</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Turnos que los clientes reservaron solos desde la página pública.
        {cantidadNuevas > 0
          ? ` ${cantidadNuevas} ${cantidadNuevas === 1 ? "nueva" : "nuevas"} sin ver.`
          : " Ya viste todas."}
      </p>

      {reservas.length > 0 && (
        <Card className="mb-3 p-3">
          <div className="flex flex-wrap items-center gap-3">
            <label className="flex cursor-pointer items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={todasFuturasSeleccionadas}
                onChange={alternarTodasFuturas}
                disabled={idsFuturas.length === 0}
                className="size-4"
              />
              <span>Seleccionar todas las online futuras</span>
            </label>
            <form
              action={anularAction}
              className="ml-auto"
              onSubmit={(e) => {
                if (cantidadSeleccionadas === 0) {
                  e.preventDefault();
                  return;
                }
                const texto =
                  cantidadSeleccionadas === 1
                    ? "¿Anular el turno seleccionado?"
                    : `¿Anular ${cantidadSeleccionadas} turnos?`;
                if (!window.confirm(texto)) e.preventDefault();
              }}
            >
              <input type="hidden" name="slug" value={slug} />
              {seleccionadas.map((turno) => (
                <input
                  key={turno.id}
                  type="hidden"
                  name="turno_ids"
                  value={turno.id}
                />
              ))}
              <button
                type="submit"
                disabled={cantidadSeleccionadas === 0 || anulando}
                className={CLASE_BOTON_ACCION}
              >
                {anulando
                  ? "Anulando…"
                  : `Anular seleccionadas (${cantidadSeleccionadas})`}
              </button>
            </form>
          </div>
          {anularState.error && (
            <p
              role="alert"
              className="m-0 mt-2 text-sm text-red-600 dark:text-red-400"
            >
              {anularState.error}
            </p>
          )}
        </Card>
      )}

      <Card className="overflow-hidden p-0">
        {reservas.length === 0 ? (
          <EmptyState
            title="Todavía no hay reservas online"
            description="Cuando un cliente reserve desde la página pública, va a aparecer acá."
          />
        ) : (
          reservas.map((turno) => {
            const telefono =
              telefonoClave(turno.telefono) ?? turno.telefono ?? "";
            return (
              <div
                key={turno.id}
                className="flex flex-col gap-2 border-b border-border/60 px-4 py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-start gap-3">
                  <input
                    type="checkbox"
                    checked={seleccionados.has(turno.id)}
                    onChange={() => alternarSeleccion(turno.id)}
                    aria-label={`Seleccionar turno de ${turno.cliente_nombre || "cliente"} del ${formatFecha(turno.fecha)} a las ${formatHora(turno.hora)}`}
                    className="mt-1 size-4 shrink-0"
                  />
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-accent-ink">
                        {formatHora(turno.hora)}
                      </span>
                      <span className="font-medium">
                        {turno.cliente_nombre || "Cliente"}
                      </span>
                      <span className="text-sm text-muted-foreground">
                        · {turno.servicio}
                      </span>
                      <span className="rounded-full bg-sky-500/15 px-2 py-0.5 text-xs font-medium text-sky-700 dark:text-sky-400">
                        Online
                      </span>
                      {nuevas.has(turno.id) && (
                        <span className="rounded-full bg-accent/15 px-2 py-0.5 text-xs font-medium text-accent-ink">
                          Nueva
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-xs text-muted-foreground">
                      {formatFecha(turno.fecha)} · {formatHora(turno.hora)}hs
                      {turno.duracion ? ` (${turno.duracion} min)` : ""} ·
                      Reservó{" "}
                      {turno.created_at
                        ? formatFechaHoraArgentina(turno.created_at)
                        : "—"}
                    </div>
                  </div>
                </div>
                <div className="flex shrink-0 items-center gap-2 sm:justify-end">
                  <span
                    className={cn("text-xs", claseEstadoTurno(turno.estado))}
                  >
                    {etiquetaEstadoTurno(turno.estado)}
                  </span>
                  {telefono && (
                    <button
                      type="button"
                      onClick={() =>
                        setBloqueo({
                          telefono,
                          nombre: turno.cliente_nombre || "",
                        })
                      }
                      className={CLASE_BOTON_ACCION}
                    >
                      Bloquear teléfono
                    </button>
                  )}
                </div>
              </div>
            );
          })
        )}
      </Card>

      {bloqueo && (
        <BloqueoTelefonoDialog
          key={bloqueo.telefono}
          slug={slug}
          telefono={bloqueo.telefono}
          nombre={bloqueo.nombre}
          onClose={() => setBloqueo(null)}
          onDone={(anulados) => {
            showToast?.(
              anulados > 0
                ? anulados === 1
                  ? "Teléfono bloqueado. Se anuló 1 turno."
                  : `Teléfono bloqueado. Se anularon ${anulados} turnos.`
                : "Teléfono bloqueado.",
            );
            setBloqueo(null);
            router.refresh();
          }}
        />
      )}
    </div>
  );
}
