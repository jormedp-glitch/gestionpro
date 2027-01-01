// features/reservas/components/LogoPaginasPublicas.test.tsx
//
// Logo del negocio en las páginas públicas: /[slug]/reservar y
// /[slug]/turno/[token] lo muestran solo si hay URL válida; si la imagen falla
// se oculta sin romper la página.

import { fireEvent, render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetPaginaReservas, mockGetTurnoPorToken, mockConsumirLimite } =
  vi.hoisted(() => ({
    mockGetPaginaReservas: vi.fn(),
    mockGetTurnoPorToken: vi.fn(),
    mockConsumirLimite: vi.fn(),
  }));

vi.mock("@/lib/server/reservas-publicas", () => ({
  getPaginaReservas: mockGetPaginaReservas,
}));
vi.mock("@/lib/server/negocio-config", () => ({
  getTurnoPorToken: mockGetTurnoPorToken,
}));
vi.mock("@/features/reservas/actions/rate-limit", () => ({
  consumirLimiteReserva: mockConsumirLimite,
  MENSAJE_DEMASIADOS_INTENTOS:
    "Hiciste muchos intentos seguidos. Esperá unos minutos y volvé a probar.",
}));
vi.mock("@/features/reservas/components/ReservarWizard", () => ({
  ReservarWizard: () => <div data-testid="wizard" />,
}));
vi.mock("@/features/reservas/components/CancelarTurnoBoton", () => ({
  CancelarTurnoBoton: () => null,
}));

import ReservarPage from "../../../app/[slug]/reservar/page";
import TurnoPublicoPage from "../../../app/[slug]/turno/[token]/page";
import { LogoNegocio } from "./LogoNegocio";
import { CONFIG_RESERVAS } from "@/lib/domain/reservas";

const TOKEN = "11111111-1111-4111-8111-111111111111";

function paginaReservas(logoUrl: string | null) {
  return {
    negocioNombre: "Pelu Test",
    color: null,
    logoUrl,
    direccion: null,
    whatsapp: null,
    config: CONFIG_RESERVAS.peluqueria,
    horarios: null,
    servicios: [
      {
        id: "s1",
        nombre: "Corte",
        duracion_min: 30,
        precio: 5000,
        puesto_tipo: null,
      },
    ],
    profesionales: [],
    fechaMin: "2026-12-30",
    fechaMax: "2027-01-29",
  };
}

function turnoPublico(logoUrl: string | null) {
  return {
    negocioNombre: "Pelu Test",
    profesionalNombre: null,
    profesionalFotoUrl: null,
    servicio: "Corte",
    fecha: "2026-12-31",
    hora: "10:00",
    estado: "confirmado",
    direccion: null,
    whatsapp: null,
    color: null,
    logoUrl,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsumirLimite.mockResolvedValue({ permitido: true });
});

describe("LogoNegocio", () => {
  it("muestra la imagen con alt y se oculta si falla la carga", () => {
    render(<LogoNegocio src="https://cdn.test/logo.png" nombre="Pelu Test" />);
    const img = screen.getByAltText("Logo de Pelu Test");
    expect(img).toBeInTheDocument();
    fireEvent.error(img);
    expect(screen.queryByAltText("Logo de Pelu Test")).not.toBeInTheDocument();
  });

  it("sin URL no renderiza nada", () => {
    const { container } = render(<LogoNegocio src={null} nombre="Pelu Test" />);
    expect(container).toBeEmptyDOMElement();
  });
});

describe("/[slug]/reservar — logo", () => {
  it("con logo válido lo muestra centrado arriba del nombre", async () => {
    mockGetPaginaReservas.mockResolvedValue(
      paginaReservas("https://cdn.test/logo.png"),
    );
    const ui = await ReservarPage({
      params: Promise.resolve({ slug: "pelu-test" }),
    });
    render(ui);

    const logo = screen.getByAltText("Logo de Pelu Test");
    expect(logo).toHaveAttribute("src", "https://cdn.test/logo.png");
    expect(
      screen.getByRole("heading", { name: "Reservá en Pelu Test" }),
    ).toBeInTheDocument();
  });

  it("sin logo la página queda como hoy (sin <img>)", async () => {
    mockGetPaginaReservas.mockResolvedValue(paginaReservas(null));
    const ui = await ReservarPage({
      params: Promise.resolve({ slug: "pelu-test" }),
    });
    render(ui);

    expect(screen.queryByAltText("Logo de Pelu Test")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Reservá en Pelu Test" }),
    ).toBeInTheDocument();
  });

  it("sin reservas online muestra el mensaje de siempre", async () => {
    mockGetPaginaReservas.mockResolvedValue(null);
    const ui = await ReservarPage({
      params: Promise.resolve({ slug: "pelu-test" }),
    });
    render(ui);
    expect(
      screen.getByText("Este negocio todavía no recibe reservas online."),
    ).toBeInTheDocument();
  });
});

describe("/[slug]/turno/[token] — logo", () => {
  it("con logo válido lo muestra en el encabezado junto al turno", async () => {
    mockGetTurnoPorToken.mockResolvedValue(
      turnoPublico("https://cdn.test/logo.png"),
    );
    const ui = await TurnoPublicoPage({
      params: Promise.resolve({ slug: "pelu-test", token: TOKEN }),
    });
    render(ui);

    const logo = screen.getByAltText("Logo de Pelu Test");
    expect(logo).toHaveAttribute("src", "https://cdn.test/logo.png");
    expect(
      screen.getByRole("heading", { name: "Pelu Test te espera" }),
    ).toBeInTheDocument();
  });

  it("sin logo el encabezado queda como hoy", async () => {
    mockGetTurnoPorToken.mockResolvedValue(turnoPublico(null));
    const ui = await TurnoPublicoPage({
      params: Promise.resolve({ slug: "pelu-test", token: TOKEN }),
    });
    render(ui);

    expect(screen.queryByAltText("Logo de Pelu Test")).not.toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Pelu Test te espera" }),
    ).toBeInTheDocument();
  });
});

describe("/[slug]/turno/[token] — límite de intentos por IP", () => {
  it("supera el límite: muestra el mensaje único y no consulta el turno", async () => {
    mockConsumirLimite.mockResolvedValue({ permitido: false, motivo: "tope" });

    const ui = await TurnoPublicoPage({
      params: Promise.resolve({ slug: "pelu-test", token: TOKEN }),
    });
    render(ui);

    expect(
      screen.getByText(
        "Hiciste muchos intentos seguidos. Esperá unos minutos y volvé a probar.",
      ),
    ).toBeInTheDocument();
    expect(mockGetTurnoPorToken).not.toHaveBeenCalled();
    expect(mockConsumirLimite).toHaveBeenCalledWith(
      "turno",
      null,
      expect.any(String),
    );
  });

  it("falla del RPC de límite: deja pasar (fail-open) y muestra el turno", async () => {
    mockConsumirLimite.mockResolvedValue({ permitido: false, motivo: "error" });
    mockGetTurnoPorToken.mockResolvedValue(turnoPublico(null));

    const ui = await TurnoPublicoPage({
      params: Promise.resolve({ slug: "pelu-test", token: TOKEN }),
    });
    render(ui);

    expect(mockGetTurnoPorToken).toHaveBeenCalledWith("pelu-test", TOKEN);
    expect(
      screen.getByRole("heading", { name: "Pelu Test te espera" }),
    ).toBeInTheDocument();
  });
});
