// features/admin/components/dashboards/DashboardReparaciones.test.tsx
//
// Tests del dashboard de servicio técnico (Paso 2): KPIs, contadores por
// estado con link filtrado, entregas prometidas, listos sin retirar y estados
// vacíos. Se renderiza el componente real con datos fijos (sin DB ni actions).

import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { DashboardReparaciones } from "./DashboardReparaciones";
import type {
  EquipoConCliente,
  HistorialReparacion,
} from "@/features/reparaciones/data/reparaciones";
import type { Cobro } from "@/features/cobros/data/cobros";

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
    numero_serie: null,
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
    clientes: { nombre: "Ana", telefono: "+54 9 11 5555-0001" },
    ...parcial,
  };
}

function historial(equipoId: string, fecha: string): HistorialReparacion {
  return {
    id: `hist-${equipoId}`,
    equipo_id: equipoId,
    negocio_id: "negocio-1",
    estado_anterior: "en_reparacion",
    estado_nuevo: "listo_para_retirar",
    comentario: null,
    fecha,
    usuario: "QA",
  };
}

function cobro(
  equipoId: string,
  monto: number,
  parcial: Partial<Cobro> = {},
): Cobro {
  return {
    id: `cobro-${equipoId}-${monto}`,
    negocio_id: "negocio-1",
    cliente_id: "cliente-1",
    turno_id: null,
    equipo_id: equipoId,
    monto,
    concepto: null,
    medio_pago: "efectivo",
    fecha: "2026-12-01",
    created_at: "2026-12-01T12:00:00Z",
    ...parcial,
  };
}

function renderDashboard(
  equipos: EquipoConCliente[],
  historialListos: HistorialReparacion[] = [],
  cobros: Cobro[] = [],
) {
  return render(
    <DashboardReparaciones
      slug="cirowhite"
      equipos={equipos}
      historialListos={historialListos}
      cobros={cobros}
      ingresoMes={25000}
      hoy={HOY}
    />,
  );
}

