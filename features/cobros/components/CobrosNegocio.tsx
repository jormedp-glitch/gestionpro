// features/cobros/components/CobrosNegocio.tsx
//
// Business payment history and monthly total. Only Profesor offers class payments.

"use client";

import { formatARS, formatFecha } from "@/lib/domain/formato";
import { useState } from "react";
import { totalCobradoDelMes } from "@/lib/domain/ingresos";
import { Button } from "@/lib/ui/button";
import { RegistrarCobroModal } from "./RegistrarCobroModal";
import { Card } from "@/lib/ui/card";
import type { Cobro } from "@/features/cobros/data/cobros";

/** Etiqueta capitalizada del medio de pago (R10). */
function etiquetaMedioPago(medio: string): string {
  return medio.charAt(0).toUpperCase() + medio.slice(1);
}

export function CobrosNegocio({
  cobros,
  clientes,
  hoy,
  registro,
}: {
  cobros: Cobro[];
  clientes: Array<{ id: string; nombre: string }>;
  hoy: string;
  registro?: {
    slug: string;
    alumnoIds: string[];
    onToast: (msg: string) => void;
  };
}) {
  const [pagoId, setPagoId] = useState<string | null>(null);
  const totalMes = totalCobradoDelMes(cobros, hoy.slice(0, 7));
  const alumnoIds = new Set(registro?.alumnoIds);
  const alumnos = clientes.filter((c) => alumnoIds.has(c.id));

  // R1: el nombre del cliente se resuelve en memoria; un cliente borrado o de
  // otro negocio cae a "—".
  const nombrePorCliente = new Map(clientes.map((c) => [c.id, c.nombre]));

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <h1 className="font-serif text-[1.6rem]">💵 Cobros</h1>
        <span className="text-sm text-muted-foreground">
          Total del mes:{" "}
          <span className="font-bold text-accent-ink">
            {formatARS(totalMes)}
          </span>
        </span>
        {registro && (
          <Button
            variant="accent"
            disabled={!alumnos.length}
            onClick={() => setPagoId(crypto.randomUUID())}
          >
            Registrar pago
          </Button>
        )}
      </div>
      {registro && !alumnos.length && (
        <p className="mb-4 text-sm text-muted-foreground">
          No hay alumnos disponibles para registrar un pago. Consulta la sección
          Alumnos.
        </p>
      )}
      {registro && pagoId && (
        <RegistrarCobroModal
          slug={registro.slug}
          alumnos={alumnos}
          pagoId={pagoId}
          onClose={() => setPagoId(null)}
          onToast={registro.onToast}
        />
      )}
      <Card className="overflow-hidden p-0">
        {cobros.length === 0 ? (
          <p className="m-0 px-4 py-3.5 text-sm text-muted-foreground">
            Sin cobros registrados
          </p>
        ) : (
          /* En pantallas angostas la fila scrollea en horizontal en vez de
             desbordar la tarjeta. La región scrolleable necesita ser
             focusable (WCAG: scrollable-region-focusable) para que se pueda
             recorrer con el teclado: la tabla no tiene elementos focusables
             dentro. */
          <div
            className="overflow-x-auto"
            role="region"
            aria-label="Cobros (desplazamiento horizontal)"
            tabIndex={0}
          >
            {cobros.map((cobro) => (
              <div
                key={cobro.id}
                className="grid min-w-[640px] grid-cols-[auto_1fr_1.4fr_auto_auto] items-center gap-3 border-b border-border/60 px-4 py-3.5 text-sm"
              >
                <span className="whitespace-nowrap text-xs text-muted-foreground">
                  {formatFecha(cobro.fecha)}
                </span>
                <span className="min-w-0 truncate">
                  {(cobro.cliente_id
                    ? nombrePorCliente.get(cobro.cliente_id)
                    : null) ?? "—"}
                </span>
                <span className="min-w-0 truncate text-xs text-muted-foreground">
                  {cobro.concepto ?? "—"}
                </span>
                <span className="whitespace-nowrap text-xs text-muted-foreground">
                  {etiquetaMedioPago(cobro.medio_pago)}
                </span>
                <span className="whitespace-nowrap font-bold text-accent-ink">
                  {formatARS(cobro.monto)}
                </span>
              </div>
            ))}
          </div>
        )}
      </Card>
    </div>
  );
}
