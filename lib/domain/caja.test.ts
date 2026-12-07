// lib/domain/caja.test.ts
//
// Tests del dominio de Caja: rangos Hoy/Semana/Mes, navegación de meses con
// clamp de fin de mes y filtros inclusivos por fecha.

import { describe, expect, it } from "vitest";
import { desplazarAncla, enRango, rangoPeriodo, totalEnRango } from "./caja";

describe("rangoPeriodo", () => {
  it("mes: primer y último día del mes con etiqueta en español", () => {
    expect(rangoPeriodo("mes", "2026-12-07")).toEqual({
      desde: "2026-12-01",
      hasta: "2026-12-31",
      etiqueta: "Diciembre 2026",
    });
  });

  it("semana: lunes a domingo de la semana del ancla", () => {
    expect(rangoPeriodo("semana", "2026-12-07")).toEqual({
      desde: "2026-12-07",
      hasta: "2026-12-13",
      etiqueta: "Semana del 07/12 al 13/12/2026",
    });
  });

  it("hoy: un solo día", () => {
    expect(rangoPeriodo("hoy", "2026-12-07")).toEqual({
      desde: "2026-12-07",
      hasta: "2026-12-07",
      etiqueta: "Hoy · 07/12/2026",
    });
  });
});

describe("desplazarAncla", () => {
  it("mes anterior/siguiente", () => {
    expect(desplazarAncla("mes", "2026-12-07", -1)).toBe("2026-11-07");
    expect(desplazarAncla("mes", "2026-12-07", 1)).toBe("2027-01-07");
  });

  it("clamp de fin de mes (31/01 + 1 → 28/02)", () => {
    expect(desplazarAncla("mes", "2026-01-31", 1)).toBe("2026-02-28");
    expect(rangoPeriodo("mes", "2026-02-28")).toEqual({
      desde: "2026-02-01",
      hasta: "2026-02-28",
      etiqueta: "Febrero 2026",
    });
  });

  it("semana y día", () => {
    expect(desplazarAncla("semana", "2026-12-07", -1)).toBe("2026-11-30");
    expect(desplazarAncla("hoy", "2026-12-31", 1)).toBe("2027-01-01");
  });
});

describe("enRango / totalEnRango", () => {
  it("incluye los bordes del rango", () => {
    expect(enRango("2026-12-01", "2026-12-01", "2026-12-31")).toBe(true);
    expect(enRango("2026-12-31", "2026-12-01", "2026-12-31")).toBe(true);
    expect(enRango("2026-11-30", "2026-12-01", "2026-12-31")).toBe(false);
    expect(enRango("2027-01-01", "2026-12-01", "2026-12-31")).toBe(false);
  });

  it("suma montos numéricos, strings y nulos dentro del rango", () => {
    const movimientos = [
      { fecha: "2026-12-01", monto: 1000 },
      { fecha: "2026-12-15", monto: "2000" },
      { fecha: "2026-12-31", monto: null },
      { fecha: "2026-11-30", monto: 5000 },
    ];
    expect(totalEnRango(movimientos, "2026-12-01", "2026-12-31")).toBe(3000);
  });
});
