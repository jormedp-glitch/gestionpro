// features/admin/components/NegocioShell.tsx
//
// Shell del negocio (client component, spec R5/A4): switcher de vista SIN
// cambio de ruta (misma navegación que el monolito original) con el
// encabezado compartido NegocioHeader (issue #183: las rutas fuera del
// shell lo reusan). Recibe los datos ya leídos en el Server Component
// (R8) y compone las secciones de cada feature; las escrituras pasan por
// Server Actions (R9). Los modales y el toast viven acá para replicar el
// comportamiento del page original.

"use client";

import { useCallback, useState } from "react";
import {
  NegocioHeader,
  type Vista,
} from "@/features/admin/components/NegocioHeader";
import { iconoRubro } from "@/lib/ui/theme";
import { sinCerrar } from "@/lib/domain/turnos";
import { esRubroConReservas, rubroUsaServicios } from "@/lib/domain/reservas";
import { ReservasNuevas } from "@/features/reservas/components/ReservasNuevas";
import { DashboardResumen } from "@/features/admin/components/DashboardResumen";
import { DashboardReparaciones } from "@/features/admin/components/dashboards/DashboardReparaciones";
import { DashboardPeluqueria } from "@/features/admin/components/dashboards/DashboardPeluqueria";
import { DashboardProfesor } from "@/features/admin/components/dashboards/DashboardProfesor";
import { TurnosAgenda } from "@/features/turnos/components/TurnosAgenda";
import { NuevoTurnoModal } from "@/features/turnos/components/NuevoTurnoModal";
import { ClientesLista } from "@/features/clientes/components/ClientesLista";
import { NuevoClienteModal } from "@/features/clientes/components/NuevoClienteModal";
import { CobrosNegocio } from "@/features/cobros/components/CobrosNegocio";
import { GastosCaja } from "@/features/gastos/components/GastosCaja";
import { AlumnosGym } from "@/features/gym/components/AlumnosGym";
import { RutinasGym } from "@/features/gym/components/RutinasGym";
import { BibliotecaEjercicios } from "@/features/gym/components/BibliotecaEjercicios";
import { toast, Toaster } from "@/lib/ui/toast";
import type { Negocio } from "@/lib/auth/dal";
import type { Cliente } from "@/features/clientes/data/clientes";
import type { Cobro } from "@/features/cobros/data/cobros";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Gasto } from "@/features/gastos/data/gastos";
import type { Servicio } from "@/features/servicios/data/servicios";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import type { Puesto } from "@/features/puestos/data/puestos";
import type { Horarios } from "@/lib/domain/horarios";
import type {
  EquipoConCliente,
  HistorialReparacion,
} from "@/features/reparaciones/data/reparaciones";
import type {
  GymAlumno,
  GymEjercicio,
  GymProgresoResumen,
  GymRutina,
} from "@/features/gym/data/gym";

