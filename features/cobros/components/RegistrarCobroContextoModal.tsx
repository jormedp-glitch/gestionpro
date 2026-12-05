// features/cobros/components/RegistrarCobroContextoModal.tsx
//
// Cobro "en contexto" (peluquería/taller): registra un cobro imputado a un
// turno o a un equipo, sin tocar el plan/vence del cliente. El monto arranca
// con el precio del servicio y se puede ajustar al cobrar (product decision).

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  registrarCobroContexto,
  type CobroActionResult,
} from "@/features/cobros/actions/cobros";
import { Button } from "@/lib/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";

const MEDIOS_PAGO = [
  "efectivo",
  "transferencia",
  "mercadopago",
  "otro",
] as const;

function etiquetaMedioPago(medio: string): string {
  return medio.charAt(0).toUpperCase() + medio.slice(1);
}

export function RegistrarCobroContextoModal({
  slug,
  turnoId,
  equipoId,
  clienteId,
  montoInicial,
  conceptoInicial,
  onClose,
  onToast,
}: {
  slug: string;
  turnoId?: string;
  equipoId?: string;
  clienteId?: string | null;
  montoInicial?: number;
  conceptoInicial?: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [state, formAction, pending] = useActionState(registrarCobroContexto, {
    ok: false,
  } as CobroActionResult);
  const manejado = useRef(false);
  const [monto, setMonto] = useState(
    montoInicial != null ? String(montoInicial) : "",
  );
  const [concepto, setConcepto] = useState(conceptoInicial ?? "");
  const [medioPago, setMedioPago] = useState<string>("efectivo");
  const [fecha, setFecha] = useState(new Date().toISOString().split("T")[0]);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast("Cobro registrado ✓");
    onClose();
  }, [state, onToast, onClose]);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-w-[440px] p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          💵 Registrar cobro
        </DialogTitle>
        <DialogDescription>
          El precio se puede ajustar. Queda registrado en Caja del mes.
        </DialogDescription>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          {turnoId && <input type="hidden" name="turno_id" value={turnoId} />}
          {equipoId && (
            <input type="hidden" name="equipo_id" value={equipoId} />
          )}
          {clienteId && (
            <input type="hidden" name="cliente_id" value={clienteId} />
          )}
          <Input
            inputMode="decimal"
            required
            placeholder="Monto"
            aria-label="Monto"
            name="monto"
            value={monto}
            onChange={(e) => setMonto(e.target.value.replace(",", "."))}
          />
          <Input
            placeholder="Concepto (opcional)"
            aria-label="Concepto"
            name="concepto"
            value={concepto}
            onChange={(e) => setConcepto(e.target.value)}
          />
          <select
            name="medio_pago"
            aria-label="Medio de pago"
            value={medioPago}
            onChange={(e) => setMedioPago(e.target.value)}
            className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            {MEDIOS_PAGO.map((m) => (
              <option key={m} value={m}>
                {etiquetaMedioPago(m)}
              </option>
            ))}
          </select>
          <Input
            type="date"
            required
            aria-label="Fecha del cobro"
            name="fecha"
            value={fecha}
            onChange={(e) => setFecha(e.target.value)}
          />

          {!state.ok && state.error && (
            <p
              role="alert"
              className="m-0 text-sm text-red-600 dark:text-red-400"
            >
              {state.error}
            </p>
          )}

          <div className="mt-4 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              disabled={pending}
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
