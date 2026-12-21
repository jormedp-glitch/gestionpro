// app/[slug]/configuracion/page.tsx
//
// Configuración pública del negocio (solo owner): WhatsApp, alias/CBU,
// titular, logo y color. Resuelve negocio + membresía, exige owner y lee
// `negocios.config` (server-only). Si la columna no existe todavía, la
// pantalla carga vacía y el guardado explica el SQL pendiente.

import { requireOwner } from "@/lib/auth/dal";
import { requireNegocio } from "@/lib/server/negocio";
import { NegocioHeader } from "@/features/admin/components/NegocioHeader";
import { ConfigNegocio } from "@/features/config/components/ConfigNegocio";
import { HorariosConfig } from "@/features/config/components/HorariosConfig";
import { EquipoConfig } from "@/features/profesionales/components/EquipoConfig";
import { getProfesionalesDeNegocio } from "@/features/profesionales/data/profesionales";
import { PuestosConfig } from "@/features/puestos/components/PuestosConfig";
import { getPuestosDeNegocio } from "@/features/puestos/data/puestos";
import { getConfigNegocioPorId } from "@/lib/server/negocio-config";

export default async function ConfiguracionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const negocio = await requireNegocio(slug);
  await requireOwner(negocio.id);
  const config = await getConfigNegocioPorId(negocio.id);
  const profesionales = await getProfesionalesDeNegocio(negocio.id);
  const puestos =
    negocio.rubro === "peluqueria" ? await getPuestosDeNegocio(negocio.id) : [];

  return (
    <>
      <NegocioHeader
        slug={slug}
        negocio={negocio}
        esOwner
        activa="configuracion"
      />
      <ConfigNegocio slug={slug} config={config} />
      <HorariosConfig slug={slug} horarios={config?.horarios ?? null} />
      <EquipoConfig
        slug={slug}
        rubro={negocio.rubro}
        profesionales={profesionales}
      />
      {negocio.rubro === "peluqueria" && (
        <PuestosConfig slug={slug} puestos={puestos} />
      )}
    </>
  );
}
