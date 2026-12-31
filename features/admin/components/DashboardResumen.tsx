// features/admin/components/DashboardResumen.tsx
//
// Vista dashboard / resumen (client component). Recibe los datos y totales ya
// calculados en el Server Component shell (R8). No escribe: el alta de turnos
// abre el modal del feature turnos y el WhatsApp de cobro usa `mensajeCobro`
// (variante canónica A6) con el builder del dominio (R4).

"use client";

import { mensajeCobro } from "@/lib/domain/mensajes";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { agruparTurnosPorDia } from "@/lib/domain/agenda";
import { claseEstadoTurno } from "@/lib/domain/estados-turno";
import { etiquetaEstadoTurno } from "@/lib/domain/turnos";
import { formatARS, formatFecha, formatHora } from "@/lib/domain/formato";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { cn } from "@/lib/ui/utils";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Cliente } from "@/features/clientes/data/clientes";

export function DashboardResumen({
  clientes,
  turnosHoy,
  turnosSemana,
  activos,
  ingresoMes,
  gastosMes,
  hoy,
  negocioNombre,
  onNuevoTurno,
  turnosSinCerrar = 0,
  onIrAgenda,
}: {
  clientes: Cliente[];
  turnosHoy: Turno[];
  /** Turnos de los próximos 7 días (issue #187), ya filtrados y ordenados. */
  turnosSemana: Turno[];
  activos: number;
  ingresoMes: number;
  gastosMes: number;
  hoy: string;
  negocioNombre: string;
  onNuevoTurno: () => void;
  /** Turnos confirmados ya vencidos sin resolver (alerta del dashboard). */
  turnosSinCerrar?: number;
  /** Si viene, la alerta de "sin cerrar" enlaza a la Agenda. */
  onIrAgenda?: () => void;
}) {
  const neto = ingresoMes - gastosMes;
  const clientesConAdeuda = clientes.filter((c) => c.estado !== "activo");
  // Issue #187: la card de turnos pasa de "solo hoy" a la semana agrupada por
  // día. Desde #189 todos los rubros tienen además la Agenda navegable.
  const gruposSemana = agruparTurnosPorDia(turnosSemana, hoy);

  const kpis: Array<[string, string, string, string]> = [
    [
      String(activos),
      "✅",
      "Activos",
      "text-emerald-700 dark:text-emerald-400",
    ],
    [String(turnosHoy.length), "📅", "Turnos hoy", "text-accent-ink"],
    [
      formatARS(ingresoMes),
      "💰",
      "Ingreso mes",
      "text-blue-600 dark:text-blue-400",
    ],
    [
      formatARS(neto),
      "📊",
      "Neto mes",
      neto >= 0
        ? "text-emerald-700 dark:text-emerald-400"
        : "text-red-600 dark:text-red-400",
    ],
  ];

  return (
    <div>
      <h1 className="mb-5 font-serif text-[1.6rem]">
        Resumen — {formatFecha(hoy)}
      </h1>
      {onIrAgenda && turnosSinCerrar > 0 && (
        <button
          type="button"
          onClick={onIrAgenda}
          className="mb-4 w-full cursor-pointer rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-left text-sm font-medium text-amber-700 dark:text-amber-400"
        >
          ⚠️ {turnosSinCerrar} {turnosSinCerrar === 1 ? "turno" : "turnos"} sin
          cerrar · marcalos Atendido o No vino en la Agenda
        </button>
      )}
      <div className="mb-5 grid grid-cols-4 gap-4">
        {kpis.map(([v, i, l, c]) => (
          <Card key={l} className="p-5 text-center">
            <div className="mb-1 text-2xl">{i}</div>
            <div className={cn("font-serif text-[1.4rem] font-bold", c)}>
              {v}
            </div>
            <div className="mt-0.5 text-xs text-muted-foreground">{l}</div>
          </Card>
        ))}
      </div>
      <Card className="mb-5 p-6">
        <div className="mb-4 text-xs uppercase tracking-wider text-muted-foreground">
          📅 Próximos 7 días
        </div>
        {gruposSemana.length === 0 && (
          <p className="py-4 text-center text-muted-foreground">
            Sin turnos en los próximos 7 días
          </p>
        )}
        {gruposSemana.map((grupo) => (
          <div key={grupo.fecha} className="mt-4 first:mt-0">
            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-muted-foreground">
              {grupo.etiqueta}
            </div>
            {grupo.turnos.map((t) => (
              <div
                key={t.id}
                className="flex items-center justify-between border-b border-border/60 py-2.5"
              >
                <div>
                  <span className="mr-3 font-bold text-accent-ink">
                    {formatHora(t.hora)}
                  </span>
                  {/* Mismo criterio que la agenda (#179): 📌 compromiso interno
                      sin teléfono, 👤 con teléfono para avisar. */}
                  {t.telefono ? "👤" : "📌"} {t.cliente_nombre} · {t.servicio}
                  {t.origen === "online" && (
                    <span className="ml-2 rounded-full bg-sky-500/15 px-2 py-0.5 text-[0.65rem] font-medium text-sky-700 dark:text-sky-400">
                      Online
                    </span>
                  )}
                </div>
                {/* Color por estado (#190), compartido con la agenda. */}
                <span className={cn("text-xs", claseEstadoTurno(t.estado))}>
                  {etiquetaEstadoTurno(t.estado)}
                </span>
              </div>
            ))}
          </div>
        ))}
        <Button
          variant="accent"
          onClick={onNuevoTurno}
          className="mt-4 font-bold"
        >
          + Nuevo turno
        </Button>
      </Card>
      {clientesConAdeuda.length > 0 && (
        <Card className="border-amber-400/25 p-6">
          <div className="mb-4 text-xs uppercase tracking-wider text-amber-700 dark:text-amber-400">
            ⚡ Alertas de cobro
          </div>
          {clientesConAdeuda.map((c) => {
            const telefono = c.telefono;
            return (
              <div
                key={c.id}
                className="flex items-center justify-between border-b border-border/60 py-2.5"
              >
                <span>
                  {c.nombre} · {c.plan}
                </span>
                <div className="flex items-center gap-3">
                  <span className="font-bold text-accent-ink">
                    {formatARS(c.cuota)}
                  </span>
                  {telefono && (
                    <button
                      onClick={() =>
                        window.open(
                          buildWhatsAppLink(
                            telefono,
                            mensajeCobro(negocioNombre, c.nombre),
                          ),
                          "_blank",
                        )
                      }
                      className="cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                    >
                      📲 WA
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </Card>
      )}
    </div>
  );
}
