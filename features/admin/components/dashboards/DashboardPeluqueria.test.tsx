// features/admin/components/dashboards/DashboardPeluqueria.test.tsx
//
// Tests del dashboard de peluquería: KPIs, turnos de mañana para recordar y
// clientes que no vuelven (Paso E), con tolerancia a cliente_id nulo.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { DashboardPeluqueria } from "./DashboardPeluqueria";
import type { Cliente } from "@/features/clientes/data/clientes";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Horarios } from "@/lib/domain/horarios";

const HOY = "2026-12-07"; // lunes
const MANANA = "2026-12-08";

function turno(
  parcial: Partial<Turno> & Pick<Turno, "id" | "fecha" | "hora">,
): Turno {
  return {
    acceso_token: "token-fixture",
    cliente_id: null,
    cliente_nombre: "Cliente",
    created_at: null,
    duracion: 60,
    estado: "confirmado",
    lugar: null,
    negocio_id: "negocio-1",
    notas: null,
    servicio: "Corte",
    servicio_id: null,
    precio: null,
    telefono: null,
    ...parcial,
  };
}

function cliente(
  parcial: Partial<Cliente> & Pick<Cliente, "id" | "nombre">,
): Cliente {
  return {
    negocio_id: "negocio-1",
    telefono: null,
    plan: "plan_mensual",
    cuota: 0,
    vence: null,
    estado: "activo",
    created_at: "",
    frecuencia_unidad: "mes",
    frecuencia_intervalo: 1,
    ...parcial,
  };
}

function renderDashboard({
  turnos = [],
  clientes = [],
  ingresoMes = 0,
  horarios,
}: {
  turnos?: Turno[];
  clientes?: Cliente[];
  ingresoMes?: number;
  horarios?: Horarios | null;
} = {}) {
  return render(
    <DashboardPeluqueria
      slug="pelo-test"
      hoy={HOY}
      ahora="20:00"
      ingresoMes={ingresoMes}
      turnos={turnos}
      clientes={clientes}
      negocioNombre="Peluquería Test"
      horarios={horarios}
    />,
  );
}

describe("DashboardPeluqueria · KPIs", () => {
  it("calcula turnos de hoy, ocupación semanal, ingreso y ticket promedio", () => {
    renderDashboard({
      ingresoMes: 40000,
      turnos: [
        turno({ id: "t1", fecha: HOY, hora: "10:00", duracion: 30 }),
        turno({
          id: "t2",
          fecha: HOY,
          hora: "11:00",
          duracion: 90,
          estado: "completado",
        }),
        turno({
          id: "t3",
          fecha: HOY,
          hora: "12:00",
          duracion: 60,
          estado: "cancelado",
        }),
        turno({
          id: "t4",
          fecha: MANANA,
          hora: "09:00",
          duracion: 30,
        }),
        turno({
          id: "t5",
          fecha: "2026-12-01",
          hora: "15:00",
          duracion: 60,
          estado: "completado",
        }),
        turno({
          id: "t6",
          fecha: "2026-11-30",
          hora: "16:00",
          duracion: 60,
          estado: "completado",
        }),
        // Domingo: no hay horario disponible, así que no suma ocupación.
        turno({
          id: "t7",
          fecha: "2026-12-13",
          hora: "10:00",
          duracion: 120,
        }),
      ],
    });

    // t1 + t2 (el cancelado no cuenta).
    expect(screen.getByText("Turnos hoy").parentElement).toHaveTextContent("2");

    // Semana 07/12 al 13/12: t1 30 + t2 90 + t4 30 = 150 de 3600 min (4%).
    const ocupacion = screen.getByText("Ocupación de la semana").parentElement;
    expect(ocupacion).toHaveTextContent("4%");
    expect(ocupacion).toHaveTextContent("150 / 3600 min");

    expect(screen.getByText("Ingreso mes").parentElement).toHaveTextContent(
      "$40.000",
    );

    // Visitas del mes: t2 + t5 = 2; ticket = 40000 / 2.
    const ticket = screen.getByText("Ticket promedio").parentElement;
    expect(ticket).toHaveTextContent("$20.000");
    expect(ticket).toHaveTextContent("2 visitas");

    expect(
      screen.getByText(
        /Ocupación calculada con horario 9 a 19 hs, lunes a sábado/,
      ),
    ).toBeInTheDocument();
  });

  it("con la agenda vacía muestra ceros y los vacíos de pendientes", () => {
    renderDashboard();

    expect(screen.getByText("Turnos hoy").parentElement).toHaveTextContent("0");
    expect(
      screen.getByText("Ocupación de la semana").parentElement,
    ).toHaveTextContent("0%");
    expect(
      screen.getByText("Ocupación de la semana").parentElement,
    ).toHaveTextContent("0 / 3600 min");
    expect(screen.getByText("Ticket promedio").parentElement).toHaveTextContent(
      "$0",
    );
    expect(screen.getByText("Ticket promedio").parentElement).toHaveTextContent(
      "Sin visitas completadas",
    );
    expect(
      screen.getByText("No hay turnos para mañana 👌"),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No hay clientes para recontactar 👌"),
    ).toBeInTheDocument();
  });

  it("no muestra Alertas de cobro de plan", () => {
    renderDashboard();

    expect(screen.queryByText(/Alertas de cobro/)).not.toBeInTheDocument();
  });
});

