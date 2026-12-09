// lib/domain/faq.test.ts
//
// Preguntas frecuentes públicas: cantidad, textos genéricos y mención de
// alias/WhatsApp solo cuando la config los tiene.

import { describe, expect, it } from "vitest";
import { preguntasFrecuentesPortal, preguntasFrecuentesTaller } from "./faq";
import type { ConfigNegocio } from "./config-negocio";

const CONFIG: ConfigNegocio = {
  whatsapp: "11 5555-1234",
  alias: "mi.negocio.mp",
  titular: "Ana",
  logoUrl: "",
  color: "",
  direccion: "",
  portadaUrl: "",
};

describe("preguntasFrecuentesTaller", () => {
  it("tiene 4 preguntas", () => {
    expect(preguntasFrecuentesTaller(null)).toHaveLength(4);
  });

  it("menciona alias y WhatsApp cuando la config los trae", () => {
    const texto = preguntasFrecuentesTaller(CONFIG)
      .map((p) => p.respuesta)
      .join(" ");
    expect(texto).toContain("mi.negocio.mp");
    expect(texto).toContain("11 5555-1234");
  });

  it("sin config no menciona alias ni WhatsApp", () => {
    const texto = preguntasFrecuentesTaller(null)
      .map((p) => p.respuesta)
      .join(" ");
    expect(texto).not.toContain("alias:");
    expect(texto).not.toContain("WhatsApp al");
  });
});

describe("preguntasFrecuentesPortal", () => {
  it("tiene 3 preguntas", () => {
    expect(preguntasFrecuentesPortal(null)).toHaveLength(3);
  });

  it("menciona alias y WhatsApp cuando la config los trae", () => {
    const texto = preguntasFrecuentesPortal(CONFIG)
      .map((p) => p.respuesta)
      .join(" ");
    expect(texto).toContain("mi.negocio.mp");
    expect(texto).toContain("11 5555-1234");
  });
});