export function NegocioShell({
  slug,
  negocio,
  clientes,
  cobros,
  turnos,
  gastos,
  activos,
  ingresoMes,
  gastosMes,
  turnosHoy,
  turnosSemana,
  hoy,
  ahora,
  esOwner,
  alumnos,
  progreso,
  rutinas,
  ejercicios,
  servicios,
  equipos,
  historialListos,
  profesionales,
  puestos,
  horarios,
  vistaInicial,
  reservasNuevasCount = 0,
  reservasVistasHasta = null,
}: {
  slug: string;
  negocio: Negocio;
  clientes: Cliente[];
  cobros: Cobro[];
  turnos: Turno[];
  gastos: Gasto[];
  activos: number;
  ingresoMes: number;
  gastosMes: number;
  turnosHoy: Turno[];
  /** Turnos de los próximos 7 días (issue #187), ya filtrados y ordenados. */
  turnosSemana: Turno[];
  hoy: string;
  /** Hora actual en hora argentina (HH:MM) para detectar turnos sin cerrar. */
  ahora: string;
  esOwner: boolean;
  alumnos?: GymAlumno[];
  progreso?: GymProgresoResumen[];
  rutinas?: GymRutina[];
  ejercicios?: GymEjercicio[];
  /** Catálogo de servicios de peluquería/taller (alta/edición de turnos). */
  servicios?: Servicio[];
  /** Equipos del taller con el cliente embebido (dashboard de reparaciones). */
  equipos?: EquipoConCliente[];
  /** Pasajes a "listo_para_retirar" para calcular días de espera. */
  historialListos?: HistorialReparacion[];
  /** Equipo del negocio (Ronda 5): selector de profesional en la agenda. */
  profesionales?: Profesional[];
  /** Puestos físicos (Ronda 7): disponibilidad y nombre en la agenda. */
  puestos?: Puesto[];
  /** Horarios de atención (Ronda 9): agenda, dashboard y alta de turnos. */
  horarios?: Horarios | null;
  /** Vista con la que abre el shell (`?vista=`); por defecto dashboard. */
  vistaInicial?: Vista;
  /** Contador "Reservas nuevas" (Ronda 10); se limpia al abrir la sección. */
  reservasNuevasCount?: number;
  /** `reservas_vistas_hasta` previo para marcar las nuevas en la lista. */
  reservasVistasHasta?: string | null;
}) {
  const [vista, setVista] = useState<Vista>(vistaInicial ?? "dashboard");
  const [modal, setModal] = useState<null | "turno" | "cliente">(null);
  const [modalData, setModalData] = useState<{ fecha?: string }>({});
  const [reservasNuevas, setReservasNuevas] = useState(reservasNuevasCount);
  const onReservasVistas = useCallback(() => setReservasNuevas(0), []);

  const icon = iconoRubro(negocio.rubro);
  const serviciosTurno =
    rubroUsaServicios(negocio.rubro) && servicios && servicios.length > 0
      ? servicios
      : undefined;

  const showToast = (msg: string) => {
    toast(msg, { duration: 3000 });
  };

  const abrirTurno = (fecha?: string) => {
    setModalData(fecha ? { fecha } : {});
    setModal("turno");
  };

  // Turnos confirmados ya vencidos sin resolver: alimenta la alerta del
  // dashboard del profe (la peluquería la calcula en su propio dashboard).
  const turnosSinCerrar = turnos.filter((t) => sinCerrar(t, hoy, ahora)).length;

  // Datos comunes del dashboard. Hoy los tres rubros reusan el resumen
  // genérico (Paso 1); cada dashboard propio irá tomando solo lo que necesita.
  const dashboardProps = {
    clientes,
    turnosHoy,
    turnosSemana,
    activos,
    ingresoMes,
    gastosMes,
    hoy,
    negocioNombre: negocio.nombre,
    onNuevoTurno: () => abrirTurno(hoy),
    turnosSinCerrar,
  };

  return (
    <div className="min-h-screen bg-background text-foreground">
      <NegocioHeader
        slug={slug}
        negocio={negocio}
        esOwner={esOwner}
        activa={vista}
        onVista={setVista}
        reservasNuevas={reservasNuevas}
      />

      <div className="mx-auto max-w-[960px] px-4 py-6">
        {vista === "dashboard" &&
          (negocio.rubro === "servicio_tecnico" ? (
            <DashboardReparaciones
              slug={slug}
              equipos={equipos ?? []}
              historialListos={historialListos ?? []}
              cobros={cobros}
              ingresoMes={ingresoMes}
              hoy={hoy}
            />
          ) : negocio.rubro === "peluqueria" ? (
            <DashboardPeluqueria
              slug={slug}
              turnos={turnos}
              ingresoMes={ingresoMes}
              hoy={hoy}
              ahora={ahora}
              clientes={clientes}
              negocioNombre={negocio.nombre}
              horarios={horarios}
            />
          ) : negocio.rubro === "profesor" ? (
            <DashboardProfesor
              {...dashboardProps}
              onIrAgenda={() => setVista("agenda")}
            />
          ) : (
            <DashboardResumen {...dashboardProps} />
          ))}

        {vista === "reservas" && esRubroConReservas(negocio.rubro) && (
          <ReservasNuevas
            slug={slug}
            turnos={turnos}
            vistasHasta={reservasVistasHasta}
            onVistas={onReservasVistas}
            hoy={hoy}
            showToast={showToast}
          />
        )}

        {vista === "agenda" && (
          <TurnosAgenda
            slug={slug}
            rubro={negocio.rubro}
            negocioNombre={negocio.nombre}
            turnos={turnos}
            hoy={hoy}
            ahora={ahora}
            servicios={serviciosTurno}
            clientes={clientes}
            disciplina={negocio.disciplina}
            profesionales={profesionales}
            puestos={puestos}
            horarios={horarios}
            esOwner={esOwner}
            entregas={equipos?.map((equipo) => ({
              id: equipo.id,
              fecha_estimada_entrega: equipo.fecha_estimada_entrega,
              estado: equipo.estado,
              numero_orden: equipo.numero_orden,
              categoria: equipo.categoria,
              marca: equipo.marca,
              clientes: equipo.clientes,
            }))}
            // Issue #189: el alta usa la fecha del día seleccionado.
            onNuevoTurno={abrirTurno}
            showToast={showToast}
          />
        )}

        {vista === "clientes" && (
          <ClientesLista
            slug={slug}
            clientes={clientes}
            negocioNombre={negocio.nombre}
            icon={icon}
            cobros={cobros}
            hoy={hoy}
            onNuevoCliente={() => {
              setModalData({});
              setModal("cliente");
            }}
            showToast={showToast}
          />
        )}

        {vista === "alumnos" && (
          <AlumnosGym
            slug={slug}
            alumnos={alumnos ?? []}
            progreso={progreso ?? []}
            showToast={showToast}
          />
        )}

        {vista === "rutinas" && (
          <>
            <RutinasGym
              slug={slug}
              rutinas={rutinas ?? []}
              showToast={showToast}
            />
            <div className="mt-8">
              <BibliotecaEjercicios
                slug={slug}
                ejercicios={ejercicios ?? []}
                showToast={showToast}
              />
            </div>
          </>
        )}

        {vista === "cobros" && (
          <CobrosNegocio
            cobros={cobros}
            clientes={clientes}
            hoy={hoy}
            registro={
              negocio.rubro === "profesor"
                ? {
                    slug,
                    alumnoIds: (alumnos ?? []).map((a) => a.cliente_id),
                    onToast: showToast,
                  }
                : undefined
            }
          />
        )}

        {vista === "gastos" && (
          <GastosCaja
            slug={slug}
            gastos={gastos}
            cobros={cobros}
            hoy={hoy}
            showToast={showToast}
          />
        )}
      </div>

      {modal === "turno" && (
        <NuevoTurnoModal
          slug={slug}
          rubro={negocio.rubro}
          fechaInicial={modalData.fecha || hoy}
          hoy={hoy}
          // Aviso no bloqueante de superposición (#190) con los turnos ya
          // cargados del negocio.
          turnosExistentes={turnos}
          servicios={serviciosTurno}
          clientes={clientes}
          disciplina={negocio.disciplina}
          profesionales={profesionales}
          puestos={puestos}
          horarios={horarios}
          esOwner={esOwner}
          onClose={() => setModal(null)}
          onToast={showToast}
        />
      )}

      {modal === "cliente" && (
        <NuevoClienteModal
          slug={slug}
          onClose={() => setModal(null)}
          onToast={showToast}
        />
      )}

      <Toaster />
    </div>
  );
}
