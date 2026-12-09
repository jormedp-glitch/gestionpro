// app/[slug]/portal/[token]/manifest.webmanifest/route.ts
//
// Manifest PWA dinámico por negocio. El token del portal valida el negocio
// (vía helper server-only); si el token no existe se devuelve un manifest
// genérico sin datos del negocio. Sin service worker: la PWA no cachea datos
// de plata (siempre lee datos frescos del RPC).

import { getConfigPublicaPorTokenPortal } from "@/lib/server/negocio-config";
import { esTokenUuid } from "@/features/portal/contrato";
import { colorSeguro } from "@/lib/domain/config-negocio";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ slug: string; token: string }> },
) {
  const { slug, token } = await params;
  const info = esTokenUuid(token)
    ? await getConfigPublicaPorTokenPortal(slug, token)
    : null;

  const nombre = info?.nombre ?? "Portal del alumno";
  const color = colorSeguro(info?.configPublica) ?? "#A78BFA";
  const base = `/${slug}/portal/${token}`;

  const manifest = {
    name: nombre,
    short_name: nombre.slice(0, 12),
    description: "Tu plan, tu progreso y tu cuota.",
    start_url: base,
    scope: base,
    display: "standalone",
    background_color: "#ffffff",
    theme_color: color,
    icons: [
      {
        src: `${base}/icon/192`,
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: `${base}/icon/512`,
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
    ],
  };

  return new Response(JSON.stringify(manifest), {
    headers: { "content-type": "application/manifest+json" },
  });
}
