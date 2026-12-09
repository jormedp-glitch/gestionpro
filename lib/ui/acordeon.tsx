// lib/ui/acordeon.tsx
//
// Acordeón de preguntas frecuentes (Ronda 4): flecha que rota, transición
// suave de altura (grid-template-rows) y área táctil de 44px. Animación solo
// con transiciones CSS.

"use client";

import { useState } from "react";
import type { PreguntaFrecuente } from "@/lib/domain/faq";
import { IconoChevron } from "@/lib/ui/iconos";

export function Acordeon({
  items,
  titulo,
}: {
  items: PreguntaFrecuente[];
  titulo?: string;
}) {
  const [abierto, setAbierto] = useState<number | null>(null);

  return (
    <div className="rounded-2xl border border-black/5 bg-white p-4">
      {titulo && (
        <h3 className="m-0 mb-1 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
          {titulo}
        </h3>
      )}
      <div className="divide-y divide-black/5">
        {items.map((item, indice) => {
          const open = abierto === indice;
          return (
            <div key={item.pregunta}>
              <button
                type="button"
                aria-expanded={open}
                aria-controls={`acordeon-${indice}`}
                onClick={() => setAbierto(open ? null : indice)}
                className="flex min-h-11 w-full cursor-pointer items-center justify-between gap-3 py-2 text-left text-sm font-medium text-neutral-900 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                <span>{item.pregunta}</span>
                <IconoChevron
                  className={`size-4 shrink-0 text-neutral-500 transition-transform duration-200 ${
                    open ? "rotate-180" : ""
                  }`}
                />
              </button>
              <div
                id={`acordeon-${indice}`}
                className="grid transition-[grid-template-rows] duration-200 ease-out"
                style={{ gridTemplateRows: open ? "1fr" : "0fr" }}
              >
                <div className="overflow-hidden">
                  <p className="m-0 pb-2 text-sm leading-relaxed text-neutral-600">
                    {item.respuesta}
                  </p>
                </div>
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