describe("DashboardReparaciones (Paso 2)", () => {
  it("muestra los 4 KPIs con el ingreso y los días del listo más viejo", () => {
    renderDashboard(
      [
        equipo({ id: "e1", numero_orden: "9001", estado: "recibido" }),
        equipo({ id: "e2", numero_orden: "9002", estado: "en_diagnostico" }),
        equipo({
          id: "e3",
          numero_orden: "9003",
          estado: "en_reparacion",
          fecha_estimada_entrega: "2026-12-09",
        }),
        equipo({
          id: "e4",
          numero_orden: "9004",
          estado: "listo_para_retirar",
          fecha_ingreso: "2026-11-20T12:00:00Z",
          clientes: { nombre: "Ana", telefono: "+54 9 11 5555-0001" },
        }),
        equipo({
          id: "e5",
          numero_orden: "9005",
          estado: "presupuesto_enviado",
        }),
        equipo({ id: "e6", numero_orden: "9006", estado: "entregado" }),
      ],
      [historial("e4", "2026-11-27T12:00:00Z")],
    );

    expect(
      screen.getByText("Equipos en taller").parentElement,
    ).toHaveTextContent("5");
    expect(
      screen.getByText("Listos sin retirar").parentElement,
    ).toHaveTextContent("1");
    expect(
      screen.getByText("Listos sin retirar").parentElement,
    ).toHaveTextContent("Más viejo: 10 días");
    expect(
      screen.getByText("Presupuestos sin respuesta").parentElement,
    ).toHaveTextContent("1");
    expect(screen.getByText("Ingreso mes").parentElement).toHaveTextContent(
      "$25.000",
    );
    // El entregado no cuenta como "en taller".
    expect(screen.queryByText(/9006/)).not.toBeInTheDocument();
  });

  it("linkea cada etapa del flujo a la lista filtrada por ?estado=", () => {
    renderDashboard([
      equipo({ id: "e1", numero_orden: "9001", estado: "recibido" }),
      equipo({ id: "e2", numero_orden: "9002", estado: "en_diagnostico" }),
      equipo({ id: "e3", numero_orden: "9003", estado: "en_reparacion" }),
      equipo({ id: "e4", numero_orden: "9004", estado: "listo_para_retirar" }),
    ]);

    expect(
      screen.getByRole("link", { name: "Ver 1 equipo en Recibido" }),
    ).toHaveAttribute("href", "/cirowhite/reparaciones?estado=recibido");
    expect(
      screen.getByRole("link", { name: "Ver 1 equipo en En diagnóstico" }),
    ).toHaveAttribute("href", "/cirowhite/reparaciones?estado=en_diagnostico");
    expect(
      screen.getByRole("link", { name: "Ver 1 equipo en En reparación" }),
    ).toHaveAttribute("href", "/cirowhite/reparaciones?estado=en_reparacion");
    expect(
      screen.getByRole("link", { name: "Ver 1 equipo en Listo para retirar" }),
    ).toHaveAttribute(
      "href",
      "/cirowhite/reparaciones?estado=listo_para_retirar",
    );
  });

  it("muestra las entregas prometidas dentro de 7 días y omite las de afuera", () => {
    renderDashboard([
      equipo({
        id: "e1",
        numero_orden: "9001",
        estado: "en_reparacion",
        fecha_estimada_entrega: "2026-12-09",
      }),
      equipo({
        id: "e2",
        numero_orden: "9002",
        estado: "recibido",
        fecha_estimada_entrega: "2026-12-20",
      }),
      equipo({ id: "e3", numero_orden: "9003", estado: "entregado" }),
    ]);

    expect(screen.getByText(/09\/12\/2026/)).toBeInTheDocument();
    expect(screen.queryByText(/20\/12\/2026/)).not.toBeInTheDocument();
  });

  it("muestra el WhatsApp de recordatorio para un listo de más de 7 días", () => {
    renderDashboard(
      [
        equipo({
          id: "e4",
          numero_orden: "9004",
          estado: "listo_para_retirar",
          fecha_ingreso: "2026-11-20T12:00:00Z",
        }),
      ],
      [historial("e4", "2026-11-27T12:00:00Z")],
    );

    expect(screen.getByText("10 días")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Recordar retiro de Ana por WhatsApp",
      }),
    ).toBeInTheDocument();
  });

  it("muestra estados vacíos prolijos cuando no hay datos", () => {
    render(
      <DashboardReparaciones
        slug="cirowhite"
        equipos={[]}
        historialListos={[]}
        cobros={[]}
        ingresoMes={0}
        hoy={HOY}
      />,
    );

    expect(
      screen.getByText("No hay entregas prometidas 👌"),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No hay equipos listos hace más de 7 días/),
    ).toBeInTheDocument();
    expect(
      screen.getByText("No hay entregados con saldo pendiente 👌"),
    ).toBeInTheDocument();
  });
});

describe("DashboardReparaciones · entregados con saldo pendiente", () => {
  it("muestra cliente, equipo, saldo, días y WhatsApp de reclamo", () => {
    renderDashboard(
      [
        equipo({
          id: "e1",
          numero_orden: "9001",
          estado: "entregado",
          presupuesto: 47000,
          fecha_entrega: "2026-12-01T12:00:00Z",
          clientes: { nombre: "Ana", telefono: "+54 9 11 5555-0001" },
        }),
      ],
      [],
      [cobro("e1", 20000)],
    );

    expect(screen.getByText("$27.000")).toBeInTheDocument();
    expect(screen.getByText("Hace 6 días de la entrega")).toBeInTheDocument();
    expect(
      screen.getByRole("button", {
        name: "Reclamar saldo de Ana por WhatsApp",
      }),
    ).toBeInTheDocument();
  });

  it("no incluye entregados con saldo 0", () => {
    renderDashboard(
      [
        equipo({
          id: "e1",
          numero_orden: "9001",
          estado: "entregado",
          presupuesto: 47000,
          fecha_entrega: "2026-12-01T12:00:00Z",
        }),
      ],
      [],
      [cobro("e1", 47000)],
    );

    expect(
      screen.getByText("No hay entregados con saldo pendiente 👌"),
    ).toBeInTheDocument();
    expect(screen.queryByText("$47.000")).not.toBeInTheDocument();
  });
});
