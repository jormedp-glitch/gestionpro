// lib/ui/public-theme.test.ts
//
// Tema claro forzado de páginas públicas: color-scheme light + tokens claros
// (evita texto blanco sobre tarjetas blancas con modo oscuro del dispositivo).

import { describe, expect, it } from "vitest";
import { ESTILO_PAGINA_PUBLICA } from "./public-theme";

describe("ESTILO_PAGINA_PUBLICA", () => {
  it("fija color-scheme light, color de texto explícito y tokens claros", () => {
    const estilo = ESTILO_PAGINA_PUBLICA as Record<string, string>;
    expect(estilo.colorScheme).toBe("light");
    expect(estilo.color).toBe("#171717");
    expect(estilo["--background"]).toBe("#ffffff");
    expect(estilo["--foreground"]).toBe("#171717");
    expect(estilo["--card"]).toBe("#ffffff");
    expect(estilo["--card-foreground"]).toBe("#171717");
    expect(estilo["--muted-foreground"]).toBe("#6b6b74");
    expect(estilo["--input"]).toBe("#e4e4e7");
    expect(estilo["--border"]).toBe("#e4e4e7");
  });
});
