// app/[slug]/reparaciones/page.tsx
//
// Listado de reparaciones — Server Component (R8): lee los datos con el
// cliente server y el guard de membresía, y delega el render/filtrado al
// client component ReparacionesLista. Las escrituras pasan por Server
// Actions (R9). Issue #183: la ruta vive fuera del shell (switcher por
// estado), así que renderiza el header compartido arriba del contenido para
// no perder la navegación ni la vuelta.

import { getSessionUser, isOwner } from "@/lib/auth/dal";
import { ESTADOS } from "@/lib/domain/estados-reparacion";
import { hoyArgentina } from "@/lib/domain/formato";
import { NegocioHeader } from "@/features/admin/components/NegocioHeader";
import {
  getCobrosConEquipoDeNegocio,
  getEquiposDeNegocio,
  requireNegocio,
} from "@/features/reparaciones/data/reparaciones";
import { ReparacionesLista } from "@/features/reparaciones/components/ReparacionesLista";
import { getServiciosDeNegocio } from "@/features/servicios/data/servicios";
import { getProfesionalesDeNegocio } from "@/features/profesionales/data/profesionales";

export default async function ReparacionesPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const { estado } = await searchParams;
  const negocio = await requireNegocio(slug);
  const [equipos, servicios, cobrosEquipo, profesionales] = await Promise.all([
    getEquiposDeNegocio(negocio.id),
    getServiciosDeNegocio(negocio.id),
    getCobrosConEquipoDeNegocio(negocio.id),
    getProfesionalesDeNegocio(negocio.id),
  ]);

  // El link "Usuarios" del header solo se muestra al owner (R6): mismo
  // cálculo que el page del shell.
  const user = await getSessionUser();
  const esOwner = user ? await isOwner(user.id, negocio.id) : false;

  // Link desde el dashboard: /reparaciones?estado=listo_para_retirar.
  // Solo se acepta un estado del dominio; cualquier otra cosa cae en "todos".
  const estadoInicial =
    typeof estado === "string" && ESTADOS.some((e) => e.valor === estado)
      ? estado
      : undefined;

  return (
    <>
      <NegocioHeader
        slug={slug}
        negocio={negocio}
        esOwner={esOwner}
        activa="reparaciones"
      />
      <ReparacionesLista
        slug={slug}
        equipos={equipos}
        servicios={servicios}
        cobrosEquipo={cobrosEquipo}
        hoy={hoyArgentina()}
        estadoInicial={estadoInicial}
        profesionales={profesionales}
      />
    </>
  );
}
