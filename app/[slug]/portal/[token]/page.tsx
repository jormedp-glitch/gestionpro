// app/[slug]/portal/[token]/page.tsx
//
// Portal PÚBLICO del alumno (R13–R15, escenario 11) — Server Component
// standalone: sin shell y sin sesión. El token de la URL es la capacidad
// (AD-2) y [slug] es solo informativo (mismo criterio que el seguimiento
// público). Solo se llama al RPC `obtener_portal_alumno` con el cliente
// server (rol anon): la página NO lee tablas ni usa el cliente browser (R15).
// Token con formato inválido o desconocido → el MISMO estado neutral "no
// disponible", sin distinguir un caso del otro (sin oráculo).
//
// Ronda 3: la config pública (WhatsApp, alias/CBU, logo, color) sale de
// `getConfigPublicaPorTokenPortal`, que valida el token y el slug antes de
// devolver nada. Si `negocios.config` no existe todavía, devuelve null y las
// pantallas muestran el portal sin esos bloques (degradado).

import type { Metadata, Viewport } from "next";
import { createClient } from "@/lib/supabase/server";
import { hoyArgentina } from "@/lib/domain/formato";
import { colorSeguro } from "@/lib/domain/config-negocio";
import {
  esTokenUuid,
  type PortalAlumno as PortalAlumnoData,
  type PortalCuenta,
} from "@/features/portal/contrato";
import {
  getConfigPublicaPorTokenPortal,
  getPortalExtraPorToken,
} from "@/lib/server/negocio-config";
import { PortalAlumno } from "@/features/portal/components/PortalAlumno";
import { EmptyState } from "@/lib/ui/empty-state";
import { ESTILO_PAGINA_PUBLICA } from "@/lib/ui/public-theme";

/** Estado neutral: mismo render para token inválido y para token desconocido. */
function NoDisponible() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-muted/40 p-4 text-neutral-900"
      style={ESTILO_PAGINA_PUBLICA}
    >
      <EmptyState
        className="w-full max-w-sm"
        title="🔗 Link no disponible"
        description="Este link no es válido o ya no está disponible. Pedile uno nuevo a tu profe."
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
  const info = esTokenUuid(token)
    ? await getConfigPublicaPorTokenPortal(slug, token)
    : null;
  const nombre = info?.nombre ?? "Portal del alumno";
  const base = `/${slug}/portal/${token}`;
  return {
    title: nombre,
    description: "Tu plan, tu progreso y tu cuota.",
    manifest: `${base}/manifest.webmanifest`,
    appleWebApp: { capable: true, statusBarStyle: "default", title: nombre },
    icons: {
      icon: [
        { url: `${base}/icon/192`, sizes: "192x192", type: "image/png" },
        { url: `${base}/icon/512`, sizes: "512x512", type: "image/png" },
      ],
      apple: [{ url: `${base}/icon/192`, sizes: "192x192" }],
    },
  };
}

export async function generateViewport({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}): Promise<Viewport> {
  const { slug, token } = await params;
  const info = esTokenUuid(token)
    ? await getConfigPublicaPorTokenPortal(slug, token)
    : null;
  const color = colorSeguro(info?.configPublica) ?? "#A78BFA";
  return { themeColor: color };
}

export default async function PortalAlumnoPage({
  params,
}: {
  params: Promise<{ slug: string; token: string }>;
}) {
  const { slug, token } = await params;

  // Formato inválido: se evita el viaje a la base y se responde lo mismo que
  // ante un token desconocido.
  if (!esTokenUuid(token)) return <NoDisponible />;

  // El token es la capacidad, pero por sí solo no alcanza: el negocio dueño
  // del alumno tiene que tener el slug de la URL. Se valida ANTES de leer el
  // RPC (que busca solo por token) para no mostrar datos de otro negocio.
  const extra = await getPortalExtraPorToken(slug, token);
  if (!extra) return <NoDisponible />;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("obtener_portal_alumno", {
    p_token: token,
  });
  if (error) console.error("[portal] obtener_portal_alumno:", error.message);

  const portal = data as PortalAlumnoData | null;
  if (!portal) return <NoDisponible />;

  // Cuenta y clase de hoy salen del helper ya validado por slug.
  const cuenta: PortalCuenta | null = portal.cuenta ?? extra.cuenta ?? null;

  // Fecha "hoy" en America/Argentina/Buenos_Aires: se calcula acá y viaja como
  // prop para que el HTML y la hidratación coincidan.
  const hoy = hoyArgentina();

  return (
    <PortalAlumno
      slug={slug}
      token={token}
      hoy={hoy}
      portal={portal}
      config={extra?.configPublica ?? null}
      cuenta={cuenta}
      claseHoy={extra?.claseHoy ?? null}
      profesionalNombre={extra?.profesionalNombre ?? null}
      profesionalFotoUrl={extra?.profesionalFotoUrl ?? null}
      mensajeVideoUrl={extra?.mensajeVideoUrl ?? null}
      congeladoDesde={extra.congeladoDesde}
      clasesAlumno={extra.clasesAlumno}
      diasAsistidos={extra.diasAsistidos}
    />
  );
}
