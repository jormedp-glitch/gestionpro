// features/gastos/components/GastosCaja.tsx
//
// Caja / gastos (client component). Recibe TODO el historial de cobros y
// gastos ya leído en el Server Component (R8) y filtra en memoria por período:
// Hoy / Semana / Mes. Las escrituras (agregar/anular) pasan por Server
// Actions (R9). En el Paso C la lista se unifica (ingresos + gastos); en este
// paso la lista visible sigue siendo de gastos, pero los KPIs ya usan el
// período elegido para ambos.
//
// No hay queries propias: las cargas de `cobros`/`gastos` son completas en
// app/[slug]/page.tsx (sin .limit ni filtro de fecha), así que el selector
// puede navegar meses anteriores sin ampliar la carga.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { agregarGasto, eliminarGasto } from "@/features/gastos/actions/gastos";
import type { GastoActionResult } from "@/features/gastos/actions/gastos";
import {
  construirMovimientos,
  desplazarAncla,
  enRango,
  etiquetaMedioPago,
  rangoPeriodo,
  type PeriodoCaja,
} from "@/lib/domain/caja";
import { formatARS, formatFecha } from "@/lib/domain/formato";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";
import { cn } from "@/lib/ui/utils";
import type { Cobro } from "@/features/cobros/data/cobros";
import type { Gasto } from "@/features/gastos/data/gastos";

const PERIODOS: Array<{ valor: PeriodoCaja; etiqueta: string }> = [
  { valor: "hoy", etiqueta: "Hoy" },
  { valor: "semana", etiqueta: "Semana" },
  { valor: "mes", etiqueta: "Mes" },
];

/**
 * Botón "Anular": borra el gasto vía Server Action con confirmación explícita.
 *
 * No existe `gastos.anulada`, así que no se puede dejar tachado sin una
 * migración: la operación real sigue siendo un delete. La UI usa el verbo
 * "Anular" y pide confirmación para que no se borre por error desde la Caja.
 */
function AnularGastoBoton({
  slug,
  gastoId,
  descripcion,
  showToast,
}: {
  slug: string;
  gastoId: string;
  descripcion: string;
  showToast: (msg: string) => void;
}) {
  const [state, formAction] = useActionState(eliminarGasto, {
    ok: false,
  } as GastoActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    showToast("Anulado");
  }, [state, showToast]);

  return (
    <form action={formAction}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="gasto_id" value={gastoId} />
      <button
        type="submit"
        aria-label={`Anular ${descripcion}`}
        onClick={(e) => {
          if (!window.confirm("¿Anular este movimiento?")) e.preventDefault();
        }}
        className="cursor-pointer rounded-lg border border-red-400/25 bg-red-400/10 px-3 py-1.5 text-xs text-red-600 dark:text-red-400"
      >
        Anular
      </button>
    </form>
  );
}

