// app/[slug]/turno/[token]/page.tsx
//
// Página PÚBLICA de un turno (standalone, sin shell ni sesión). El token de la
// URL es la capacidad: se valida con el helper server-only `getTurnoPorToken`,
// que además exige que el negocio dueño del turno tenga el slug de la URL y
// descarta turnos cancelados. Solo se muestran campos seguros (negocio/profe,
// servicio, fecha/hora, dirección y WhatsApp del negocio). No permite
// cancelar ni reprogramar.

import type { CSSProperties } from "react";
import type { Metadata } from "next";
import Image from "next/image";
import { getTurnoPorToken } from "@/lib/server/negocio-config";
import { esTokenUuid } from "@/features/portal/contrato";
import {
  aclararHex,
  colorMarca,
  colorTextoSobre,
  oscurecerHex,
} from "@/lib/domain/color";
import { formatFecha, formatHora } from "@/lib/domain/formato";
import { resumenHorarios } from "@/lib/domain/horarios";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";

function NoDisponible() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40 p-4">
      <EmptyState
        className="w-full max-w-sm"
        title="🔗 Link no disponible"
        description="Este link de turno no es válido o ya no está disponible."
      />
    </div>
  );
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}): Promise<Metadata> {
  const { slug, token } = await params;
  const info = esTokenUuid(token) ? await getTurnoPorToken(slug, token) : null;
  return {
    title: info ? `Tu turno en ${info.negocioNombre}` : "Tu turno",
    description: "Los datos de tu turno.",
  };
}

export default async function TurnoPublicoPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;

  // Formato inválido: mismo estado neutral que un token desconocido.
  if (!esTokenUuid(token)) return <NoDisponible />;

  const turno = await getTurnoPorToken(slug, token);
  if (!turno) return <NoDisponible />;

  const anfitrion = turno.profesionalNombre ?? turno.negocioNombre;
  const mensaje = `Hola ${turno.negocioNombre} 👋 Consulto por mi turno del ${formatFecha(turno.fecha)} a las ${formatHora(turno.hora)}hs.`;
  const whatsappUrl = turno.whatsapp
    ? buildWhatsAppLink(turno.whatsapp, mensaje)
    : null;

  // Sistema de color por negocio (mismo criterio que portal y seguimiento).
  const marca = colorMarca(turno.color);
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
      style={vars}
    >
      <Card className="w-full max-w-sm overflow-hidden rounded-2xl border-black/5 bg-white p-0">
        <div
          className="px-6 py-8 text-center"
          style={{ backgroundColor: "var(--hero)", color: "var(--texto-hero)" }}
        >
          {turno.profesionalFotoUrl && (
            <Image
              src={turno.profesionalFotoUrl}
              alt=""
              width={80}
              height={80}
              unoptimized
              className="mx-auto size-20 rounded-full object-cover"
            />
          )}
          <h1 className="mt-3 font-serif text-[1.4rem] leading-tight">
            {anfitrion} te espera
          </h1>
          <p className="mt-1 text-sm opacity-85">
            Turno en {turno.negocioNombre}
          </p>
        </div>

        <div className="space-y-3 p-6">
          <div>
            <p className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Servicio
            </p>
            <p className="m-0 text-sm font-medium">{turno.servicio}</p>
          </div>

          <div className="flex gap-6">
            <div>
              <p className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                Día
              </p>
              <p className="m-0 text-sm font-medium">
                {formatFecha(turno.fecha)}
              </p>
            </div>
            <div>
              <p className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                Hora
              </p>
              <p className="m-0 text-sm font-medium">
                {formatHora(turno.hora)}hs
              </p>
            </div>
          </div>

          {turno.horarios && (
            <p className="m-0 text-sm text-neutral-600">
              <span className="font-medium text-neutral-900">
                Horario de atención:
              </span>{" "}
              {resumenHorarios(turno.horarios)}
            </p>
          )}

          {turno.direccion && (
            <div>
              <p className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                Dirección
              </p>
              <p className="m-0 text-sm font-medium">{turno.direccion}</p>
            </div>
          )}

          {whatsappUrl && (
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 w-full items-center justify-center rounded-full bg-[var(--marca)] px-4 text-sm font-semibold text-[var(--texto-marca)] no-underline transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              Hablar con {turno.negocioNombre}
            </a>
          )}

          <p className="m-0 text-center text-xs text-neutral-500">
            Guardá este link: siempre muestra los datos de tu turno.
          </p>
        </div>
      </Card>
    </div>
  );
}
