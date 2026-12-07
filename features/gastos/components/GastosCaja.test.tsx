// features/gastos/components/GastosCaja.test.tsx
//
// Paso A: "Anular" con confirmación (no ✕).
// Paso B: selector Hoy/Semana/Mes con flechas, KPIs y lista filtrados.
// Paso C: lista única ingresos + gastos, orden descendente, colores, íconos,
// medio de pago y suma de la lista = KPIs en los tres períodos.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { eliminarGastoMock } = vi.hoisted(() => ({
  eliminarGastoMock: vi.fn(async () => ({ ok: true })),
}));

vi.mock("@/features/gastos/actions/gastos", () => ({
  agregarGasto: vi.fn(async () => ({ ok: false })),
  eliminarGasto: eliminarGastoMock,
}));

import { GastosCaja } from "./GastosCaja";
import type { Cobro } from "@/features/cobros/data/cobros";
import type { Gasto } from "@/features/gastos/data/gastos";

const HOY = "2026-12-07";

const GASTO_DIC: Gasto = {
  id: "g-dic",
  negocio_id: "n1",
  descripcion: "Gasto diciembre",
  monto: 2000,
  fecha: "2026-12-07",
  created_at: "2026-12-07T12:00:00Z",
  medio_pago: "efectivo",
  categoria: "Insumos",
};

const GASTO_NOV: Gasto = {
  id: "g-nov",
  negocio_id: "n1",
  descripcion: "Gasto noviembre",
  monto: 1000,
  fecha: "2026-11-10",
  created_at: "2026-11-10T12:00:00Z",
  medio_pago: "transferencia",
  categoria: "Servicios",
};

const COBRO_DIC: Cobro = {
  id: "c-dic",
  negocio_id: "n1",
  cliente_id: null,
  turno_id: null,
  equipo_id: null,
  monto: 10000,
  concepto: "Cobro diciembre",
  medio_pago: "efectivo",
  fecha: "2026-12-07",
  created_at: "2026-12-07T13:00:00Z",
};

const COBRO_NOV: Cobro = {
  id: "c-nov",
  negocio_id: "n1",
  cliente_id: null,
  turno_id: null,
  equipo_id: null,
  monto: 5000,
  concepto: "Cobro noviembre",
  medio_pago: "transferencia",
  fecha: "2026-11-15",
  created_at: "2026-11-15T13:00:00Z",
};

const COBRO_TARJETA: Cobro = {
  id: "c-tarjeta",
  negocio_id: "n1",
  cliente_id: null,
  turno_id: null,
  equipo_id: null,
  monto: 3000,
  concepto: "Cobro tarjeta",
  medio_pago: "tarjeta",
  fecha: "2026-12-07",
  created_at: "2026-12-07T11:00:00Z",
};

const GASTO_TRANSFERENCIA: Gasto = {
  id: "g-transf",
  negocio_id: "n1",
  descripcion: "Gasto transferencia",
  monto: 1000,
  fecha: "2026-12-07",
  created_at: "2026-12-07T10:00:00Z",
  medio_pago: "transferencia",
  categoria: "Servicios",
};

function renderCaja({
  gastos = [],
  cobros = [],
}: {
  gastos?: Gasto[];
  cobros?: Cobro[];
} = {}) {
  return render(
    <GastosCaja
      slug="cirowhite"
      gastos={gastos}
      cobros={cobros}
      hoy={HOY}
      showToast={() => {}}
    />,
  );
}

/** Suma los importes visibles de la lista para un signo. */
function sumaLista(sign: "+" | "−"): number {
  const signo = sign === "+" ? "\\+" : sign;
  return screen
    .getAllByText(new RegExp(`^${signo} \\$`))
    .map((el) => Number((el.textContent ?? "").replace(/\D/g, "")))
    .reduce((total, monto) => total + monto, 0);
}

/** Extrae el importe de una tarjeta KPI (Ingresos/Gastos/Neto). */
function sumaKpi(label: "Ingresos" | "Gastos" | "Neto"): number {
  const texto = screen.getByText(label).parentElement?.textContent ?? "";
  return Number(texto.replace(/\D/g, ""));
}

