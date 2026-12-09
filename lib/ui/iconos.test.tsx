// lib/ui/iconos.test.tsx
//
// Cobertura de los íconos SVG inline: cada uno renderiza un <svg> decorativo
// (aria-hidden) y respeta className.

import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import {
  IconoChevron,
  IconoLaptop,
  IconoPesa,
  IconoPlay,
  IconoWhatsApp,
} from "./iconos";

const ICONOS = [
  ["IconoPesa", IconoPesa],
  ["IconoLaptop", IconoLaptop],
  ["IconoWhatsApp", IconoWhatsApp],
  ["IconoPlay", IconoPlay],
  ["IconoChevron", IconoChevron],
] as const;

describe("iconos", () => {
  it.each(ICONOS)("%s renderiza un svg decorativo con la clase", (_, Icono) => {
    const { container } = render(<Icono className="size-4" />);
    const svg = container.querySelector("svg");
    expect(svg).not.toBeNull();
    expect(svg).toHaveAttribute("aria-hidden", "true");
    expect(svg).toHaveClass("size-4");
  });
});
