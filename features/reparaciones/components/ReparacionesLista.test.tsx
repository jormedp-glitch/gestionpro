// features/reparaciones/components/ReparacionesLista.test.tsx
//
// Lista del taller: deuda visible, filtro "Con deuda", días solo para activos
// y "Entregado DD/MM" para entregados/sin reparación.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/servicios/components/ServiciosCatalogo", () => ({
  ServiciosCatalogo: () => null,
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));

import { ReparacionesLista } from "./ReparacionesLista";
import type {
  EquipoConCliente,
  CobroEquipo,
} from "@/features/reparaciones/data/reparaciones";

const HOY = "2026-12-07";

function equipo(
  parcial: Partial<EquipoConCliente> &
    Pick<EquipoConCliente, "id" | "numero_orden" | "estado">,
): EquipoConCliente {
  return {
    negocio_id: "negocio-1",
    cliente_id: "cliente-1",
    servicio_id: null,
    acceso_token: "token",
    categoria: "Notebook",
    marca: "Lenovo",
    modelo: "T14",
    numero_serie: "SN-1",
    problema_reportado: "No enciende",
    accesorios: null,
    fecha_ingreso: "2026-12-01T12:00:00Z",
    fecha_estimada_entrega: null,
    tecnico_asignado: null,
    tecnico_id: null,
    presupuesto: null,
    presupuesto_aceptado: null,
    precio_final: null,
    fecha_entrega: null,
    observaciones_internas: null,
    created_at: "2026-12-01T12:00:00Z",
    clientes: { nombre: "Ana", telefono: "11 5555-0001" },
    ...parcial,
  };
}

function renderLista(equipos: EquipoConCliente[], cobros: CobroEquipo[] = []) {
  return render(
    <ReparacionesLista
      slug="taller"
      equipos={equipos}
      servicios={[]}
      cobrosEquipo={cobros}
      hoy={HOY}
      profesionales={[]}
    />,
  );
}

describe("ReparacionesLista · deuda y días", () => {
  const ENTREGADO_CON_DEUDA = equipo({
    id: "e1",
    numero_orden: "9001",
    estado: "entregado",
    presupuesto: 47000,
    fecha_entrega: "2026-11-01T12:00:00Z",
  });
  const ENTREGADO_SALDADO = equipo({
    id: "e2",
    numero_orden: "9002",
    estado: "entregado",
    presupuesto: 10000,
    fecha_entrega: "2026-08-10T12:00:00Z",
    fecha_ingreso: "2026-08-01T12:00:00Z",
  });

  it("muestra 'Debe $X' y 'Entregado DD/MM' sin contador de días", () => {
    renderLista([ENTREGADO_CON_DEUDA], [{ equipo_id: "e1", monto: 20000 }]);

    expect(screen.getByText("Debe $27.000")).toBeInTheDocument();
    expect(screen.getByText("Entregado 01/11/2026")).toBeInTheDocument();
    expect(screen.queryByText(/^\d+d$/)).not.toBeInTheDocument();
  });

  it("un entregado viejo no muestra '30d' en rojo", () => {
    renderLista([ENTREGADO_SALDADO], [{ equipo_id: "e2", monto: 10000 }]);

    expect(screen.queryByText(/^\d+d$/)).not.toBeInTheDocument();
    expect(screen.getByText("Entregado 10/08/2026")).toBeInTheDocument();
  });

  it("el filtro 'Con deuda' muestra solo entregados con saldo", async () => {
    const user = userEvent.setup();
    renderLista(
      [ENTREGADO_CON_DEUDA, ENTREGADO_SALDADO],
      [
        { equipo_id: "e1", monto: 20000 },
        { equipo_id: "e2", monto: 10000 },
      ],
    );

    await user.click(screen.getByRole("button", { name: /Con deuda/ }));

    expect(screen.getByText("9001")).toBeInTheDocument();
    expect(screen.queryByText("9002")).not.toBeInTheDocument();
  });

  it("un equipo activo con pago parcial muestra 'Seña $X'", () => {
    renderLista(
      [
        equipo({
          id: "e3",
          numero_orden: "9003",
          estado: "en_reparacion",
          presupuesto: 30000,
        }),
      ],
      [{ equipo_id: "e3", monto: 10000 }],
    );

    expect(screen.getByText("Seña $10.000")).toBeInTheDocument();
  });
});
