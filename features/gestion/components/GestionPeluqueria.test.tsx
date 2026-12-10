// features/gestion/components/GestionPeluqueria.test.tsx
//
// Módulo de peluquería: contadores confirmado/atendido/cobrado, total del mes,
// filtro por estado y cobro en contexto del turno (precio del servicio).

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/turnos/actions/turnos", () => ({
  completarTurno: vi.fn(),
  marcarNoAsistio: vi.fn(),
}));
vi.mock("@/features/cobros/actions/cobros", () => ({
  registrarCobroContexto: vi.fn(),
}));
vi.mock("@/features/clientes/actions/clientes", () => ({
  agregarClienteSimple: vi.fn(),
}));
vi.mock("@/features/turnos/components/NuevoTurnoModal", () => ({
  NuevoTurnoModal: () => null,
}));
vi.mock("@/features/servicios/components/ServiciosCatalogo", () => ({
  ServiciosCatalogo: () => <div data-testid="catalogo" />,
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));

import { GestionPeluqueria } from "./GestionPeluqueria";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Servicio } from "@/features/servicios/data/servicios";
import type { Cobro } from "@/features/cobros/data/cobros";

const HOY = "2026-09-25";

function turno(parcial: Partial<Turno>): Turno {
  return {
    id: "t1",
    negocio_id: "negocio-1",
    acceso_token: "token-fixture",
    cliente_id: null,
    cliente_nombre: "Cliente A",
    created_at: null,
    duracion: 30,
    estado: "confirmado",
    fecha: HOY,
    hora: "10:00",
    lugar: null,
    notas: null,
    servicio: "Corte",
    servicio_id: "s1",
    precio: 12000,
    telefono: null,
    ...parcial,
  };
}

const SERVICIOS: Servicio[] = [
  {
    id: "s1",
    negocio_id: "negocio-1",
    nombre: "Corte",
    precio: 12000,
    duracion_min: 30,
    activo: true,
    orden: 1,
    created_at: "2026-01-01T00:00:00Z",
    puesto_tipo: null,
  },
];

const COBROS: Cobro[] = [
  {
    id: "c1",
    negocio_id: "negocio-1",
    cliente_id: null,
    turno_id: "t3",
    equipo_id: null,
    monto: 12000,
    concepto: "Corte",
    medio_pago: "efectivo",
    fecha: HOY,
    created_at: "2026-09-25T10:00:00Z",
  },
];

const TURNOS: Turno[] = [
  turno({ id: "t1", cliente_nombre: "Cliente A" }),
  turno({
    id: "t2",
    cliente_nombre: "Cliente B",
    estado: "completado",
    hora: "11:00",
  }),
  turno({
    id: "t3",
    cliente_nombre: "Cliente C",
    estado: "completado",
    hora: "12:00",
  }),
];

const TURNO_AGOSTO = turno({
  id: "t4",
  fecha: "2026-08-10",
  estado: "completado",
  cliente_nombre: "Cliente D",
});

function renderModulo(turnos: Turno[] = TURNOS, cobros: Cobro[] = COBROS) {
  return render(
    <GestionPeluqueria
      slug="pelo-test"
      negocioNombre="Peluquería Test"
      turnos={turnos}
      clientes={[]}
      servicios={SERVICIOS}
      cobros={cobros}
      hoy={HOY}
      ahora="20:00"
      configPublica={null}
      profesionales={[]}
      puestos={[]}
    />,
  );
}

const TURNO_AYER = turno({
  id: "t-ayer",
  fecha: "2026-09-24",
  cliente_nombre: "Cliente Ayer",
  estado: "confirmado",
});

