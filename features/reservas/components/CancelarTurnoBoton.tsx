// features/reservas/components/CancelarTurnoBoton.tsx
//
// Botón "Cancelar turno" de la página pública "Tu turno" (Ronda 10). Llama a
// la Server Action pública `cancelarReservaPublica` (RPC service-role, cancela
// solo esa fila con >= 3 h de anticipación) y refresca para mostrar
// "Cancelado". Confirmación previa del navegador.

"use client";

import { useEffect, useRef } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  cancelarReservaPublica,
  type CancelarReservaActionResult,
} from "@/features/reservas/actions/reservas";

export function CancelarTurnoBoton({
  slug,
  token,
}: {
  slug: string;
  token: string;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(cancelarReservaPublica, {
    ok: false,
  } as CancelarReservaActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    router.refresh();
  }, [state, router]);

  return (
    <div className="flex flex-col gap-2">
      <form
        action={formAction}
        onSubmit={(e) => {
          if (
            !window.confirm(
              "¿Cancelar tu turno? Esta acción no se puede deshacer.",
            )
          ) {
            e.preventDefault();
          }
        }}
      >
        <input type="hidden" name="slug" value={slug} />
        <input type="hidden" name="token" value={token} />
        <button
          type="submit"
          disabled={pending}
          className="flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full border border-red-400/40 bg-white px-4 text-sm font-semibold text-red-600 transition-colors hover:bg-red-50 focus-visible:ring-2 focus-visible:ring-red-400 focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50"
        >
          {pending ? "Cancelando…" : "Cancelar turno"}
        </button>
      </form>
      {state.error && (
        <p role="alert" className="m-0 text-center text-xs text-red-600">
          {state.error}
        </p>
      )}
    </div>
  );
}
