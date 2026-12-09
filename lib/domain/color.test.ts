// lib/domain/color.test.ts
//
// Reglas del sistema de color por negocio: parseo, contraste WCAG, texto
// legible sobre la marca y derivaciones.

import { describe, expect, it } from "vitest";
import {
  COLOR_MARCA_DEFAULT,
  aclararHex,
  colorMarca,
  colorTextoSobre,
  contraste,
  oscurecerHex,
  parseHex,
} from "./color";

describe("parseHex", () => {
  it("acepta #RGB y #RRGGBB (con o sin #)", () => {
    expect(parseHex("#abc")).toEqual([170, 187, 204]);
    expect(parseHex("#A78BFA")).toEqual([167, 139, 250]);
    expect(parseHex("A78BFA")).toEqual([167, 139, 250]);
  });

  it("rechaza valores inválidos", () => {
    expect(parseHex("violeta")).toBeNull();
    expect(parseHex("#12345")).toBeNull();
    expect(parseHex("")).toBeNull();
  });
});

describe("contraste", () => {
  it("blanco vs negro es 21:1", () => {
    expect(contraste("#ffffff", "#000000")).toBeCloseTo(21, 0);
  });

  it("mismo color es 1:1", () => {
    expect(contraste("#7C3AED", "#7C3AED")).toBeCloseTo(1, 5);
  });
});

describe("colorTextoSobre", () => {
  it("elige el texto con mayor contraste y garantiza AA (>= 4.5)", () => {
    for (const fondo of [
      "#7C3AED", // violeta oscuro
      "#A78BFA", // violeta claro
      "#F472B6", // rosa
      "#808080", // gris medio
      "#111111",
      "#FFFFFF",
      "#34D399",
    ]) {
      const texto = colorTextoSobre(fondo);
      expect(["#ffffff", "#000000"]).toContain(texto);
      expect(contraste(texto, fondo)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("sobre violeta oscuro usa blanco; sobre violeta claro usa negro", () => {
    expect(colorTextoSobre("#7C3AED")).toBe("#ffffff");
    expect(colorTextoSobre("#A78BFA")).toBe("#000000");
  });

  it("un fondo inválido cae a negro", () => {
    expect(colorTextoSobre("no-es-color")).toBe("#000000");
  });
});

describe("oscurecerHex / aclararHex / colorMarca", () => {
  it("oscurece hacia negro y aclara hacia blanco", () => {
    expect(oscurecerHex("#ffffff", 0.5)).toBe("#808080");
    expect(aclararHex("#000000", 0.5)).toBe("#808080");
    expect(oscurecerHex("#7C3AED", 0)).toBe("#7c3aed");
    expect(aclararHex("#7C3AED", 1)).toBe("#ffffff");
  });

  it("colorMarca usa el config válido o el violeta por defecto", () => {
    expect(colorMarca("#A78BFA")).toBe("#a78bfa");
    expect(colorMarca("")).toBe(COLOR_MARCA_DEFAULT);
    expect(colorMarca(null)).toBe(COLOR_MARCA_DEFAULT);
    expect(colorMarca("rojo")).toBe(COLOR_MARCA_DEFAULT);
  });
});