describe("GestionPeluqueria", () => {
  it("muestra contadores y total del mes", () => {
    renderModulo();

    const confirmados = screen.getByRole("button", { name: /Confirmados/ });
    const atendidos = screen.getByRole("button", { name: /Atendidos/ });
    const cobrados = screen.getByRole("button", { name: /Cobrados/ });
    expect(within(confirmados).getByText("1")).toBeInTheDocument();
    expect(within(atendidos).getByText("2")).toBeInTheDocument();
    expect(within(cobrados).getByText("1")).toBeInTheDocument();
    expect(screen.getByText(/Total del mes:/)).toHaveTextContent("$12.000");
  });

  it("expone 'Editar' en los turnos no cobrados", () => {
    renderModulo();

    expect(screen.getAllByRole("button", { name: /Editar/ })).toHaveLength(2);
  });

  it("bloquea el turno cobrado (sin editar ni volver a cobrar)", () => {
    renderModulo();

    expect(screen.getByText("🔒 Cobrado")).toBeInTheDocument();
    expect(screen.getByText(/\$12\.000 · Efectivo/)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: /Editar/ })).toHaveLength(2);
    expect(screen.getAllByRole("button", { name: /Cobrar/ })).toHaveLength(2);
  });

  it("filtra por estado cobrado", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(screen.getByRole("button", { name: /Cobrados/ }));

    expect(screen.getByText("Cliente C")).toBeInTheDocument();
    expect(screen.queryByText("Cliente A")).not.toBeInTheDocument();
    expect(screen.queryByText("Cliente B")).not.toBeInTheDocument();
  });

  it("busca por cliente", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.type(
      screen.getByRole("searchbox", { name: "Buscar turnos" }),
      "B",
    );

    expect(screen.getByText("Cliente B")).toBeInTheDocument();
    expect(screen.queryByText("Cliente A")).not.toBeInTheDocument();
  });

  it("abre el alta simple de cliente (sin plan/cuota)", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(screen.getByRole("button", { name: "+ Agregar cliente" }));

    expect(screen.getByText("+ Nuevo cliente")).toBeInTheDocument();
    expect(screen.getByLabelText("Nombre del cliente")).toBeInTheDocument();
    expect(screen.getByLabelText("Teléfono del cliente")).toBeInTheDocument();
    expect(screen.getByLabelText("Email del cliente")).toBeInTheDocument();
    // No hay campos de membresía en el alta de peluquería.
    expect(screen.queryByLabelText(/Cuota/)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/Plan/)).not.toBeInTheDocument();
  });

  it("'Cobrar' abre el cobro en contexto con el precio del servicio", async () => {
    const user = userEvent.setup();
    renderModulo();

    const botones = screen.getAllByRole("button", { name: /Cobrar/ });
    await user.click(botones[0]);

    expect(screen.getByText("💵 Registrar cobro")).toBeInTheDocument();
    expect(screen.getByRole("textbox", { name: "Monto" })).toHaveValue("12000");
  });

  it("el período Hoy solo muestra los turnos de hoy", async () => {
    const user = userEvent.setup();
    renderModulo([...TURNOS, TURNO_AGOSTO]);

    expect(screen.getByText("Cliente A")).toBeInTheDocument();
    expect(screen.queryByText("Cliente D")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Mes" }));
    expect(screen.queryByText("Cliente D")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Todos" }));
    expect(screen.getByText("Cliente D")).toBeInTheDocument();
  });

  it("'Por cobrar' suma toda la deuda y no cambia con el período", async () => {
    const user = userEvent.setup();
    renderModulo([...TURNOS, TURNO_AGOSTO]);

    const porCobrar = screen.getByRole("button", { name: /Por cobrar/ });
    expect(within(porCobrar).getByText("2")).toBeInTheDocument();
    expect(within(porCobrar).getByText("$24.000")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Todos" }));
    expect(within(porCobrar).getByText("2")).toBeInTheDocument();
    expect(within(porCobrar).getByText("$24.000")).toBeInTheDocument();
  });

  it("el filtro Por cobrar muestra deuda histórica aunque el período sea Mes", async () => {
    const user = userEvent.setup();
    renderModulo([...TURNOS, TURNO_AGOSTO]);

    await user.click(screen.getByRole("button", { name: "Mes" }));
    await user.click(screen.getByRole("button", { name: /Por cobrar/ }));

    expect(screen.getByText("Cliente B")).toBeInTheDocument();
    expect(screen.getByText("Cliente D")).toBeInTheDocument();
    expect(screen.queryByText("Cliente A")).not.toBeInTheDocument();
  });

  it("un turno confirmado de ayer aparece en el aviso y en el filtro Sin cerrar", async () => {
    const user = userEvent.setup();
    renderModulo([TURNO_AYER]);

    // Con período Hoy el turno de ayer no se lista, pero el aviso aparece.
    expect(screen.queryByText("Cliente Ayer")).not.toBeInTheDocument();
    const aviso = screen.getByRole("button", { name: /sin cerrar/ });

    // El aviso ignora el período: al clickearlo se ven esos turnos.
    await user.click(aviso);
    expect(screen.getByText("Cliente Ayer")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "✓ Atendido" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "No vino" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Editar/ })).toBeInTheDocument();
  });

  it("no muestra el aviso cuando no hay turnos sin cerrar", () => {
    renderModulo([
      turno({ id: "hoy", estado: "confirmado", fecha: HOY, hora: "21:00" }),
    ]);

    // Con ahora 20:00 un turno de hoy a las 21:00 todavía no terminó.
    expect(
      screen.queryByRole("button", { name: /sin cerrar/ }),
    ).not.toBeInTheDocument();
  });

  it("cancelado y no vino se muestran legibles y sin acciones", () => {
    renderModulo([
      turno({
        id: "tc",
        cliente_nombre: "Cancelado A",
        estado: "cancelado",
      }),
      turno({
        id: "tn",
        cliente_nombre: "No vino B",
        estado: "no_asistio",
        hora: "11:00",
      }),
    ]);

    expect(screen.getByText("Cancelado A")).toBeInTheDocument();
    expect(screen.getByText("No vino B")).toBeInTheDocument();
    expect(screen.getByText("Cancelado")).toBeInTheDocument();
    expect(screen.getByText("No vino")).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Cobrar/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Editar/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /✓ Atendido/ }),
    ).not.toBeInTheDocument();
  });
});
