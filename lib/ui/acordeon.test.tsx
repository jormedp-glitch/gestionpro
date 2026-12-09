// lib/ui/acordeon.test.tsx
//
// Acordeón de FAQ: muestra preguntas, abre/cierra con un botón accesible y
// solo deja una respuesta abierta a la vez.

import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { Acordeon } from "./acordeon";

const ITEMS = [
  { pregunta: "¿Cuánto tarda?", respuesta: "Depende del diagnóstico." },
  { pregunta: "¿Cómo pago?", respuesta: "Por transferencia o efectivo." },
];

describe("Acordeon", () => {
  it("muestra el título y abre/cierra una pregunta", async () => {
    const user = userEvent.setup();
    render(<Acordeon items={ITEMS} titulo="Preguntas frecuentes" />);

    expect(screen.getByText("Preguntas frecuentes")).toBeInTheDocument();

    const primera = screen.getByRole("button", { name: "¿Cuánto tarda?" });
    expect(primera).toHaveAttribute("aria-expanded", "false");

    await user.click(primera);
    expect(primera).toHaveAttribute("aria-expanded", "true");

    await user.click(primera);
    expect(primera).toHaveAttribute("aria-expanded", "false");
  });

  it("al abrir otra, cierra la anterior", async () => {
    const user = userEvent.setup();
    render(<Acordeon items={ITEMS} />);

    const primera = screen.getByRole("button", { name: "¿Cuánto tarda?" });
    const segunda = screen.getByRole("button", { name: "¿Cómo pago?" });

    await user.click(primera);
    expect(primera).toHaveAttribute("aria-expanded", "true");

    await user.click(segunda);
    expect(primera).toHaveAttribute("aria-expanded", "false");
    expect(segunda).toHaveAttribute("aria-expanded", "true");
  });

  it("sin título no renderiza encabezado", () => {
    render(<Acordeon items={ITEMS} />);
    expect(screen.queryByText("Preguntas frecuentes")).not.toBeInTheDocument();
  });
});