/** La suma de la lista debe coincidir exactamente con los KPIs. */
function expectTotalesCoinciden() {
  expect(sumaLista("+")).toBe(sumaKpi("Ingresos"));
  expect(sumaLista("−")).toBe(sumaKpi("Gastos"));
  expect(sumaKpi("Ingresos") - sumaKpi("Gastos")).toBe(sumaKpi("Neto"));
}

describe("GastosCaja · Anular (Paso A)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("muestra Anular (no ✕) y pide confirmación antes de borrar", async () => {
    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);

    const user = userEvent.setup();
    renderCaja({ gastos: [GASTO_DIC] });

    const boton = screen.getByRole("button", {
      name: "Anular Gasto diciembre",
    });
    expect(boton).toHaveTextContent("Anular");
    expect(screen.queryByText("✕")).not.toBeInTheDocument();

    await user.click(boton);

    expect(confirm).toHaveBeenCalledWith("¿Anular este movimiento?");
    expect(eliminarGastoMock).not.toHaveBeenCalled();
  });
});

describe("GastosCaja · lista única y períodos (Pasos B y C)", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("arranca en Mes, mezcla ingresos/gastos y los totales coinciden", async () => {
    const user = userEvent.setup();
    renderCaja({
      gastos: [GASTO_DIC, GASTO_NOV],
      cobros: [COBRO_DIC, COBRO_NOV],
    });

    // Mes por defecto: diciembre 2026.
    expect(screen.getByText("Diciembre 2026")).toBeInTheDocument();
    expect(screen.getByText("Ingresos").parentElement).toHaveTextContent(
      "$10.000",
    );
    expect(screen.getByText("Gastos").parentElement).toHaveTextContent(
      "$2.000",
    );
    expect(screen.getByText("Neto").parentElement).toHaveTextContent("$8.000");

    // Lista única: ingreso con + verde y gasto con − rojo.
    expect(screen.getByText("Cobro diciembre")).toBeInTheDocument();
    expect(screen.getByText("Gasto diciembre")).toBeInTheDocument();
    expect(screen.getByText(/^\+ \$10\.000/)).toHaveClass("text-emerald-700");
    expect(screen.getByText(/^− \$2\.000/)).toHaveClass("text-red-600");
    expect(screen.getAllByText(/· Efectivo/).length).toBeGreaterThan(0);

    // Ingresos de solo lectura; el gasto sí se puede anular.
    expect(
      screen.queryByRole("button", { name: "Anular Cobro diciembre" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Anular Gasto diciembre" }),
    ).toBeInTheDocument();

    // Orden: mismo día, created_at más reciente primero (ingreso 13:00).
    const descripciones = screen
      .getAllByText(/^(Cobro diciembre|Gasto diciembre)$/)
      .map((el) => el.textContent);
    expect(descripciones).toEqual(["Cobro diciembre", "Gasto diciembre"]);

    expectTotalesCoinciden();

    // Flecha anterior: noviembre 2026.
    await user.click(screen.getByRole("button", { name: "Período anterior" }));

    expect(screen.getByText("Noviembre 2026")).toBeInTheDocument();
    expect(screen.getByText("Ingresos").parentElement).toHaveTextContent(
      "$5.000",
    );
    expect(screen.getByText("Gastos").parentElement).toHaveTextContent(
      "$1.000",
    );
    expect(screen.getByText("Neto").parentElement).toHaveTextContent("$4.000");
    expect(screen.getByText("Cobro noviembre")).toBeInTheDocument();
    expect(screen.getByText("Gasto noviembre")).toBeInTheDocument();
    expect(screen.queryByText("Cobro diciembre")).not.toBeInTheDocument();
    expect(screen.queryByText("Gasto diciembre")).not.toBeInTheDocument();
    expectTotalesCoinciden();

    // Hoy: vuelve al día actual.
    await user.click(screen.getByRole("button", { name: "Hoy" }));

    expect(screen.getByText("Hoy · 07/12/2026")).toBeInTheDocument();
    expect(screen.getByText("Ingresos").parentElement).toHaveTextContent(
      "$10.000",
    );
    expect(screen.getByText("Gastos").parentElement).toHaveTextContent(
      "$2.000",
    );
    expect(screen.getByText("Cobro diciembre")).toBeInTheDocument();
    expect(screen.queryByText("Cobro noviembre")).not.toBeInTheDocument();
    expectTotalesCoinciden();
  });

  it("en Semana usa lunes a domingo y los totales coinciden", async () => {
    const user = userEvent.setup();
    renderCaja({
      gastos: [GASTO_DIC, GASTO_NOV],
      cobros: [COBRO_DIC, COBRO_NOV],
    });

    await user.click(screen.getByRole("button", { name: "Semana" }));

    expect(
      screen.getByText("Semana del 07/12 al 13/12/2026"),
    ).toBeInTheDocument();
    expect(screen.getByText("Cobro diciembre")).toBeInTheDocument();
    expect(screen.queryByText("Cobro noviembre")).not.toBeInTheDocument();
    expectTotalesCoinciden();
  });

  it("muestra el estado vacío cuando no hay movimientos en el período", () => {
    renderCaja();

    expect(
      screen.getByText("Todavía no hay movimientos en este período"),
    ).toBeInTheDocument();
  });
});

describe("GastosCaja · alta de gasto sin teclear (Paso D)", () => {
  it("completa la descripción con la categoría y valida el monto", async () => {
    const user = userEvent.setup();
    const { container } = renderCaja();

    const submit = screen.getByRole("button", { name: "+ Agregar gasto" });
    expect(submit).toBeDisabled();

    await user.click(screen.getByRole("button", { name: "Insumos" }));
    const descripcionInput = container.querySelector(
      'input[name="descripcion"]',
    ) as HTMLInputElement;
    expect(descripcionInput.value).toBe("Insumos");

    await user.type(screen.getByLabelText("Detalle del gasto"), "café");
    expect(descripcionInput.value).toBe("Insumos — café");
    expect(screen.getByText("Insumos — café")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "$5.000" }));
    expect(screen.getByLabelText("Monto del gasto")).toHaveValue("5000");
    expect(submit).toBeEnabled();

    await user.clear(screen.getByLabelText("Monto del gasto"));
    await user.type(screen.getByLabelText("Monto del gasto"), "0");
    expect(submit).toBeDisabled();
    expect(
      screen.getByText("El monto debe ser mayor a 0."),
    ).toBeInTheDocument();
  });
});

