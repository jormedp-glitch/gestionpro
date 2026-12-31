// features/reservas/components/LogoNegocio.tsx
//
// Logo del negocio para las páginas públicas de reservas y "Tu turno".
// Solo renderiza si hay URL válida (el servidor ya la valida con
// logoUrlSeguro); si la imagen falla al cargar (URL rota) se oculta sin romper
// la página.

"use client";

import { useState } from "react";
import { cn } from "@/lib/ui/utils";

export function LogoNegocio({
  src,
  nombre,
  className,
}: {
  src: string | null;
  nombre: string;
  className?: string;
}) {
  const [fallo, setFallo] = useState(false);
  if (!src || fallo) return null;
  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt={`Logo de ${nombre}`}
      width={64}
      height={64}
      onError={() => setFallo(true)}
      className={cn("size-16 object-contain", className)}
    />
  );
}
