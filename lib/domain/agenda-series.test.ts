// lib/domain/agenda-series.test.ts
//
// Tests de la serie semanal por días (Paso B): generación de fechas,
// arranque a mitad de semana y "hasta fin de mes".

import { describe, expect, it } from "vitest";
import {
  diaDeSemana,
  fechasHastaPorDias,
  fechasSemanalesPorDias,
} from "./agenda";

describe("fechasSemanalesPorDias", () => {
  it("genera L/X/V durante 2 semanas", () => {
    expect(fechasSemanalesPorDias("2026-09-28", [1, 3, 5], 2)).toEqual([
      "2026-09-28",
      "2026-09-30",
      "2026-10-02",
      "2026-10-05",
      "2026-10-07",
      "2026-10-09",
    ]);
  });

  it("no genera días anteriores al inicio de la serie", () => {
    expect(fechasSemanalesPorDias("2026-09-30", [1, 3], 1)).toEqual([
      "2026-09-30",
    ]);
  });

  it("sin días válidos devuelve []", () => {
    expect(fechasSemanalesPorDias("2026-09-28", [], 4)).toEqual([]);
    expect(fechasSemanalesPorDias("2026-09-28", [0, 7], 4)).toEqual([]);
  });
});

describe("fechasHastaPorDias", () => {
  it("genera solo las fechas dentro del mes", () => {
    expect(fechasHastaPorDias("2026-09-01", [1], "2026-09-30")).toEqual([
      "2026-09-07",
      "2026-09-14",
      "2026-09-21",
      "2026-09-28",
    ]);
  });

  it("con fin anterior al inicio devuelve []", () => {
    expect(fechasHastaPorDias("2026-09-10", [1], "2026-09-01")).toEqual([]);
  });
});

describe("diaDeSemana", () => {
  it("lunes = 1 y domingo = 0", () => {
    expect(diaDeSemana("2026-09-28")).toBe(1);
    expect(diaDeSemana("2026-10-04")).toBe(0);
  });
});
