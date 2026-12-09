// lib/ui/acordeon.tsx
//
// Acordeón server-safe para preguntas frecuentes. Usa <details>/<summary>
// nativos: accesible con teclado y sin JavaScript. Mobile-first.

import type { PreguntaFrecuente } from "@/lib/domain/faq";

export function Acordeon({
  items,
  titulo,
}: {
  items: PreguntaFrecuente[];
  titulo?: string;
}) {
  return (
    <div className="rounded-2xl bg-card p-4 shadow-sm">
      {titulo && (
        <h3 className="m-0 mb-2 text-sm font-semibold text-muted-foreground">
          {titulo}
        </h3>
      )}
      <div className="divide-y divide-border/60">
        {items.map((item) => (
          <details key={item.pregunta} className="py-2">
            <summary className="flex cursor-pointer list-none items-center justify-between gap-2 text-sm font-medium">
              <span>{item.pregunta}</span>
              <span aria-hidden="true" className="text-muted-foreground">
                ▾
              </span>
            </summary>
            <p className="m-0 mt-2 text-sm text-muted-foreground">
              {item.respuesta}
            </p>
          </details>
        ))}
      </div>
    </div>
  );
}
