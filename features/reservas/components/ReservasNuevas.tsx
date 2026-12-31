// features/reservas/components/ReservasNuevas.tsx
//
// Sección "Reservas nuevas" del dashboard (Ronda 10). Lista los turnos con
// origen 'online' (más recientes primero) y, al abrirse, llama a la Server
// Action `marcarReservasVistas` que guarda `reservas_vistas_hasta` en
// `negocios.config` y limpia el contador del menú. No carga al montar el
// dashboard: solo cuando el dueño abre esta sección.

"use client";

import { useEffect } from "react";
import { marcarReservasVistas } from "@/features/reservas/actions/reservas";
import { contarReservasNuevas, esTurnoOnline } from "@/lib/domain/reservas";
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

export function ReservasNuevas({
  slug,
  turnos,
  vistasHasta,
  onVistas,
}: {
  slug: string;
  turnos: Turno[];
  /** `reservas_vistas_hasta` previo: marca cuáles son "nuevas" en la lista. */
  vistasHasta: string | null;
  /** Callback para limpiar el contador del menú tras marcar vistas. */
  onVistas?: () => void;
}) {
  useEffect(() => {
    let activo = true;
    void marcarReservasVistas(slug).then((resultado) => {
      if (activo && resultado.ok) onVistas?.();
    });
    return () => {
      activo = false;
    };
  }, [slug, onVistas]);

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

  return (
    <div>
      <h1 className="mb-1 font-serif text-[1.6rem]">Reservas nuevas</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Turnos que los clientes reservaron solos desde la página pública.
        {cantidadNuevas > 0
          ? ` ${cantidadNuevas} ${cantidadNuevas === 1 ? "nueva" : "nuevas"} sin ver.`
          : " Ya viste todas."}
      </p>

      <Card className="overflow-hidden p-0">
        {reservas.length === 0 ? (
          <EmptyState
            title="Todavía no hay reservas online"
            description="Cuando un cliente reserve desde la página pública, va a aparecer acá."
          />
        ) : (
          reservas.map((turno) => (
            <div
              key={turno.id}
              className="flex flex-col gap-2 border-b border-border/60 px-4 py-4 last:border-0 sm:flex-row sm:items-center sm:justify-between"
            >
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
                  {turno.duracion ? ` (${turno.duracion} min)` : ""} · Reservó{" "}
                  {turno.created_at
                    ? formatFechaHoraArgentina(turno.created_at)
                    : "—"}
                </div>
              </div>
              <span className={cn("text-xs", claseEstadoTurno(turno.estado))}>
                {etiquetaEstadoTurno(turno.estado)}
              </span>
            </div>
          ))
        )}
      </Card>
    </div>
  );
}
