// app/[slug]/seguimiento/[orden]/page.tsx
//
// Seguimiento PÚBLICO de una reparación (R11): [orden] es solo informativo,
// el acceso lo otorga el token (?token=..., D-11). Ahora es un Server
// Component:
//   1. valida el formato del token (sin viaje a la base si es inválido);
//   2. pide la allowlist pública al RPC `obtener_seguimiento_publico`;
//   3. pide cobros + config pública con el helper token-validado server-only
//      (degradado a null si no está disponible).
// El render (branding, aprobación, saldo) vive en SeguimientoContenido.

import { createClient } from "@/lib/supabase/server";
import { esTokenUuid } from "@/features/portal/contrato";
import { getDatosSeguimientoPorToken } from "@/lib/server/negocio-config";
import { SeguimientoContenido } from "@/features/seguimiento/components/SeguimientoContenido";
import type { SeguimientoPublico } from "@/features/seguimiento/contrato";
import { EmptyState } from "@/lib/ui/empty-state";
import { ESTILO_PAGINA_PUBLICA } from "@/lib/ui/public-theme";

function EnlaceVencido() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-muted/40 p-4 text-neutral-900"
      style={ESTILO_PAGINA_PUBLICA}
    >
      <EmptyState
        className="w-full max-w-sm"
        title="🔗 Enlace no válido"
        description="Este enlace de seguimiento no es válido o ya no está disponible. Solicitá uno nuevo en el taller."
      />
    </div>
  );
}

export default async function SeguimientoPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string; orden: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug, orden } = await params;
  const sp = await searchParams;
  const token = typeof sp.token === "string" ? sp.token : "";

  if (!esTokenUuid(token)) return <EnlaceVencido />;

  // El token es la capacidad, pero por sí solo no alcanza: el slug y el orden
  // de la URL tienen que corresponder al equipo. Se valida ANTES de leer el
  // RPC (que busca solo por token) para no mostrar datos de otro negocio.
  const extra = await getDatosSeguimientoPorToken(slug, orden, token);
  if (!extra) return <EnlaceVencido />;

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("obtener_seguimiento_publico", {
    p_token: token,
  });
  if (error) console.error("[seguimiento] rpc:", error.message);

  const fila = (Array.isArray(data) ? data[0] : data) as
    SeguimientoPublico | undefined;
  if (!fila) return <EnlaceVencido />;
  // Defensa extra: el equipo devuelto por el RPC debe ser el de la URL.
  if (fila.numero_orden !== orden) return <EnlaceVencido />;

  return (
    <SeguimientoContenido
      slug={slug}
      orden={orden}
      token={token}
      equipo={fila}
      extra={extra}
    />
  );
}
