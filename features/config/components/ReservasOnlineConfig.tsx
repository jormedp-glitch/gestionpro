// features/config/components/ReservasOnlineConfig.tsx
//
// Interruptor "Reservas online" en Config (Ronda 10, solo owner; la page
// exige requireOwner). Apagado por defecto. No se puede encender si faltan
// horarios de atención configurados o no hay al menos un servicio activo: se
// muestra el motivo. Guarda booleano JSON real (true/false) en
// `negocios.config.reservas_online` vía Server Action.

"use client";

import { useEffect, useRef } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  guardarReservasOnline,
  type ConfigActionResult,
} from "@/features/config/actions/config";
import type { ResultadoHabilitacionReservas } from "@/lib/domain/reservas";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { cn } from "@/lib/ui/utils";

export function ReservasOnlineConfig({
  slug,
  activo,
  habilitacion,
}: {
  slug: string;
  activo: boolean;
  habilitacion: ResultadoHabilitacionReservas;
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(guardarReservasOnline, {
    ok: false,
  } as ConfigActionResult);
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

  const puedeEncender = habilitacion.ok;
  const bloqueado = !activo && !puedeEncender;

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <Card className="p-4 sm:p-6">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="m-0 font-serif text-[1.3rem]">📅 Reservas online</h2>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              activo
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : "bg-muted text-muted-foreground",
            )}
          >
            {activo ? "Activado" : "Desactivado"}
          </span>
        </div>
        <p className="m-0 mt-1 text-sm text-muted-foreground">
          Tus clientes reservan solos desde tu página pública. Apagado por
          defecto: mientras no lo actives, nadie puede reservar.
        </p>

        <form action={formAction} className="mt-4">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="activar" value={activo ? "0" : "1"} />
          <Button
            type="submit"
            variant={activo ? "outline" : "accent"}
            disabled={pending || bloqueado}
            className="rounded-[10px] font-bold"
          >
            {pending
              ? "Guardando…"
              : activo
                ? "Apagar reservas online"
                : "Activar reservas online"}
          </Button>
        </form>

        {bloqueado && !habilitacion.ok && (
          <p
            role="status"
            className="m-0 mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400"
          >
            Para activar las reservas online: {habilitacion.mensaje}
          </p>
        )}
        {activo && (
          <p className="m-0 mt-3 text-xs text-muted-foreground">
            Tus clientes entran desde <code>/{slug}/reservar</code>.
          </p>
        )}
        {state.error && (
          <p
            role="alert"
            className="m-0 mt-3 text-sm text-red-600 dark:text-red-400"
          >
            {state.error}
          </p>
        )}
      </Card>
    </div>
  );
}