describe("DashboardPeluqueria · horarios configurados (Ronda 9)", () => {
  it("calcula la ocupación y el texto con los horarios del negocio", () => {
    const horarios: Horarios = {
      dias: {
        "0": { abierto: false },
        "1": { abierto: true, desde: "10:00", hasta: "14:00" },
        "2": { abierto: true, desde: "10:00", hasta: "14:00" },
        "3": { abierto: true, desde: "10:00", hasta: "14:00" },
        "4": { abierto: true, desde: "10:00", hasta: "14:00" },
        "5": { abierto: true, desde: "10:00", hasta: "14:00" },
        "6": { abierto: true, desde: "09:00", hasta: "13:00" },
      },
    };
    renderDashboard({
      horarios,
      turnos: [
        // Lunes y martes (abiertos): 60 + 60 = 120 min ocupados.
        turno({ id: "t1", fecha: HOY, hora: "10:00", duracion: 60 }),
        turno({ id: "t2", fecha: MANANA, hora: "11:00", duracion: 60 }),
        // Domingo cerrado: no suma ocupación.
        turno({
          id: "t3",
          fecha: "2026-12-13",
          hora: "10:00",
          duracion: 120,
        }),
      ],
    });

    // Lun-Vie 4 h cada uno (1200) + Sáb 4 h (240) = 1440 min disponibles.
    const ocupacion = screen.getByText("Ocupación de la semana").parentElement;
    expect(ocupacion).toHaveTextContent("8%");
    expect(ocupacion).toHaveTextContent("120 / 1440 min");
    expect(
      screen.getByText(
        /Ocupación calculada con el horario de atención configurado: Lun a Vie 10:00-14:00 · Sáb 9:00-13:00/,
      ),
    ).toBeInTheDocument();
  });
});

describe("DashboardPeluqueria · sin cerrar y estados resueltos", () => {
  it("excluye cancelado y no_asistio del contador de turnos de hoy", () => {
    renderDashboard({
      turnos: [
        turno({ id: "t1", fecha: HOY, hora: "10:00", estado: "confirmado" }),
        turno({ id: "t2", fecha: HOY, hora: "11:00", estado: "cancelado" }),
        turno({ id: "t3", fecha: HOY, hora: "12:00", estado: "no_asistio" }),
      ],
    });

    expect(screen.getByText("Turnos hoy").parentElement).toHaveTextContent("1");
  });

  it("muestra la alerta de turnos sin cerrar con link a Turnos y cobros", () => {
    renderDashboard({
      // Confirmado de ayer: quedó sin cerrar.
      turnos: [turno({ id: "t1", fecha: "2026-12-06", hora: "10:00" })],
    });

    const alerta = screen.getByRole("link", { name: /sin cerrar/ });
    expect(alerta).toHaveAttribute("href", "/pelo-test/gestion");
  });
});

describe("DashboardPeluqueria · pendientes (Paso E)", () => {
  it("muestra los turnos de mañana y el botón de WhatsApp", () => {
    renderDashboard({
      turnos: [
        turno({
          id: "t1",
          fecha: MANANA,
          hora: "10:00",
          cliente_nombre: "Ana",
          telefono: "11 5555-1234",
          servicio: "Corte",
        }),
      ],
    });

    expect(
      screen.getByText(/Turnos de mañana para recordar/),
    ).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Avisar por WhatsApp" }),
    ).toBeInTheDocument();
  });

  it("muestra clientes con última visita > 45 días e ignora cliente_id nulo", () => {
    const vieja = cliente({
      id: "c1",
      nombre: "Ana Vieja",
      telefono: "11 5555-0001",
    });
    const reciente = cliente({
      id: "c2",
      nombre: "Cliente Reciente",
      telefono: "11 5555-0002",
    });

    renderDashboard({
      clientes: [vieja, reciente],
      turnos: [
        turno({
          id: "t1",
          fecha: "2026-10-01",
          hora: "10:00",
          cliente_id: "c1",
          cliente_nombre: "Ana Vieja",
          estado: "completado",
        }),
        turno({
          id: "t2",
          fecha: "2026-12-01",
          hora: "10:00",
          cliente_id: "c2",
          cliente_nombre: "Cliente Reciente",
          estado: "completado",
        }),
        turno({
          id: "t3",
          fecha: "2026-10-01",
          hora: "11:00",
          cliente_id: null,
          cliente_nombre: "Sin cliente id",
          estado: "completado",
        }),
      ],
    });

    expect(screen.getByText(/Clientes que no vuelven/)).toBeInTheDocument();
    expect(screen.getByText("Ana Vieja")).toBeInTheDocument();
    expect(screen.getByText(/hace 67 días/)).toBeInTheDocument();
    expect(screen.queryByText("Cliente Reciente")).not.toBeInTheDocument();
    expect(screen.queryByText("Sin cliente id")).not.toBeInTheDocument();
  });

  it("muestra máximo 5 clientes y permite ver más", async () => {
    const user = userEvent.setup();
    const clientes = Array.from({ length: 6 }, (_, indice) =>
      cliente({
        id: `c${indice}`,
        nombre: `Cliente ${indice}`,
        telefono: "11 5555-0000",
      }),
    );
    const turnos = clientes.map((c) =>
      turno({
        id: `t-${c.id}`,
        fecha: "2026-10-01",
        hora: "10:00",
        cliente_id: c.id,
        cliente_nombre: c.nombre,
        estado: "completado",
      }),
    );

    renderDashboard({ clientes, turnos });

    expect(screen.getAllByText(/Cliente \d/)).toHaveLength(5);
    const verMas = screen.getByRole("button", { name: /Ver más/ });
    expect(verMas).toBeInTheDocument();

    await user.click(verMas);

    expect(screen.getAllByText(/Cliente \d/)).toHaveLength(6);
  });
});
