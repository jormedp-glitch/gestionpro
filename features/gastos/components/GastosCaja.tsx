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
  CATEGORIAS_GASTO,
  construirMovimientos,
  desplazarAncla,
  enRango,
  iconoCategoriaGasto,
  rangoPeriodo,
  type CategoriaGasto,
  type PeriodoCaja,
} from "@/lib/domain/caja";
import {
  ICONO_MEDIO_PAGO,
  MEDIOS_PAGO,
  MEDIOS_PAGO_CARGA,
  etiquetaMedioPago,
  type MedioPago,
} from "@/lib/domain/medios-pago";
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
  const [state, formAction, pending] = useActionState(agregarGasto, {
    ok: false,
  } as GastoActionResult);
  const manejado = useRef(false);
  const [periodo, setPeriodo] = useState<PeriodoCaja>("mes");
  const [ancla, setAncla] = useState(hoy);
  const [categoria, setCategoria] = useState<CategoriaGasto>("Otros");
  const [detalle, setDetalle] = useState("");
  const [monto, setMonto] = useState("");
  const [fecha, setFecha] = useState(hoy);
  const [medioPago, setMedioPago] = useState<MedioPago>("efectivo");

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    showToast("Gasto registrado ✓");
    // Vuelve al estado "sin teclear" para cargar el siguiente gasto.
    setMonto("");
    setDetalle("");
    setCategoria("Otros");
    setFecha(hoy);
    setMedioPago("efectivo");
  }, [state, showToast, hoy]);

  const descripcion = detalle.trim()
    ? `${categoria} — ${detalle.trim()}`
    : categoria;
  const montoNumero = Number(monto);
  const montoValido =
    monto.trim() !== "" && Number.isFinite(montoNumero) && montoNumero > 0;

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

  // Franja "Por medio de pago": neto del período para cada medio. Sale de la
  // misma lista mergeada que la tabla, así que los totales cierran exacto.
  const porMedio = MEDIOS_PAGO.map((medio) => {
    const movimientos = movimientosPeriodo.filter(
      (m) => (m.medioPago ?? "efectivo") === medio,
    );
    const ingresos = movimientos
      .filter((m) => m.tipo === "ingreso")
      .reduce((total, m) => total + m.monto, 0);
    const gastos = movimientos
      .filter((m) => m.tipo === "gasto")
      .reduce((total, m) => total + m.monto, 0);
    return { medio, ingresos, gastos, neto: ingresos - gastos };
  });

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
        <div className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
          Por medio de pago
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Neto del período (ingresos − gastos)
        </p>
        <div
          role="region"
          aria-label="Por medio de pago"
          className="grid grid-cols-2 gap-2 sm:grid-cols-5"
        >
          {porMedio.map(({ medio, ingresos, gastos, neto: netoMedio }) => (
            <div
              key={medio}
              className="rounded-xl border border-border bg-background p-3"
            >
              <div className="flex items-center gap-1 text-[0.65rem] uppercase tracking-wide text-muted-foreground">
                <span aria-hidden="true">{ICONO_MEDIO_PAGO[medio]}</span>
                <span>{etiquetaMedioPago(medio)}</span>
              </div>
              <div
                className={cn(
                  "mt-1 font-serif text-sm font-bold sm:text-base",
                  netoMedio >= 0
                    ? "text-emerald-700 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400",
                )}
              >
                {formatARS(netoMedio)}
              </div>
              <div className="mt-0.5 text-[0.6rem] text-muted-foreground">
                +{formatARS(ingresos)} / −{formatARS(gastos)}
              </div>
            </div>
          ))}
        </div>
      </Card>

      <Card className="mb-5 p-4 sm:p-6">
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="descripcion" value={descripcion} />
          <input type="hidden" name="categoria" value={categoria} />
          <input type="hidden" name="medio_pago" value={medioPago} />

          <div>
            <div className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
              Categoría
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
              {CATEGORIAS_GASTO.map((c) => {
                const activo = categoria === c;
                return (
                  <button
                    key={c}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => setCategoria(c)}
                    className={cn(
                      "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 p-3 text-xs font-medium transition",
                      activo
                        ? "border-accent bg-accent/15 text-accent-ink"
                        : "border-border bg-background text-muted-foreground hover:bg-muted/50",
                    )}
                  >
                    <span aria-hidden="true" className="text-xl">
                      {iconoCategoriaGasto(c)}
                    </span>
                    {c}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="grid gap-3 sm:grid-cols-[1fr_180px]">
            <div>
              <label
                htmlFor="gasto-monto"
                className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
              >
                Monto
              </label>
              <Input
                id="gasto-monto"
                name="monto"
                inputMode="numeric"
                pattern="[0-9]*"
                placeholder="Monto $"
                aria-label="Monto del gasto"
                value={monto}
                onChange={(e) => setMonto(e.target.value.replace(/\D/g, ""))}
              />
              <div className="mt-2 flex gap-2">
                {[1000, 5000, 10000].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setMonto(String(n))}
                    className="flex-1 cursor-pointer rounded-lg border border-border px-2 py-1.5 text-xs text-muted-foreground hover:bg-muted/50"
                  >
                    {formatARS(n)}
                  </button>
                ))}
              </div>
              {monto !== "" && !montoValido && (
                <p className="mt-1 text-xs text-red-600 dark:text-red-400">
                  El monto debe ser mayor a 0.
                </p>
              )}
            </div>
            <div>
              <label
                htmlFor="gasto-fecha"
                className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
              >
                Fecha
              </label>
              <Input
                id="gasto-fecha"
                type="date"
                name="fecha"
                value={fecha}
                onChange={(e) => setFecha(e.target.value)}
                aria-label="Fecha del gasto"
              />
            </div>
          </div>

          <div>
            <div className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
              Medio de pago
            </div>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              {MEDIOS_PAGO_CARGA.map((m) => {
                const activo = medioPago === m;
                return (
                  <button
                    key={m}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => setMedioPago(m)}
                    className={cn(
                      "flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border-2 px-3 py-2.5 text-xs font-medium transition",
                      activo
                        ? "border-accent bg-accent/15 text-accent-ink"
                        : "border-border bg-background text-muted-foreground hover:bg-muted/50",
                    )}
                  >
                    <span aria-hidden="true">{ICONO_MEDIO_PAGO[m]}</span>
                    {etiquetaMedioPago(m)}
                  </button>
                );
              })}
            </div>
          </div>

          <div>
            <label
              htmlFor="gasto-detalle"
              className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
            >
              Detalle (opcional)
            </label>
            <Input
              id="gasto-detalle"
              placeholder="Ej: café, clavos, pintura..."
              aria-label="Detalle del gasto"
              value={detalle}
              onChange={(e) => setDetalle(e.target.value)}
            />
          </div>

          <p className="text-xs text-muted-foreground">
            Se guarda como:{" "}
            <span className="font-medium text-foreground">{descripcion}</span>
          </p>

          {!state.ok && state.error && (
            <p className="text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}

          <Button
            type="submit"
            variant="accent"
            disabled={pending || !montoValido}
            className="h-11 w-full whitespace-nowrap rounded-[10px] text-sm font-bold sm:w-auto"
          >
            {pending ? "Guardando..." : "+ Agregar gasto"}
          </Button>
        </form>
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