export function GastosCaja({
  slug,
  gastos,
  cobros,
  hoy,
  showToast,
}: {
  slug: string;
  gastos: Gasto[];
  cobros: Cobro[];
  hoy: string;
  showToast: (msg: string) => void;
}) {
  const [state, formAction] = useActionState(agregarGasto, {
    ok: false,
  } as GastoActionResult);
  const manejado = useRef(false);
  const [periodo, setPeriodo] = useState<PeriodoCaja>("mes");
  const [ancla, setAncla] = useState(hoy);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    showToast("Gasto registrado ✓");
  }, [state, showToast]);

  const rango = rangoPeriodo(periodo, ancla);
  const gastosPeriodo = gastos.filter((g) =>
    enRango(g.fecha || "", rango.desde, rango.hasta),
  );
  const cobrosPeriodo = cobros.filter((c) =>
    enRango(c.fecha, rango.desde, rango.hasta),
  );
  // La lista y los KPIs salen de la MISMA colección mergeada: la suma de los
  // importes visibles coincide exactamente con los totales del período.
  const movimientosPeriodo = construirMovimientos(cobrosPeriodo, gastosPeriodo);
  const ingresoPeriodo = movimientosPeriodo
    .filter((m) => m.tipo === "ingreso")
    .reduce((total, m) => total + m.monto, 0);
  const gastoPeriodo = movimientosPeriodo
    .filter((m) => m.tipo === "gasto")
    .reduce((total, m) => total + m.monto, 0);
  const neto = ingresoPeriodo - gastoPeriodo;

  const kpis: Array<[string, string, string]> = [
    [
      formatARS(ingresoPeriodo),
      "Ingresos",
      "text-emerald-700 dark:text-emerald-400",
    ],
    [formatARS(gastoPeriodo), "Gastos", "text-red-600 dark:text-red-400"],
    [
      formatARS(neto),
      "Neto",
      neto >= 0
        ? "text-emerald-700 dark:text-emerald-400"
        : "text-red-600 dark:text-red-400",
    ],
  ];

  return (
    <div>
      <h1 className="mb-4 font-serif text-[1.6rem]">💸 Caja</h1>

      {/* Selector de período: Hoy / Semana / Mes + flechas. */}
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div
          className="flex gap-1 rounded-xl border border-border p-1"
          role="group"
          aria-label="Período de la caja"
        >
          {PERIODOS.map(({ valor, etiqueta }) => {
            const activo = periodo === valor;
            return (
              <button
                key={valor}
                type="button"
                aria-pressed={activo}
                onClick={() => {
                  setPeriodo(valor);
                  setAncla(hoy);
                }}
                className={cn(
                  "cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
                  activo
                    ? "bg-accent/15 text-accent-ink"
                    : "text-muted-foreground",
                )}
              >
                {etiqueta}
              </button>
            );
          })}
        </div>
        <div className="flex w-full min-w-0 items-center gap-2 sm:w-auto">
          <button
            type="button"
            aria-label="Período anterior"
            onClick={() => setAncla(desplazarAncla(periodo, ancla, -1))}
            className="shrink-0 cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
          >
            ◀
          </button>
          <span
            aria-live="polite"
            className="min-w-0 flex-1 text-center text-xs font-medium sm:text-sm"
          >
            {rango.etiqueta}
          </span>
          <button
            type="button"
            aria-label="Período siguiente"
            onClick={() => setAncla(desplazarAncla(periodo, ancla, 1))}
            className="shrink-0 cursor-pointer rounded-lg border border-border px-2.5 py-1.5 text-xs text-muted-foreground"
          >
            ▶
          </button>
        </div>
      </div>

      {/* KPIs del período: 3 columnas también en celular, con texto compacto. */}
      <div className="mb-5 grid grid-cols-3 gap-2 sm:gap-4">
        {kpis.map(([valor, etiqueta, c]) => (
          <Card key={etiqueta} className="p-3 text-center sm:p-5">
            <div
              className={cn(
                "font-serif text-[1rem] font-bold sm:text-[1.3rem]",
                c,
              )}
            >
              {valor}
            </div>
            <div className="mt-1 text-[0.65rem] text-muted-foreground sm:text-xs">
              {etiqueta}
            </div>
          </Card>
        ))}
      </div>

      <Card className="mb-5 p-4 sm:p-6">
        <form
          action={formAction}
          className="grid grid-cols-1 items-end gap-3 sm:grid-cols-[1fr_140px_120px_auto]"
        >
          <input type="hidden" name="slug" value={slug} />
          <Input
            placeholder="Descripción"
            name="descripcion"
            aria-label="Descripción del gasto"
          />
          <Input
            type="number"
            placeholder="Monto $"
            name="monto"
            aria-label="Monto del gasto"
          />
          <Input
            type="date"
            name="fecha"
            defaultValue={hoy}
            aria-label="Fecha del gasto"
          />
          <Button
            type="submit"
            variant="accent"
            className="h-10 w-full whitespace-nowrap rounded-[10px] font-bold sm:w-auto"
          >
            + Agregar
          </Button>
        </form>
        {!state.ok && state.error && (
          <p className="mt-3 text-sm text-red-600 dark:text-red-400">
            {state.error}
          </p>
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        {movimientosPeriodo.length === 0 && (
          <EmptyState title="Todavía no hay movimientos en este período" />
        )}
        {movimientosPeriodo.map((m) => {
          const esIngreso = m.tipo === "ingreso";
          return (
            <div
              key={`${m.tipo}-${m.id}`}
              className="flex items-center justify-between gap-3 border-b border-border/60 px-4 py-3"
            >
              <div className="flex min-w-0 items-center gap-3">
                <span aria-hidden="true" className="shrink-0 text-lg">
                  {m.icono}
                </span>
                <div className="min-w-0">
                  <div className="truncate text-sm">{m.descripcion}</div>
                  <div className="text-xs text-muted-foreground">
                    {formatFecha(m.fecha)}
                    {m.medioPago ? ` · ${etiquetaMedioPago(m.medioPago)}` : ""}
                  </div>
                </div>
              </div>
              <div className="flex shrink-0 items-center gap-3">
                <span
                  className={cn(
                    "font-bold",
                    esIngreso
                      ? "text-emerald-700 dark:text-emerald-400"
                      : "text-red-600 dark:text-red-400",
                  )}
                >
                  {esIngreso ? "+" : "−"} {formatARS(m.monto)}
                </span>
                {/* Los ingresos son de solo lectura: anular un cobro
                    desincronizaría la cuota/vence del cliente. */}
                {!esIngreso && (
                  <AnularGastoBoton
                    slug={slug}
                    gastoId={m.id}
                    descripcion={m.descripcion}
                    showToast={showToast}
                  />
                )}
              </div>
            </div>
          );
        })}
      </Card>
    </div>
  );
}
