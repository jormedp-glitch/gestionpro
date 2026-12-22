// features/config/components/HorariosConfig.test.tsx
//
// El corte (desde/hasta) solo se muestra cuando "Cortar al mediodía" está
// tildado en ese día; nunca con datos vacíos/inválidos del config.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/config/actions/config", () => ({
  guardarHorarios: vi.fn(),
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));

import type { Horarios } from "@/lib/domain/horarios";
import { HorariosConfig } from "./HorariosConfig";

function horariosConCorte(clave: string, corte: unknown): Horarios {
  const dias: Record<string, unknown> = {};
  for (const dia of ["0", "1", "2", "3", "4", "5", "6"]) {
    dias[dia] = { abierto: true, desde: "08:00", hasta: "20:00" };
  }
  dias[clave] = { ...(dias[clave] as object), corte };
  return { dias } as unknown as Horarios;
}

describe("HorariosConfig (corte opcional)", () => {
  it("sin corte tildado no muestra los selectores desde/hasta", () => {
    render(<HorariosConfig slug="negocio" horarios={null} />);

    expect(
      screen.queryByLabelText("Lunes corte desde"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Lunes corte hasta"),
    ).not.toBeInTheDocument();
    const checks = screen.getAllByLabelText("Cortar al mediodía");
    expect(checks).toHaveLength(7);
    for (const check of checks) {
      expect(check).not.toBeChecked();
    }
  });

  it("al tildar aparecen los selectores con 13:00 y 15:00, y al destildar se ocultan", async () => {
    const user = userEvent.setup();
    render(<HorariosConfig slug="negocio" horarios={null} />);
    const [lunes] = screen.getAllByLabelText("Cortar al mediodía");

    await user.click(lunes);

    expect(screen.getByLabelText("Lunes corte desde")).toHaveValue("13:00");
    expect(screen.getByLabelText("Lunes corte hasta")).toHaveValue("15:00");

    await user.click(lunes);

    expect(
      screen.queryByLabelText("Lunes corte desde"),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByLabelText("Lunes corte hasta"),
    ).not.toBeInTheDocument();
  });

  it("un corte guardado vacío/inválido se ignora (no aparecen selectores en 00:00)", () => {
    for (const corte of [
      { desde: "", hasta: "" },
      { desde: "00:00", hasta: "00:00" },
    ]) {
      const { unmount } = render(
        <HorariosConfig
          slug="negocio"
          horarios={horariosConCorte("1", corte)}
        />,
      );

      expect(
        screen.queryByLabelText("Lunes corte desde"),
      ).not.toBeInTheDocument();
      expect(
        screen.queryByLabelText("Lunes corte hasta"),
      ).not.toBeInTheDocument();
      for (const check of screen.getAllByLabelText("Cortar al mediodía")) {
        expect(check).not.toBeChecked();
      }
      unmount();
    }
  });
});
