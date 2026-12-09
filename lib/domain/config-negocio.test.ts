// lib/domain/config-negocio.test.ts
//
// Reglas de la configuración pública del negocio: validación zod (WhatsApp,
// alias, color, logo) y recorte de datos seguros para las páginas públicas.

import { describe, expect, it } from "vitest";
import {
  colorSeguro,
  configNegocioSchema,
  esColorHex,
  esUrlHttp,
  getConfigPublica,
  normalizarConfigNegocio,
} from "./config-negocio";

const VACIA = {
  whatsapp: "",
  alias: "",
  titular: "",
  logoUrl: "",
  color: "",
  direccion: "",
  portadaUrl: "",
};

const VALIDA = {
  whatsapp: "11 5555-1234",
  alias: "gestionpro.mp",
  titular: "Ana Pérez",
  logoUrl: "https://cdn.example.com/logo.png",
  color: "#A78BFA",
  direccion: "San Martín 123",
  portadaUrl: "https://cdn.example.com/portada.jpg",
};

describe("configNegocioSchema", () => {
  it("acepta una configuración completa y válida", () => {
    expect(configNegocioSchema.safeParse(VALIDA).success).toBe(true);
  });

  it("acepta campos vacíos (el negocio puede no cargar nada)", () => {
    expect(configNegocioSchema.safeParse(VACIA).success).toBe(true);
  });

  it("rechaza un WhatsApp con valor pero incompleto", () => {
    const parsed = configNegocioSchema.safeParse({
      ...VALIDA,
      whatsapp: "11 55",
    });
    expect(parsed.success).toBe(false);
  });

  it("rechaza alias con espacios", () => {
    const parsed = configNegocioSchema.safeParse({
      ...VALIDA,
      alias: "mi alias",
    });
    expect(parsed.success).toBe(false);
  });

  it("rechaza un color que no es hex", () => {
    expect(
      configNegocioSchema.safeParse({ ...VALIDA, color: "violeta" }).success,
    ).toBe(false);
    expect(
      configNegocioSchema.safeParse({ ...VALIDA, color: "#12345" }).success,
    ).toBe(false);
  });

  it("rechaza un logo que no es http(s)", () => {
    expect(
      configNegocioSchema.safeParse({
        ...VALIDA,
        logoUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
  });

  it("rechaza una portada que no es https", () => {
    expect(
      configNegocioSchema.safeParse({
        ...VALIDA,
        portadaUrl: "http://example.com/x.jpg",
      }).success,
    ).toBe(false);
    expect(
      configNegocioSchema.safeParse({
        ...VALIDA,
        portadaUrl: "javascript:alert(1)",
      }).success,
    ).toBe(false);
    expect(
      configNegocioSchema.safeParse({
        ...VALIDA,
        portadaUrl: "https://example.com/x.jpg",
      }).success,
    ).toBe(true);
  });
});

describe("validadores sueltos", () => {
  it("esColorHex acepta #RGB y #RRGGBB", () => {
    expect(esColorHex("#abc")).toBe(true);
    expect(esColorHex("#A78BFA")).toBe(true);
    expect(esColorHex("A78BFA")).toBe(false);
    expect(esColorHex("#12345")).toBe(false);
  });

  it("esUrlHttp solo acepta http(s)", () => {
    expect(esUrlHttp("https://x.com/a.png")).toBe(true);
    expect(esUrlHttp("http://x.com")).toBe(true);
    expect(esUrlHttp("ftp://x.com")).toBe(false);
    expect(esUrlHttp("data:image/png;base64,xx")).toBe(false);
  });
});

describe("getConfigPublica / normalizarConfigNegocio", () => {
  it("devuelve null si no hay nada cargado", () => {
    expect(getConfigPublica(null)).toBeNull();
    expect(getConfigPublica({})).toBeNull();
    expect(
      getConfigPublica({
        whatsapp: "  ",
        alias: "",
        titular: "",
        logoUrl: "",
        color: "",
      }),
    ).toBeNull();
  });

  it("normaliza espacios y color a minúsculas", () => {
    expect(
      normalizarConfigNegocio({ whatsapp: " 11 5555-1234 ", color: "#A78BFA" }),
    ).toMatchObject({ whatsapp: "11 5555-1234", color: "#a78bfa" });
  });

  it("devuelve solo los campos públicos cuando hay datos", () => {
    expect(getConfigPublica({ ...VALIDA, color: "#A78BFA" })).toEqual({
      whatsapp: "11 5555-1234",
      alias: "gestionpro.mp",
      titular: "Ana Pérez",
      logoUrl: "https://cdn.example.com/logo.png",
      color: "#a78bfa",
      direccion: "San Martín 123",
      portadaUrl: "https://cdn.example.com/portada.jpg",
    });
  });

  it("colorSeguro ignora valores no-hex", () => {
    expect(colorSeguro({ color: "#abc" })).toBe("#abc");
    expect(colorSeguro({ color: "red" })).toBeNull();
    expect(colorSeguro(null)).toBeNull();
  });
});
