// app/[slug]/reservar/page.tsx
//
// Página PÚBLICA de reservas online (Ronda 10, sin login). Valida el negocio,
// el rubro (peluquería/profe) y el interruptor "Reservas online" en
// `negocios.config` (server-only, service-role). Si está apagado o el rubro no
// aplica muestra "Este negocio todavía no recibe reservas online". El wizard
// es genérico: los pasos y textos salen de la config del rubro.

import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { getPaginaReservas } from "@/lib/server/reservas-publicas";
import { configTurnstile } from "@/lib/server/turnstile";
import { LogoNegocio } from "@/features/reservas/components/LogoNegocio";
import { ReservarWizard } from "@/features/reservas/components/ReservarWizard";
import {
  aclararHex,
  colorMarca,
  colorTextoSobre,
  oscurecerHex,
} from "@/lib/domain/color";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { ESTILO_PAGINA_PUBLICA } from "@/lib/ui/public-theme";

function ReservasNoDisponibles() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[#F5F5F7] p-4 text-neutral-900"
      style={ESTILO_PAGINA_PUBLICA}
    >
      <EmptyState
        className="w-full max-w-sm"
        title="Reservas online"
        description="Este negocio todavía no recibe reservas online."
      />
    </div>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const datos = await getPaginaReservas(slug);
  return {
    title: datos ? `Reservar en ${datos.negocioNombre}` : "Reservas online",
    description: "Reservá tu turno online.",
  };
}

export default async function ReservarPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const datos = await getPaginaReservas(slug);
  if (!datos) return <ReservasNoDisponibles />;

  // Mismo sistema de color por negocio que "Tu turno" y el portal.
  const marca = colorMarca(datos.color);
  const hero = oscurecerHex(marca, 0.6);
  const marcaClara = aclararHex(marca, 0.88);
  const textoMarca = colorTextoSobre(marca);
  const textoHero = colorTextoSobre(hero);
  const vars = {
    "--marca": marca,
    "--marca-clara": marcaClara,
    "--hero": hero,
    "--texto-marca": textoMarca,
    "--texto-hero": textoHero,
  } as unknown as CSSProperties;

  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[#F5F5F7] p-4 text-neutral-900"
      style={{ ...vars, ...ESTILO_PAGINA_PUBLICA }}
    >
      <Card className="w-full max-w-md overflow-hidden rounded-2xl border-black/5 bg-white p-0">
        <div
          className="px-6 py-7 text-center"
          style={{ backgroundColor: "var(--hero)", color: "var(--texto-hero)" }}
        >
          <LogoNegocio
            src={datos.logoUrl}
            nombre={datos.negocioNombre}
            className="mx-auto mb-3 size-16 rounded-full bg-white object-contain p-1.5"
          />
          <h1 className="m-0 font-serif text-[1.4rem] leading-tight">
            Reservá en {datos.negocioNombre}
          </h1>
          <p className="mt-1 text-sm opacity-85">
            Elegí servicio, día y horario. Te confirmamos al instante.
          </p>
        </div>
        <div className="p-5 sm:p-6">
          <ReservarWizard
            slug={slug}
            config={datos.config}
            servicios={datos.servicios.map((servicio) => ({
              id: servicio.id,
              nombre: servicio.nombre,
              duracion_min: servicio.duracion_min,
              precio: servicio.precio,
            }))}
            profesionales={datos.profesionales}
            horarios={datos.horarios}
            fechaMin={datos.fechaMin}
            fechaMax={datos.fechaMax}
            turnstileSiteKey={
              configTurnstile().activo
                ? process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY?.trim() || null
                : null
            }
          />
          {datos.direccion && (
            <p className="m-0 mt-4 text-center text-xs text-neutral-500">
              {datos.direccion}
            </p>
          )}
        </div>
      </Card>
    </div>
  );
}
