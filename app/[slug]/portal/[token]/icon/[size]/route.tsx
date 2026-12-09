// app/[slug]/portal/[token]/icon/[size]/route.tsx
//
// Íconos PWA 192/512 generados por negocio con ImageResponse. Usa la inicial
// del negocio sobre su color de marca (o el acento por defecto). El token
// valida el negocio; sin token válido cae a un ícono genérico "G".

import { ImageResponse } from "next/og";
import { getConfigPublicaPorTokenPortal } from "@/lib/server/negocio-config";
import { esTokenUuid } from "@/features/portal/contrato";
import { colorSeguro } from "@/lib/domain/config-negocio";

export const dynamic = "force-dynamic";

export async function GET(
  _request: Request,
  {
    params,
  }: { params: Promise<{ slug: string; token: string; size: string }> },
) {
  const { slug, token, size } = await params;
  const px = size === "512" ? 512 : 192;
  const info = esTokenUuid(token)
    ? await getConfigPublicaPorTokenPortal(slug, token)
    : null;

  const nombre = info?.nombre ?? "G";
  const background = colorSeguro(info?.configPublica) ?? "#A78BFA";
  const inicial = nombre.trim().charAt(0).toUpperCase() || "G";

  return new ImageResponse(
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        background,
        color: "#ffffff",
        fontSize: Math.round(px * 0.5),
        fontWeight: 700,
      }}
    >
      {inicial}
    </div>,
    { width: px, height: px },
  );
}
