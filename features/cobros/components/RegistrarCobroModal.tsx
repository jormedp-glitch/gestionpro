// features/cobros/components/RegistrarCobroModal.tsx
//
// Shared payment fields; only the client membership flow renews a plan.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { MEDIOS_PAGO, etiquetaMedioPago } from "@/lib/domain/medios-pago";
import { estadoPorVencimiento } from "@/lib/domain/cuotas";
import { formatFecha, hoyArgentina } from "@/lib/domain/formato";
import {
  registrarCobro,
  registrarPagoAlumno,
} from "@/features/cobros/actions/cobros";
import type { CobroActionResult } from "@/features/cobros/actions/cobros";
import { Button } from "@/lib/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/lib/ui/select";

interface FormularioCobro {
  monto: string;
  concepto: string;
  medioPago: string;
  fecha: string;
}

type CobroProps = {
  slug: string;
  onClose: () => void;
  onToast: (msg: string) => void;
  /** Prefill opcional para cobrar sin tipear (p. ej. cuota del alumno). */
  montoInicial?: number;
  conceptoInicial?: string;
  /** Vencimiento del cliente: habilita el aviso de "ya pagó". */
  vence?: string | null;
  /** Fecha de hoy (Argentina); default hoyArgentina(). */
  hoy?: string;
} & (
  | { clienteId: string; clienteNombre: string }
  | {
      pagoId: string;
      alumnos: Array<{ id: string; nombre: string }>;
    }
);

export function RegistrarCobroModal(props: CobroProps) {
  const { slug, onClose, onToast } = props;
  const pagoAlumno = "alumnos" in props;
  const [alumnoId, setAlumnoId] = useState("");
  const [state, formAction, pending] = useActionState(
    pagoAlumno ? registrarPagoAlumno : registrarCobro,
    {
      ok: false,
    } as CobroActionResult,
  );
  const [form, setForm] = useState<FormularioCobro>({
    monto: props.montoInicial != null ? String(props.montoInicial) : "",
    concepto: props.conceptoInicial ?? "",
    medioPago: "efectivo",
    fecha: props.hoy ?? hoyArgentina(),
  });
  // Idempotencia: un id por apertura del modal viaja como PK del cobro. Un
  // doble click o reintento hace que la DB rechace el duplicado (23505).
  const [cobroId] = useState(() => crypto.randomUUID());
  // Aviso "ya pagó": solo para el cobro de cuota (no para pagos de clase).
  const estadoCuota = estadoPorVencimiento(
    props.vence ?? null,
    props.hoy ?? hoyArgentina(),
  );
  const debeAdvertir =
    !pagoAlumno && Boolean(props.vence) && estadoCuota === "activo";
  const [mostrarAviso, setMostrarAviso] = useState(false);
  const avisoConfirmado = useRef(false);
  const formRef = useRef<HTMLFormElement>(null);
  const manejado = useRef(false);

  function setCampo<K extends keyof FormularioCobro>(
    campo: K,
    valor: FormularioCobro[K],
  ) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast(pagoAlumno ? "Pago registrado" : "Cobro registrado ✓");
    onClose();
  }, [state, onToast, onClose, pagoAlumno]);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-w-[480px] p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          {pagoAlumno ? "Registrar pago" : "💵 Registrar cobro"}
        </DialogTitle>
        <DialogDescription>
          {pagoAlumno
            ? "El pago se incluye en Caja y no modifica el vencimiento de la cuota."
            : props.clienteNombre}
        </DialogDescription>
        <form
          ref={formRef}
          action={formAction}
          onSubmit={(e) => {
            if (debeAdvertir && !avisoConfirmado.current) {
              e.preventDefault();
              setMostrarAviso(true);
            }
          }}
          className="flex flex-col gap-3"
        >
          <input type="hidden" name="slug" value={slug} />
          {!pagoAlumno && (
            <input type="hidden" name="cobro_id" value={cobroId} />
          )}
          {pagoAlumno && (
            <>
              <input type="hidden" name="pago_id" value={props.pagoId} />
              <Select
                value={alumnoId}
                onValueChange={(id) => {
                  if (id) setAlumnoId(id);
                }}
                disabled={pending}
              >
                <SelectTrigger aria-label="Alumno">
                  <SelectValue placeholder="Seleccionar alumno" />
                </SelectTrigger>
                <SelectContent>
                  {props.alumnos.map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.nombre}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </>
          )}
          <input
            type="hidden"
            name="cliente_id"
            value={pagoAlumno ? alumnoId : props.clienteId}
          />
          <input type="hidden" name="medio_pago" value={form.medioPago} />
          <Input
            inputMode="decimal"
            required
            placeholder="Monto"
            aria-label="Monto"
            name="monto"
            value={form.monto}
            onChange={(e) =>
              setCampo("monto", e.target.value.replace(",", "."))
            }
          />
          <Input
            placeholder={
              pagoAlumno
                ? "Concepto (opcional)"
                : "Concepto (ej: cuota mensual)"
            }
            aria-label="Concepto"
            name="concepto"
            value={form.concepto}
            onChange={(e) => setCampo("concepto", e.target.value)}
          />
          <Select
            value={form.medioPago}
            onValueChange={(v) => {
              if (v) setCampo("medioPago", v);
            }}
          >
            <SelectTrigger aria-label="Medio de pago">
              <SelectValue placeholder="Medio de pago" />
            </SelectTrigger>
            <SelectContent>
              {MEDIOS_PAGO.map((m) => (
                <SelectItem key={m} value={m}>
                  {etiquetaMedioPago(m)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Input
            type="date"
            required
            aria-label="Fecha del cobro"
            name="fecha"
            value={form.fecha}
            onChange={(e) => setCampo("fecha", e.target.value)}
          />

          {!state.ok && state.error && (
            <p
              role="alert"
              className="m-0 text-sm text-red-600 dark:text-red-400"
            >
              {state.error}
            </p>
          )}

          {mostrarAviso && props.vence && (
            <div className="rounded-lg border border-amber-400/40 bg-amber-50 p-3 text-sm text-amber-800 dark:bg-amber-400/10 dark:text-amber-200">
              <p className="m-0">
                Este alumno ya pagó y vence el {formatFecha(props.vence)}. Si
                cobrás de nuevo se corre un período más. ¿Cobrar igual?
              </p>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button
                  type="button"
                  variant="accent"
                  size="sm"
                  onClick={() => {
                    avisoConfirmado.current = true;
                    setMostrarAviso(false);
                    formRef.current?.requestSubmit();
                  }}
                  className="rounded-[10px] font-bold"
                >
                  Cobrar igual
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => setMostrarAviso(false)}
                  className="rounded-[10px]"
                >
                  Cancelar
                </Button>
              </div>
            </div>
          )}

          {/* Mientras el aviso "ya pagó" está visible, el pie del modal se
              oculta: la decisión se toma con "Cobrar igual" / "Cancelar" del
              aviso. Al cancelar el aviso vuelve el formulario con sus botones. */}
          {!mostrarAviso && (
            <div className="mt-5 flex justify-end gap-3">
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
                disabled={pending || (pagoAlumno && !alumnoId)}
                className="rounded-[10px] font-bold"
              >
                {pending ? "Guardando..." : "Guardar"}
              </Button>
            </div>
          )}
        </form>
      </DialogContent>
    </Dialog>
  );
}
