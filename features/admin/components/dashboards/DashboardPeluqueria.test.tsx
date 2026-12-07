// features/admin/components/dashboards/DashboardPeluqueria.test.tsx
//
// Tests del dashboard de peluquería (Paso 3, alcance reducido): las 4
// tarjetas y la ausencia de las secciones pendientes / alertas de plan.

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DashboardPeluqueria } from "./DashboardPeluqueria";
import type { Turno } from "@/features/turnos/data/turnos";

const HOY = "2026-12-07"; // lunes

function turno(
  parcial: Partial<Turno> & Pick<Turno, "id" | "fecha" | "hora">,
): Turno {
  return {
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

describe("DashboardPeluqueria (Paso 3)", () => {
  it("calcula turnos de hoy, ocupación semanal, ingreso y ticket promedio", () => {
    render(
      <DashboardPeluqueria
        hoy={HOY}
        ingresoMes={40000}
        turnos={[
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
            fecha: "2026-12-08",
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
        ]}
      />,
    );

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

  it("no muestra Alertas de cobro ni las secciones pendientes", () => {
    render(<DashboardPeluqueria hoy={HOY} ingresoMes={0} turnos={[]} />);

    expect(screen.queryByText(/Alertas de cobro/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Turnos de mañana/)).not.toBeInTheDocument();
    expect(
      screen.queryByText(/Clientes que no vuelven/),
    ).not.toBeInTheDocument();
  });

  it("con la agenda vacía muestra ceros y el detalle de visitas", () => {
    render(<DashboardPeluqueria hoy={HOY} ingresoMes={0} turnos={[]} />);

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
  });
});