describe("GastosCaja · medio de pago y franja (Paso E)", () => {
  it("ofrece los 4 medios al cargar y muestra el neto por medio del período", async () => {
    const user = userEvent.setup();
    const { container } = renderCaja({
      gastos: [GASTO_DIC, GASTO_TRANSFERENCIA],
      cobros: [COBRO_DIC, COBRO_TARJETA],
    });

    for (const label of [
      "Efectivo",
      "Transferencia",
      "Mercado Pago",
      "Tarjeta",
    ]) {
      expect(screen.getByRole("button", { name: label })).toBeInTheDocument();
    }

    const franja = screen.getByRole("region", {
      name: "Por medio de pago",
    });
    expect(within(franja).getByText("Efectivo")).toBeInTheDocument();
    expect(within(franja).getByText("$8.000")).toBeInTheDocument();
    expect(within(franja).getByText("Transferencia")).toBeInTheDocument();
    expect(within(franja).getByText("$-1.000")).toBeInTheDocument();
    expect(within(franja).getByText("Tarjeta")).toBeInTheDocument();
    expect(within(franja).getByText("$3.000")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Tarjeta" }));
    const medioInput = container.querySelector(
      'input[name="medio_pago"]',
    ) as HTMLInputElement;
    expect(medioInput.value).toBe("tarjeta");
  });
});
