// app/[slug]/page.tsx
//
// Shell server del negocio (spec R5/R8, A4): resuelve el negocio + membresía
// con el DAL (fase 1), lee los datos con el cliente server y delega el
// render interactivo (tabs, modales, escrituras) al client component
// NegocioShell. Sin monolitos >500 líneas en app/. Issue #183: `?vista=`
// elige la sección inicial (links del header desde rutas fuera del shell).

import { getSessionUser, isOwner } from "@/lib/auth/dal";
import { requireNegocio } from "@/lib/server/negocio";
import { getClientesDeNegocio } from "@/features/clientes/data/clientes";
import { getCobrosDeNegocio } from "@/features/cobros/data/cobros";
import { getTurnosDeNegocio } from "@/features/turnos/data/turnos";
import { getServiciosDeNegocio } from "@/features/servicios/data/servicios";
import { getProfesionalesDeNegocio } from "@/features/profesionales/data/profesionales";
import { getPuestosDeNegocio } from "@/features/puestos/data/puestos";
import { getConfigNegocioPorId } from "@/lib/server/negocio-config";
import { getGastosDeNegocio } from "@/features/gastos/data/gastos";
import {
  getEquiposDeNegocio,
  getHistorialListosDeNegocio,
} from "@/features/reparaciones/data/reparaciones";
import {
  getAlumnosDeNegocio,
  getEjerciciosDeNegocio,
  getProgresoDeNegocio,
  getRutinasDeNegocio,
} from "@/features/gym/data/gym";
import { totalCobradoDelMes } from "@/lib/domain/ingresos";
import { proximosTurnos } from "@/lib/domain/agenda";
import {
  contarReservasNuevas,
  esRubroConReservas,
  reservasVistasHasta,
  rubroUsaServicios,
} from "@/lib/domain/reservas";
import { horaArgentina, hoyArgentina } from "@/lib/domain/formato";
import { NegocioShell } from "@/features/admin/components/NegocioShell";
import type { Vista } from "@/features/admin/components/NegocioHeader";

// Vistas válidas para `?vista=` (issue #183): el shell solo inicializa en
// estas secciones; cualquier otro valor cae en dashboard. El `satisfies`
// avisa en compile-time si el shell suma una vista nueva.
// La gestión vive en sus rutas (/gestion, /reparaciones); el shell solo
// expone el core común. Cualquier ?vista= legacy cae en dashboard.
const VISTAS_VALIDAS = [
  "dashboard",
  "agenda",
  "reservas",
  "gastos",
] as const satisfies readonly Vista[];

function esVistaValida(valor: string): valor is Vista {
  return (VISTAS_VALIDAS as readonly string[]).includes(valor);
}

