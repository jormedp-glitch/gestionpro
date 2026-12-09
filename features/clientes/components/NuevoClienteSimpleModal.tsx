// features/clientes/components/NuevoClienteSimpleModal.tsx
//
// Alta simple de cliente para peluquería (pay-per-service): solo nombre,
// teléfono y email. NO pide plan/cuota/vence porque ese rubro no maneja
// membresía. Usa la Server Action `agregarClienteSimple` y cierra al confirmar.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { agregarClienteSimple } from "@/features/clientes/actions/clientes";
import type { ClienteActionResult } from "@/features/clientes/actions/clientes";
import { Button } from "@/lib/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";
import { telefonoIncompleto } from "@/lib/domain/wa";

interface FormularioClienteSimple {
  nombre: string;
  telefono: string;
  email: string;
}

export function NuevoClienteSimpleModal({
  slug,
  onClose,
  onToast,
}: {
  slug: string;
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const [state, formAction, pending] = useActionState(agregarClienteSimple, {
    ok: false,
  } as ClienteActionResult);
  const [form, setForm] = useState<FormularioClienteSimple>({
    nombre: "",
    telefono: "",
    email: "",
  });
  const manejado = useRef(false);

  function setCampo<K extends keyof FormularioClienteSimple>(
    campo: K,
    valor: FormularioClienteSimple[K],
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
    onToast("Cliente agregado ✓");
    onClose();
  }, [state, onToast, onClose]);

  // Aviso no bloqueante: el teléfono parece incompleto.
  const telIncompleto = telefonoIncompleto(form.telefono);

  return (
    <Dialog open onOpenChange={(open) => !open && !pending && onClose()}>
      <DialogContent className="max-w-[440px] p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          + Nuevo cliente
        </DialogTitle>
        <DialogDescription>
          Solo el contacto: la peluquería cobra por servicio (sin plan ni
          cuota).
        </DialogDescription>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          <Input
            placeholder="Nombre"
            aria-label="Nombre del cliente"
            name="nombre"
            required
            value={form.nombre}
            onChange={(e) => setCampo("nombre", e.target.value)}
          />
          <div className="flex flex-col gap-1">
            <Input
              placeholder="Teléfono (WhatsApp)"
              aria-label="Teléfono del cliente"
              name="telefono"
              value={form.telefono}
              onChange={(e) => setCampo("telefono", e.target.value)}
            />
            {telIncompleto && (
              <p
                role="status"
                className="m-0 text-xs text-amber-700 dark:text-amber-400"
              >
                Revisá el número: parece incompleto, el WhatsApp puede no llegar
              </p>
            )}
          </div>
          <Input
            type="email"
            placeholder="Email (opcional)"
            aria-label="Email del cliente"
            name="email"
            value={form.email}
            onChange={(e) => setCampo("email", e.target.value)}
          />

          {!state.ok && state.error && (
            <p
              role="alert"
              className="m-0 text-sm text-red-600 dark:text-red-400"
            >
              {state.error}
            </p>
          )}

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
