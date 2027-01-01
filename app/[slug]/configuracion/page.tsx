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
import { ReservasOnlineConfig } from "@/features/config/components/ReservasOnlineConfig";
import { getTelefonosBloqueados } from "@/features/reservas/data/bloqueados";
import { EquipoConfig } from "@/features/profesionales/components/EquipoConfig";
import { getProfesionalesDeNegocio } from "@/features/profesionales/data/profesionales";
import { PuestosConfig } from "@/features/puestos/components/PuestosConfig";
import { getPuestosDeNegocio } from "@/features/puestos/data/puestos";
import {
  esRubroConReservas,
  puedeActivarReservasOnline,
  reservasOnlineActivas,
} from "@/lib/domain/reservas";
import {
  contarServiciosActivos,
  getConfigNegocioPorId,
} from "@/lib/server/negocio-config";

export default async function ConfiguracionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const negocio = await requireNegocio(slug);
  await requireOwner(negocio.id);
  const esReservas = esRubroConReservas(negocio.rubro);
  const [
    config,
    profesionales,
    puestos,
    serviciosActivos,
    telefonosBloqueados,
  ] = await Promise.all([
    getConfigNegocioPorId(negocio.id),
    getProfesionalesDeNegocio(negocio.id),
    negocio.rubro === "peluqueria"
      ? getPuestosDeNegocio(negocio.id)
      : Promise.resolve([]),
    // Mismo origen que la action (service-role, activo=true): no depende de
    // RLS ni de leer toda la tabla en la página.
    esReservas ? contarServiciosActivos(negocio.id) : Promise.resolve(0),
    // Ronda 12: teléfonos bloqueados (cliente de sesión, RLS por membresía).
    esReservas ? getTelefonosBloqueados(negocio.id) : Promise.resolve([]),
  ]);
  const habilitacion = puedeActivarReservasOnline({
    rubro: negocio.rubro,
    horarios: config?.horarios ?? null,
    serviciosActivos,
  });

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
      {esReservas && (
        <ReservasOnlineConfig
          slug={slug}
          activo={reservasOnlineActivas(config)}
          habilitacion={habilitacion}
          telefonosBloqueados={telefonosBloqueados}
        />
      )}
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
