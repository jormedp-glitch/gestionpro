// features/reservas/components/PublicPagesTheme.test.tsx
//
// Todas las páginas públicas sin login deben tener el contenedor raíz con
// color de texto explícito (text-neutral-900) y color-scheme light + tokens
// claros, para que el modo oscuro del dispositivo no las rompa.

import { render } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetPaginaReservas,
  mockGetTurnoPorToken,
  mockGetDatosSeguimiento,
  mockGetConfigPortal,
  mockGetPortalExtra,
  mockCreateClient,
  mockConsumirLimite,
} = vi.hoisted(() => ({
  mockGetPaginaReservas: vi.fn(),
  mockGetTurnoPorToken: vi.fn(),
  mockGetDatosSeguimiento: vi.fn(),
  mockGetConfigPortal: vi.fn(),
  mockGetPortalExtra: vi.fn(),
  mockCreateClient: vi.fn(),
  mockConsumirLimite: vi.fn(),
}));

vi.mock("@/lib/server/reservas-publicas", () => ({
  getPaginaReservas: mockGetPaginaReservas,
}));
vi.mock("@/lib/server/negocio-config", () => ({
  getTurnoPorToken: mockGetTurnoPorToken,
  getDatosSeguimientoPorToken: mockGetDatosSeguimiento,
  getConfigPublicaPorTokenPortal: mockGetConfigPortal,
  getPortalExtraPorToken: mockGetPortalExtra,
}));
vi.mock("@/lib/supabase/server", () => ({ createClient: mockCreateClient }));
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
vi.mock("@/features/reservas/components/LogoNegocio", () => ({
  LogoNegocio: () => null,
}));
vi.mock("@/features/portal/components/PortalAlumno", () => ({
  PortalAlumno: () => <div data-testid="portal" />,
}));
vi.mock("@/features/seguimiento/components/SeguimientoContenido", () => ({
  SeguimientoContenido: () => <div data-testid="seguimiento" />,
}));

import ReservarPage from "../../../app/[slug]/reservar/page";
import TurnoPublicoPage from "../../../app/[slug]/turno/[token]/page";
import SeguimientoPage from "../../../app/[slug]/seguimiento/[orden]/page";
import PortalAlumnoPage from "../../../app/[slug]/portal/[token]/page";
import { CONFIG_RESERVAS } from "@/lib/domain/reservas";

const TOKEN = "11111111-1111-4111-8111-111111111111";

function expectContenedorPublico(root: Element | null) {
  expect(root).not.toBeNull();
  const elemento = root as HTMLElement;
  expect(elemento.className).toContain("text-neutral-900");
  expect(elemento.style.colorScheme).toBe("light");
  expect(elemento.style.getPropertyValue("--background")).toBe("#ffffff");
  expect(elemento.style.getPropertyValue("--card-foreground")).toBe("#171717");
  // jsdom serializa el color inline hex a rgb.
  expect(elemento.style.color).toBe("rgb(23, 23, 23)");
}

beforeEach(() => {
  vi.clearAllMocks();
  mockConsumirLimite.mockResolvedValue({ permitido: true });
});

describe("páginas públicas — scope claro contra modo oscuro", () => {
  it("/[slug]/reservar disponible: contenedor raíz claro", async () => {
    mockGetPaginaReservas.mockResolvedValue({
      negocioNombre: "Pelu Test",
      color: null,
      logoUrl: null,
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
    });
    const ui = await ReservarPage({
      params: Promise.resolve({ slug: "pelu-test" }),
    });
    const { container } = render(ui);
    expectContenedorPublico(container.firstElementChild);
  });

  it("/[slug]/reservar no disponible: contenedor raíz claro", async () => {
    mockGetPaginaReservas.mockResolvedValue(null);
    const ui = await ReservarPage({
      params: Promise.resolve({ slug: "pelu-test" }),
    });
    const { container } = render(ui);
    expectContenedorPublico(container.firstElementChild);
  });

  it("/[slug]/turno/[token] disponible: contenedor raíz claro", async () => {
    mockGetTurnoPorToken.mockResolvedValue({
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
      logoUrl: null,
    });
    const ui = await TurnoPublicoPage({
      params: Promise.resolve({ slug: "pelu-test", token: TOKEN }),
    });
    const { container } = render(ui);
    expectContenedorPublico(container.firstElementChild);
  });

  it("/[slug]/turno/[token] link inválido: contenedor raíz claro", async () => {
    const ui = await TurnoPublicoPage({
      params: Promise.resolve({ slug: "pelu-test", token: "no-es-uuid" }),
    });
    const { container } = render(ui);
    expectContenedorPublico(container.firstElementChild);
  });

  it("/[slug]/seguimiento/[orden] enlace vencido: contenedor raíz claro", async () => {
    const ui = await SeguimientoPage({
      params: Promise.resolve({ slug: "taller", orden: "0042" }),
      searchParams: Promise.resolve({ token: "no-es-uuid" }),
    });
    const { container } = render(ui);
    expectContenedorPublico(container.firstElementChild);
  });

  it("/[slug]/portal/[token] link inválido: contenedor raíz claro", async () => {
    const ui = await PortalAlumnoPage({
      params: Promise.resolve({ slug: "gym", token: "no-es-uuid" }),
    });
    const { container } = render(ui);
    expectContenedorPublico(container.firstElementChild);
  });
});
