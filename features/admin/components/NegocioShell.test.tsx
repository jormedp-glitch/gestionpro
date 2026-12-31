// features/admin/components/NegocioShell.test.tsx
//
// Test del shell del negocio: navegación = core común (Dashboard · Agenda ·
// Caja) + UNA entrada de gestión por rubro (link a /gestion o /reparaciones).
// Las viejas pestañas Cobros/Clientes/Rutinas ya no aparecen. Se renderiza el
// shell REAL con las secciones hijas mockeadas para no arrastrar las Server
// Actions ni las lecturas de cada feature.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/actions", () => ({ logout: vi.fn() }));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));
vi.mock("@/features/admin/components/DashboardResumen", () => ({
  DashboardResumen: () => <div data-testid="seccion-dashboard" />,
}));
vi.mock("@/features/turnos/components/TurnosAgenda", () => ({
  TurnosAgenda: () => <div data-testid="seccion-agenda" />,
}));
vi.mock("@/features/turnos/components/NuevoTurnoModal", () => ({
  NuevoTurnoModal: () => null,
}));
vi.mock("@/features/clientes/components/ClientesLista", () => ({
  ClientesLista: () => <div data-testid="seccion-clientes" />,
}));
vi.mock("@/features/clientes/components/NuevoClienteModal", () => ({
  NuevoClienteModal: () => null,
}));
vi.mock("@/features/cobros/components/CobrosNegocio", () => ({
  CobrosNegocio: () => <div data-testid="seccion-cobros" />,
}));
vi.mock("@/features/gastos/components/GastosCaja", () => ({
  GastosCaja: () => <div data-testid="seccion-gastos" />,
}));
vi.mock("@/features/gym/components/AlumnosGym", () => ({
  AlumnosGym: () => <div data-testid="seccion-alumnos" />,
}));
vi.mock("@/features/gym/components/RutinasGym", () => ({
  RutinasGym: () => <div data-testid="seccion-rutinas" />,
}));
vi.mock("@/features/gym/components/BibliotecaEjercicios", () => ({
  BibliotecaEjercicios: () => <div data-testid="seccion-biblioteca" />,
}));
vi.mock("@/features/reservas/components/ReservasNuevas", () => ({
  ReservasNuevas: () => <div data-testid="seccion-reservas" />,
}));

import { NegocioShell } from "./NegocioShell";
import type { Vista } from "./NegocioHeader";

function renderShell(rubro: string, esOwner = true, vistaInicial?: Vista) {
  return render(
    <NegocioShell
      slug="gym-test"
      negocio={{
        id: "negocio-1",
        nombre: "Gym Test",
        slug: "gym-test",
        rubro,
        disciplina: null,
        created_at: "2026-01-01T00:00:00Z",
      }}
      clientes={[]}
      cobros={[]}
      turnos={[]}
      gastos={[]}
      activos={0}
      ingresoMes={0}
      gastosMes={0}
      turnosHoy={[]}
      turnosSemana={[]}
      hoy="2026-09-25"
      ahora="20:00"
      esOwner={esOwner}
      alumnos={[]}
      progreso={[]}
      rutinas={[]}
      ejercicios={[]}
      vistaInicial={vistaInicial}
    />,
  );
}

describe("NegocioShell (core común + una entrada de gestión)", () => {
  it("profesor: core + Alumnos, sin pestañas de Cobros/Rutinas/Clientes", () => {
    renderShell("profesor");

    for (const tab of [/Dashboard/, /Agenda/, /Caja/]) {
      expect(screen.getByRole("button", { name: tab })).toBeInTheDocument();
    }
    expect(screen.getByRole("link", { name: /Alumnos/ })).toHaveAttribute(
      "href",
      "/gym-test/gestion",
    );
    for (const vieja of [/Cobros/, /Rutinas/, /Entrenamientos/, /Clientes/]) {
      expect(
        screen.queryByRole("button", { name: vieja }),
      ).not.toBeInTheDocument();
    }
  });

  it("peluquería: core + Turnos y cobros en /gestion", () => {
    renderShell("peluqueria");

    for (const tab of [/Dashboard/, /Agenda/, /Caja/]) {
      expect(screen.getByRole("button", { name: tab })).toBeInTheDocument();
    }
    expect(
      screen.getByRole("link", { name: /Turnos y cobros/ }),
    ).toHaveAttribute("href", "/gym-test/gestion");
    expect(
      screen.queryByRole("button", { name: /Clientes/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Cobros/ }),
    ).not.toBeInTheDocument();
  });

  it("servicio técnico: core + Reparaciones y Agenda", () => {
    renderShell("servicio_tecnico");

    expect(screen.getByRole("link", { name: /Reparaciones/ })).toHaveAttribute(
      "href",
      "/gym-test/reparaciones",
    );
    expect(screen.getByRole("button", { name: /Agenda/ })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /Caja/ })).toBeInTheDocument();
  });

  it("el tab Agenda renderiza la sección de agenda", async () => {
    const user = userEvent.setup();
    renderShell("servicio_tecnico");

    await user.click(screen.getByRole("button", { name: /Agenda/ }));

    expect(screen.getByTestId("seccion-agenda")).toBeInTheDocument();
  });

  it("el tab activo cambia la sección renderizada sin cambiar de ruta", async () => {
    const user = userEvent.setup();
    renderShell("gimnasio");

    expect(screen.getByTestId("seccion-dashboard")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Agenda/ }));
    expect(screen.getByTestId("seccion-agenda")).toBeInTheDocument();
    expect(screen.queryByTestId("seccion-dashboard")).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Caja/ }));
    expect(screen.getByTestId("seccion-gastos")).toBeInTheDocument();
    expect(screen.queryByTestId("seccion-agenda")).not.toBeInTheDocument();
  });

  it("el link a Usuarios es solo para el owner", () => {
    renderShell("gimnasio", false);

    expect(
      screen.queryByRole("link", { name: /Usuarios/ }),
    ).not.toBeInTheDocument();
  });

  it("vistaInicial abre el shell en la sección pedida (?vista=)", () => {
    renderShell("gimnasio", true, "gastos");

    expect(screen.getByTestId("seccion-gastos")).toBeInTheDocument();
    expect(screen.queryByTestId("seccion-dashboard")).not.toBeInTheDocument();
  });

  it("regresión gimnasio: icono 🏋️ y link Alumnos a /gestion", () => {
    renderShell("gimnasio");

    expect(screen.getByText("🏋️")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Alumnos/ })).toHaveAttribute(
      "href",
      "/gym-test/gestion",
    );
  });
});