export default async function NegocioPage({
  params,
  searchParams,
}: {
  params: Promise<{ slug: string }>;
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { slug } = await params;
  const { vista } = await searchParams;
  const negocio = await requireNegocio(slug);

  // Issue #183: `?vista=` permite que los links del header (que viven en
  // rutas fuera del shell) abran el shell en la sección pedida. Reservas solo
  // existe para rubros con reservas online (peluquería/profe).
  const vistaPedida =
    typeof vista === "string" && esVistaValida(vista) ? vista : "dashboard";
  const vistaInicial: Vista =
    vistaPedida === "reservas" && !esRubroConReservas(negocio.rubro)
      ? "dashboard"
      : vistaPedida;

  // R6: el link "Usuarios" se muestra SOLO al owner. No se lee la lista de
  // miembros acá (D3): editores no reciben ese dato (va por /usuarios).
  const user = await getSessionUser();
  const esOwner = user ? await isOwner(user.id, negocio.id) : false;

  // Carga por rubro. El shell de profesor NO necesita el core de gym:
  // su gestión vive en /gestion y carga sus propios datos. El shell solo lo
  // necesita para gimnasio (fallback del dashboard). El flag se resuelve antes
  // del Promise.all para no serializar el segundo fetch.
  const esGimnasio = negocio.rubro === "gimnasio";
  const esPeluqueria = negocio.rubro === "peluqueria";
  const esServicioTecnico = negocio.rubro === "servicio_tecnico";

  // Datos comunes que usan las vistas del shell: dashboards (activos, turnos,
  // ingresos), agenda (turnos + clientes para el alta) y caja (gastos/cobros).
  // El catálogo de servicios se carga según el flag `usaServicios` del rubro
  // (peluquería, taller y, desde la Ronda 10, también profe).
  const cargaServicios = rubroUsaServicios(negocio.rubro);
  const [
    clientes,
    turnos,
    gastos,
    cobros,
    alumnos,
    progreso,
    rutinas,
    ejercicios,
    servicios,
    equipos,
    historialListos,
    profesionales,
    puestos,
    configNegocio,
  ] = await Promise.all([
    getClientesDeNegocio(negocio.id),
    getTurnosDeNegocio(negocio.id),
    getGastosDeNegocio(negocio.id),
    // R10/R12: el historial de cobros es un dato central de todos los rubros.
    getCobrosDeNegocio(negocio.id),
    esGimnasio ? getAlumnosDeNegocio(negocio.id) : Promise.resolve([]),
    esGimnasio ? getProgresoDeNegocio(negocio.id) : Promise.resolve([]),
    esGimnasio ? getRutinasDeNegocio(negocio.id) : Promise.resolve([]),
    esGimnasio ? getEjerciciosDeNegocio(negocio.id) : Promise.resolve([]),
    // Peluquería/taller: catálogo para el alta/edición de turnos desde la agenda.
    cargaServicios ? getServiciosDeNegocio(negocio.id) : Promise.resolve([]),
    // Servicio técnico: equipos con cliente embebido + pasajes a "listo".
    esServicioTecnico ? getEquiposDeNegocio(negocio.id) : Promise.resolve([]),
    esServicioTecnico
      ? getHistorialListosDeNegocio(negocio.id)
      : Promise.resolve([]),
    // Equipo del negocio (Ronda 5): alimenta el selector de la agenda.
    getProfesionalesDeNegocio(negocio.id),
    // Puestos físicos (Ronda 7): solo peluquería; 0 puestos no cambia la UI.
    esPeluqueria ? getPuestosDeNegocio(negocio.id) : Promise.resolve([]),
    // Horarios de atención (Ronda 9): config del negocio (JSONB).
    getConfigNegocioPorId(negocio.id),
  ]);

  const hoy = hoyArgentina();
  const ahora = horaArgentina();
  const mesActual = hoy.slice(0, 7);
  const activos = clientes.filter((c) => c.estado === "activo").length;
  // Ingresos reales del mes (issue #177): se suman los cobros registrados
  // (reparaciones, cuotas, etc.), no las cuotas proyectadas de los clientes.
  const ingresoMes = totalCobradoDelMes(cobros, mesActual);
  const gastosMes = gastos
    .filter((g) => g.fecha?.startsWith(mesActual))
    .reduce((s, g) => s + Number(g.monto || 0), 0);
  // Un turno cancelado o no asistido no cuenta ni se lista como próximo.
  const turnosVigentes = turnos.filter(
    (t) => t.estado !== "cancelado" && t.estado !== "no_asistio",
  );
  const turnosHoy = turnosVigentes.filter((t) => t.fecha === hoy);
  // Issue #187: ventana de planificación semanal del dashboard (hoy + 6).
  const turnosSemana = proximosTurnos(turnosVigentes, hoy, 7);
  // Ronda 10: contador de reservas online sin ver (se limpia al abrir la
  // sección "Reservas nuevas" con la server action marcarReservasVistas).
  const vistasReservas = reservasVistasHasta(configNegocio);
  const reservasNuevasCount = contarReservasNuevas(turnos, vistasReservas);

  return (
    <NegocioShell
      slug={slug}
      negocio={negocio}
      clientes={clientes}
      turnos={turnos}
      gastos={gastos}
      cobros={cobros}
      activos={activos}
      ingresoMes={ingresoMes}
      gastosMes={gastosMes}
      turnosHoy={turnosHoy}
      turnosSemana={turnosSemana}
      hoy={hoy}
      ahora={ahora}
      esOwner={esOwner}
      alumnos={alumnos}
      progreso={progreso}
      rutinas={rutinas}
      ejercicios={ejercicios}
      servicios={servicios}
      equipos={equipos}
      historialListos={historialListos}
      profesionales={profesionales}
      puestos={puestos}
      horarios={configNegocio?.horarios ?? null}
      vistaInicial={vistaInicial}
      reservasNuevasCount={reservasNuevasCount}
      reservasVistasHasta={vistasReservas}
    />
  );
}
