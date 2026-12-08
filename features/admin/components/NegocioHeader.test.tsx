// features/admin/components/NegocioHeader.test.tsx
//
// Tests del header compartido (issue #183 + navegación por rubro): el core es
// Dashboard · Agenda · Caja y hay EXACTAMENTE UNA entrada de gestión por
// rubro (profesor→Alumnos, peluquería→Turnos y cobros, taller→Reparaciones). Las
// viejas pestañas Cobros/Clientes/Rutinas ya no se muestran. Dentro del shell
// las vistas son botones; en rutas con guard son links con `?vista=`.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/actions", () => ({ logout: vi.fn() }));

import { NegocioHeader } from "./NegocioHeader";
import type { SeccionNav, Vista } from "./NegocioHeader";
import type { Negocio } from "@/lib/auth/dal";

const NEGOCIO: Negocio = {
  id: "negocio-1",
  nombre: "Taller Test",
  slug: "taller-test",
  rubro: "peluqueria",
  disciplina: null,
  created_at: "2026-01-01T00:00:00Z",
};

function renderHeader({
  rubro = "peluqueria",
  esOwner = false,
  activa = "dashboard",
  onVista,
  negocioOverride,
}: {
  rubro?: string;
  esOwner?: boolean;
  activa?: SeccionNav;
  onVista?: (v: Vista) => void;
  negocioOverride?: Partial<Negocio>;
} = {}) {
  return render(
    <NegocioHeader
      slug={NEGOCIO.slug}
      negocio={{ ...NEGOCIO, rubro, ...negocioOverride }}
      esOwner={esOwner}
      activa={activa}
      onVista={onVista}
    />,
  );
}

describe("NegocioHeader (navegación por rubro)", () => {
  it("con onVista, click en una tab de vista delega la vista correcta", async () => {
    const user = userEvent.setup();
    const onVista = vi.fn();
    renderHeader({ onVista });

    await user.click(screen.getByRole("button", { name: /Agenda/ }));
    expect(onVista).toHaveBeenCalledWith("agenda");

    await user.click(screen.getByRole("button", { name: /Caja/ }));
    expect(onVista).toHaveBeenCalledWith("gastos");
  });

  it("sin onVista, las tabs del core son links con ?vista= (dashboard sin query)", () => {
    renderHeader();

    expect(
      screen.queryByRole("button", { name: /Dashboard/ }),
    ).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: /Dashboard/ })).toHaveAttribute(
      "href",
      "/taller-test",
    );
    expect(screen.getByRole("link", { name: /Agenda/ })).toHaveAttribute(
      "href",
      "/taller-test?vista=agenda",
    );
    expect(screen.getByRole("link", { name: /Caja/ })).toHaveAttribute(
      "href",
      "/taller-test?vista=gastos",
    );
  });

  it("peluquería: una sola entrada de gestión 'Turnos y cobros' a /gestion", () => {
    renderHeader({ rubro: "peluqueria" });

    expect(
      screen.getByRole("link", { name: /Turnos y cobros/ }),
    ).toHaveAttribute("href", "/taller-test/gestion");
    for (const vieja of [/Clientes/, /Cobros/, /Rutinas/]) {
      expect(
        screen.queryByRole("link", { name: vieja }),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByRole("button", { name: vieja }),
      ).not.toBeInTheDocument();
    }
  });

  it("profesor: una sola entrada de gestión 'Alumnos' a /gestion", () => {
    renderHeader({ rubro: "profesor" });

    expect(screen.getByRole("link", { name: /Alumnos/ })).toHaveAttribute(
      "href",
      "/taller-test/gestion",
    );
    expect(
      screen.queryByRole("link", { name: /Entrenamientos/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: /Rutinas/ }),
    ).not.toBeInTheDocument();
  });

  it("servicio técnico: 'Reparaciones' apunta a su ruta existente", () => {
    renderHeader({ rubro: "servicio_tecnico" });

    expect(screen.getByRole("link", { name: /Reparaciones/ })).toHaveAttribute(
      "href",
      "/taller-test/reparaciones",
    );
    expect(
      screen.queryByRole("link", { name: /Turnos y cobros/ }),
    ).not.toBeInTheDocument();
  });

  it("marca la sección activa (botones del shell)", () => {
    renderHeader({ activa: "agenda", onVista: vi.fn() });

    expect(screen.getByRole("button", { name: /Agenda/ })).toHaveClass(
      "bg-accent/15",
      "text-accent-ink",
    );
    expect(screen.getByRole("button", { name: /Dashboard/ })).toHaveClass(
      "bg-transparent",
      "text-muted-foreground",
    );
  });

  it("marca la gestión activa en su ruta", () => {
    renderHeader({ rubro: "peluqueria", activa: "gestion" });

    expect(screen.getByRole("link", { name: /Turnos y cobros/ })).toHaveClass(
      "bg-accent/15",
      "text-accent-ink",
    );
  });

  it("marca Reparaciones activa en su ruta", () => {
    renderHeader({ rubro: "servicio_tecnico", activa: "reparaciones" });

    expect(screen.getByRole("link", { name: /Reparaciones/ })).toHaveClass(
      "bg-accent/15",
      "text-accent-ink",
    );
  });

  it("Usuarios no aparece para un no-owner", () => {
    renderHeader({ esOwner: false });

    expect(
      screen.queryByRole("link", { name: /Usuarios/ }),
    ).not.toBeInTheDocument();
  });

  it("Usuarios aparece para el owner y se marca activo cuando corresponde", () => {
    renderHeader({ esOwner: true, activa: "usuarios" });

    const usuarios = screen.getByRole("link", { name: /Usuarios/ });
    expect(usuarios).toHaveAttribute("href", "/taller-test/usuarios");
    expect(usuarios).toHaveClass("bg-accent/15", "text-accent-ink");
  });
});

describe("NegocioHeader (disciplina + icono)", () => {
  it("profesor: 'Nombre — Disciplina' solo con profesor y disciplina no vacía", () => {
    renderHeader({
      rubro: "profesor",
      negocioOverride: { nombre: "Ana", disciplina: "Patín" },
    });

    expect(screen.getByText("Ana — Patín")).toBeInTheDocument();
  });

  it("profesor sin disciplina: solo el nombre, sin separador ni texto vacío", () => {
    renderHeader({
      rubro: "profesor",
      negocioOverride: { nombre: "Ana", disciplina: null },
    });

    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.queryByText(/—/)).not.toBeInTheDocument();
  });

  it("profesor con disciplina whitespace/vacía: solo el nombre", () => {
    renderHeader({
      rubro: "profesor",
      negocioOverride: { nombre: "Ana", disciplina: "" },
    });

    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.queryByText(/—/)).not.toBeInTheDocument();
  });

  it("rubro no profesor: la disciplina nunca se muestra aunque exista", () => {
    renderHeader({
      rubro: "gimnasio",
      negocioOverride: { nombre: "El Oso", disciplina: "CrossFit" },
    });

    expect(screen.getByText("El Oso")).toBeInTheDocument();
    expect(screen.queryByText(/CrossFit/)).not.toBeInTheDocument();
    expect(screen.queryByText(/—/)).not.toBeInTheDocument();
  });

  it("profesor: icono del rubro 🏃", () => {
    renderHeader({ rubro: "profesor" });

    expect(screen.getByText("🏃")).toBeInTheDocument();
  });
});
