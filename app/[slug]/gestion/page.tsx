// app/[slug]/gestion/page.tsx
//
// Módulo único de gestión por rubro: peluquería → turnos/servicios/cobro;
// profesor/gimnasio → alumnos/cuotas/entrenamientos. El taller mantiene su
// ruta /reparaciones. Server Component: resuelve negocio + membresía, lee los
// datos con el cliente server y delega el render a los módulos cliente.

import { redirect } from "next/navigation";
import { getSessionUser, isOwner } from "@/lib/auth/dal";
import { requireNegocio } from "@/lib/server/negocio";
import { esRubroGymCore } from "@/lib/domain/rubros";
import { rubroUsaServicios } from "@/lib/domain/reservas";
import { horaArgentina, hoyArgentina } from "@/lib/domain/formato";
import { getClientesDeNegocio } from "@/features/clientes/data/clientes";
import { getCobrosDeNegocio } from "@/features/cobros/data/cobros";
import { getTurnosDeNegocio } from "@/features/turnos/data/turnos";
import { getServiciosDeNegocio } from "@/features/servicios/data/servicios";
import {
  getAlumnosDeNegocio,
  getAsignacionesActivasDeNegocio,
  getEjerciciosDeNegocio,
  getProgresoDeNegocio,
  getRutinasDeNegocio,
} from "@/features/gym/data/gym";
import {
  getAsistenciasDeFecha,
  getClasesDeNegocio,
  getInscripcionesDeNegocio,
} from "@/features/clases/data/clases";
import { NegocioHeader } from "@/features/admin/components/NegocioHeader";
import { getConfigNegocioPorId } from "@/lib/server/negocio-config";
import { getProfesionalesDeNegocio } from "@/features/profesionales/data/profesionales";
import { getPuestosDeNegocio } from "@/features/puestos/data/puestos";
import { GestionPeluqueria } from "@/features/gestion/components/GestionPeluqueria";
import { GestionProfesor } from "@/features/gestion/components/GestionProfesor";

export default async function GestionPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const negocio = await requireNegocio(slug);

  // El taller ya tiene su módulo propio en /reparaciones.
  if (negocio.rubro === "servicio_tecnico") {
    redirect(`/${slug}/reparaciones`);
  }

  const esGymCore = esRubroGymCore(negocio.rubro);
  const esPeluqueria = negocio.rubro === "peluqueria";
  if (!esGymCore && !esPeluqueria) redirect(`/${slug}`);
  // Catálogo de servicios por rubro (`usaServicios`): peluquería y profe
  // (Ronda 10); gimnasio no lo usa.
  const cargaServicios = rubroUsaServicios(negocio.rubro);

  const hoy = hoyArgentina();
  const ahora = horaArgentina();

  const [
    cobros,
    clientes,
    turnos,
    servicios,
    alumnos,
    rutinas,
    ejercicios,
    asignaciones,
    progreso,
    profesionales,
    puestos,
    clases,
    inscripcionesClases,
    asistenciasHoy,
  ] = await Promise.all([
    getCobrosDeNegocio(negocio.id),
    esPeluqueria ? getClientesDeNegocio(negocio.id) : Promise.resolve([]),
    esPeluqueria ? getTurnosDeNegocio(negocio.id) : Promise.resolve([]),
    cargaServicios ? getServiciosDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore ? getAlumnosDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore ? getRutinasDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore ? getEjerciciosDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore
      ? getAsignacionesActivasDeNegocio(negocio.id)
      : Promise.resolve([]),
    esGymCore ? getProgresoDeNegocio(negocio.id) : Promise.resolve([]),
    getProfesionalesDeNegocio(negocio.id),
    esPeluqueria ? getPuestosDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore ? getClasesDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore ? getInscripcionesDeNegocio(negocio.id) : Promise.resolve([]),
    esGymCore ? getAsistenciasDeFecha(negocio.id, hoy) : Promise.resolve([]),
  ]);

  // Grupos/categorías ya usados por los alumnos (datalist + filtro del módulo).
  const gruposDisponibles = [
    ...new Set(
      alumnos
        .map((alumno) => alumno.grupo?.trim() ?? "")
        .filter((grupo) => grupo !== ""),
    ),
  ].sort((a, b) => a.localeCompare(b));

  // Config del negocio (JSONB): dirección/recordatorios y horarios de atención.
  const configNegocio = await getConfigNegocioPorId(negocio.id);

  const user = await getSessionUser();
  const esOwner = user ? await isOwner(user.id, negocio.id) : false;

  return (
    <>
      <NegocioHeader
        slug={slug}
        negocio={negocio}
        esOwner={esOwner}
        activa="gestion"
      />
      {esPeluqueria ? (
        <GestionPeluqueria
          slug={slug}
          negocioNombre={negocio.nombre}
          turnos={turnos}
          clientes={clientes.map((c) => ({
            id: c.id,
            nombre: c.nombre,
            telefono: c.telefono,
          }))}
          servicios={servicios}
          cobros={cobros}
          hoy={hoy}
          ahora={ahora}
          configPublica={configNegocio}
          profesionales={profesionales}
          puestos={puestos}
          horarios={configNegocio?.horarios ?? null}
          esOwner={esOwner}
        />
      ) : (
        <GestionProfesor
          slug={slug}
          alumnos={alumnos}
          asignaciones={asignaciones}
          rutinas={rutinas}
          ejercicios={ejercicios}
          cobros={cobros}
          hoy={hoy}
          progreso={progreso}
          profesionales={profesionales}
          gruposDisponibles={gruposDisponibles}
          clases={clases}
          inscripcionesClases={inscripcionesClases}
          asistenciasHoy={asistenciasHoy}
          horarios={configNegocio?.horarios ?? null}
          servicios={cargaServicios ? servicios : undefined}
        />
      )}
    </>
  );
}
