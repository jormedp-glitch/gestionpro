// features/reparaciones/components/CobrarReparacionModal.tsx
//
// Modal de cobro de una reparación. Registra un cobro imputado al equipo
// (equipo_id) sin cambiar su estado: el monto arranca en el saldo pendiente y
// se puede bajar para cargar una seña, pero nunca supera el saldo.
//
// En modo "entregar" funciona como "Cobrar y entregar": cobra el saldo
// restante (un solo cobro) y recién entonces marca el equipo como entregado.
// El concepto y la fecha los resuelve la Server Action.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  cobrarYEntregar,
  registrarCobroReparacion,
} from "@/features/reparaciones/actions/reparaciones";
import type { ActionResult } from "@/features/reparaciones/actions/reparaciones";
import { formatARS } from "@/lib/domain/formato";
import { MEDIOS_PAGO_CARGA, etiquetaMedioPago } from "@/lib/domain/medios-pago";
import { Button } from "@/lib/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";

export function CobrarReparacionModal({
  slug,
  equipoId,
  saldo,
  numeroOrden,
  modo = "cobro",
  onClose,
  onToast,
}: {
  slug: string;
  equipoId: string;
  /** Saldo pendiente actual (presupuesto − cobros); nunca negativo. */
  saldo: number;
  numeroOrden: string;
  /**
   * "cobro" registra una seña/saldo; "entregar" cobra el saldo y entrega;
   * "revision" cobra la revisión de un equipo sin presupuesto (monto libre).
   */
  modo?: "cobro" | "entregar" | "revision";
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [stateCobro, actionCobro, pendingCobro] = useActionState(
    registrarCobroReparacion,
    { ok: false } as ActionResult,
  );
  const [stateEntrega, actionEntrega, pendingEntrega] = useActionState(
    cobrarYEntregar,
    { ok: false } as ActionResult,
  );
  const esEntrega = modo === "entregar";
  const esRevision = modo === "revision";
  const state = esEntrega ? stateEntrega : stateCobro;
  const action = esEntrega ? actionEntrega : actionCobro;
  const pending = esEntrega ? pendingEntrega : pendingCobro;

  // Revisión: monto libre (arranca vacío). Cobro/entrega: arranca en el saldo.
  const [monto, setMonto] = useState(esRevision ? "" : String(saldo));
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast(
      esEntrega
        ? "Cobrado y entregado ✓"
        : esRevision
          ? "Revisión cobrada ✓"
          : "Cobro registrado ✓",
    );
    onClose();
  }, [state, esEntrega, esRevision, onToast, onClose]);

  const valor = Number(monto);
  const montoValido = esEntrega
    ? saldo > 0
    : esRevision
      ? Number.isFinite(valor) && valor > 0
      : Number.isFinite(valor) && valor > 0 && valor <= saldo;

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-[420px] overflow-y-auto p-6">
        <DialogTitle className="font-serif text-[1.2rem]">
          {esEntrega
            ? "💵 Cobrar y entregar"
            : esRevision
              ? "💵 Cobrar revisión"
              : "💵 Cobrar reparación"}
        </DialogTitle>
        <p className="text-sm text-muted-foreground">
          {esRevision
            ? `N° ${numeroOrden} · La revisión cuenta como seña`
            : `N° ${numeroOrden} · Saldo ${formatARS(saldo)}`}
        </p>
        <form action={action} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="equipo_id" value={equipoId} />
          {esRevision && <input type="hidden" name="es_revision" value="1" />}
          <div>
            <label
              htmlFor="cobro-monto"
              className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
            >
              {esEntrega
                ? "Saldo a cobrar"
                : esRevision
                  ? "Monto de la revisión"
                  : "Monto a cobrar"}
            </label>
            <Input
              id="cobro-monto"
              type="number"
              name="monto"
              inputMode="decimal"
              min="1"
              max={esRevision ? undefined : saldo}
              step="0.01"
              aria-label="Monto a cobrar"
              value={monto}
              readOnly={esEntrega}
              onChange={(e) => setMonto(e.target.value)}
            />
            <p className="mt-1 text-xs text-muted-foreground">
              {esEntrega
                ? "Se cobra el saldo completo y el equipo pasa a Entregado."
                : esRevision
                  ? "Cuenta como seña: se descuenta si después cargás un presupuesto."
                  : "Por defecto el saldo. Podés cobrar una seña menor."}
            </p>
          </div>
          <div>
            <label
              htmlFor="cobro-medio"
              className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
            >
              Medio de pago
            </label>
            <select
              id="cobro-medio"
              name="medio_pago"
              defaultValue="efectivo"
              aria-label="Medio de pago"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {MEDIOS_PAGO_CARGA.map((medio) => (
                <option key={medio} value={medio}>
                  {etiquetaMedioPago(medio)}
                </option>
              ))}
            </select>
          </div>
          {!state.ok && state.error && (
            <p className="m-0 text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}
          <div className="mt-2 flex justify-end gap-2">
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
              disabled={pending || !montoValido}
              className="rounded-[10px] font-bold"
            >
              {pending
                ? "Guardando..."
                : esEntrega
                  ? "Cobrar y entregar"
                  : esRevision
                    ? "Cobrar revisión"
                    : "Cobrar"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
