// lib/domain/congelamiento.test.ts
//
// Reglas del congelamiento: precedencia sobre el vencimiento, días congelados
// (mismo día, positivos y clamp negativo) y nuevo vencimiento al descongelar.

import { describe, expect, it } from "vitest";
import {
  diasCongelados,
  estadoAlumno,
  nuevoVencimientoCongelado,
  type EstadoAlumno,
} from "./congelamiento";

const HOY = "2026-09-25";

describe("estadoAlumno", () => {
  it("congelada tiene precedencia aunque esté vencida", () => {
    expect(
      estadoAlumno({ vence: "2026-01-01", congelado_desde: "2026-09-01" }, HOY),
    ).toBe("congelada");
    expect(
      estadoAlumno({ vence: "2026-12-31", congelado_desde: "2026-09-01" }, HOY),
    ).toBe("congelada");
  });

  it("sin vence (y sin congelar) → sin_vencimiento", () => {
    expect(estadoAlumno({ vence: null, congelado_desde: null }, HOY)).toBe(
      "sin_vencimiento",
    );
    expect(estadoAlumno({ vence: "", congelado_desde: null }, HOY)).toBe(
      "sin_vencimiento",
    );
  });

  it("sin congelar delega en estadoPorVencimiento", () => {
    const casos: Array<[string, EstadoAlumno]> = [
      ["2026-09-01", "vencido"],
      ["2026-09-25", "vence_pronto"],
      ["2026-12-31", "activo"],
    ];
    for (const [vence, esperado] of casos) {
      expect(estadoAlumno({ vence, congelado_desde: null }, HOY)).toBe(
        esperado,
      );
    }
  });
});

describe("diasCongelados", () => {
  it("mismo día → 0", () => {
    expect(diasCongelados("2026-09-25", "2026-09-25")).toBe(0);
  });

  it("cuenta los días entre desde y hasta", () => {
    expect(diasCongelados("2026-09-01", "2026-09-25")).toBe(24);
    expect(diasCongelados("2026-12-30", "2027-01-02")).toBe(3);
  });

  it("nunca devuelve negativo", () => {
    expect(diasCongelados("2026-09-25", "2026-09-01")).toBe(0);
  });

  it("fechas inválidas → 0", () => {
    expect(diasCongelados("no-es-fecha", "2026-09-25")).toBe(0);
  });
});

describe("nuevoVencimientoCongelado", () => {
  it("suma los días al vencimiento", () => {
    expect(nuevoVencimientoCongelado("2026-10-01", 24)).toBe("2026-10-25");
    expect(nuevoVencimientoCongelado("2026-12-30", 3)).toBe("2027-01-02");
  });

  it("sin vencimiento devuelve null", () => {
    expect(nuevoVencimientoCongelado(null, 30)).toBeNull();
  });
});
