// lib/domain/config-negocio-reservas.test.ts
//
// Ronda 10: el interruptor "Reservas online" se guarda como booleano JSON real
// (true/false) en `negocios.config`, nunca como texto; `reservas_vistas_hasta`
// solo si es un ISO válido. El merge parcial preserva el resto de la config.

import { describe, expect, it } from "vitest";
import {
  logoUrlSeguro,
  normalizarConfigNegocio,
  normalizarConfigParcial,
} from "./config-negocio";

describe("normalizarConfigParcial — claves de reservas (Ronda 10)", () => {
  it("conserva reservas_online solo si es booleano real", () => {
    expect(normalizarConfigParcial({ reservas_online: true })).toEqual({
      reservas_online: true,
    });
    expect(normalizarConfigParcial({ reservas_online: false })).toEqual({
      reservas_online: false,
    });
    // Texto u otros tipos se descartan (nunca se guarda "true").
    expect(
      normalizarConfigParcial({
        reservas_online: "true" as unknown as boolean,
      }),
    ).toEqual({});
    expect(
      normalizarConfigParcial({
        reservas_online: 1 as unknown as boolean,
      }),
    ).toEqual({});
    expect(normalizarConfigParcial({})).toEqual({});
  });

  it("conserva reservas_vistas_hasta solo si es un ISO válido", () => {
    expect(
      normalizarConfigParcial({
        reservas_vistas_hasta: "2026-12-31T03:05:00.000Z",
      }),
    ).toEqual({ reservas_vistas_hasta: "2026-12-31T03:05:00.000Z" });
    expect(
      normalizarConfigParcial({ reservas_vistas_hasta: "no-es-fecha" }),
    ).toEqual({});
  });

  it("normalizarConfigNegocio solo incluye claves presentes (no afecta getConfigPublica)", () => {
    const sinReservas = normalizarConfigNegocio({ whatsapp: "11 5555-1234" });
    expect(sinReservas).not.toHaveProperty("reservas_online");
    expect(sinReservas).not.toHaveProperty("reservas_vistas_hasta");

    const conReservas = normalizarConfigNegocio({
      reservas_online: true,
      reservas_vistas_hasta: "2026-12-31T03:05:00.000Z",
    });
    expect(conReservas.reservas_online).toBe(true);
    expect(conReservas.reservas_vistas_hasta).toBe("2026-12-31T03:05:00.000Z");
  });
});

describe("logoUrlSeguro (logo público)", () => {
  it("acepta http/https y recorta espacios", () => {
    expect(logoUrlSeguro({ logoUrl: "https://cdn.test/logo.png" })).toBe(
      "https://cdn.test/logo.png",
    );
    expect(logoUrlSeguro({ logoUrl: " http://cdn.test/logo.png " })).toBe(
      "http://cdn.test/logo.png",
    );
  });

  it("descarta vacíos, javascript:, data: y valores no http(s)", () => {
    expect(logoUrlSeguro(null)).toBeNull();
    expect(logoUrlSeguro({})).toBeNull();
    expect(logoUrlSeguro({ logoUrl: "   " })).toBeNull();
    expect(logoUrlSeguro({ logoUrl: "javascript:alert(1)" })).toBeNull();
    expect(logoUrlSeguro({ logoUrl: "data:image/png;base64,xx" })).toBeNull();
    expect(logoUrlSeguro({ logoUrl: "ftp://cdn.test/logo.png" })).toBeNull();
  });
});
