// features/admin/components/NegocioHeader-reservas.test.tsx
//
// Ronda 10: la pestaña "Reservas" (con contador de nuevas) aparece solo para
// rubros con reservas online (peluquería y profe) y no para taller.

import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/auth/actions", () => ({ logout: vi.fn() }));

import { NegocioHeader } from "./NegocioHeader";
import type { Negocio } from "@/lib/auth/dal";

const BASE: Negocio = {
  id: "negocio-1",
  nombre: "Negocio Test",
  slug: "negocio-test",
  rubro: "peluqueria",
  disciplina: null,
  created_at: "2026-01-01T00:00:00Z",
};

function renderHeader(rubro: string, reservasNuevas = 0) {
  return render(
    <NegocioHeader
      slug={BASE.slug}
      negocio={{ ...BASE, rubro }}
      esOwner
      activa="dashboard"
      reservasNuevas={reservasNuevas}
    />,
  );
}

describe("NegocioHeader — Reservas nuevas (Ronda 10)", () => {
  it("peluquería: muestra Reservas con el contador de nuevas", () => {
    renderHeader("peluqueria", 3);
    const link = screen.getByRole("link", { name: /Reservas \(3\)/ });
    expect(link).toHaveAttribute("href", "/negocio-test?vista=reservas");
  });

  it("profe: muestra Reservas sin contador si no hay nuevas", () => {
    renderHeader("profesor", 0);
    expect(screen.getByRole("link", { name: /Reservas/ })).toHaveAttribute(
      "href",
      "/negocio-test?vista=reservas",
    );
  });

  it("taller: no muestra la pestaña Reservas", () => {
    renderHeader("servicio_tecnico", 0);
    expect(
      screen.queryByRole("link", { name: /Reservas/ }),
    ).not.toBeInTheDocument();
  });
});
