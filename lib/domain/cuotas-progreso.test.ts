// lib/domain/cuotas-progreso.test.ts
//
// Progreso del período de la cuota (barra del portal): días transcurridos vs.
// días del período hasta el vencimiento, con estado al día / cerca / vencida.

import { describe, expect, it } from "vitest";
import { inicioPeriodoCuota, progresoCuota } from "./cuotas";

const HOY = "2026-09-14";

describe("inicioPeriodoCuota / progresoCuota (portal)", () => {
  it("con frecuencia mensual el período arranca un mes antes del vence", () => {
    expect(inicioPeriodoCuota("2026-10-10", "mes", 1)).toBe("2026-09-10");
    expect(inicioPeriodoCuota("2026-03-31", "mes", 1)).toBe("2026-02-28");
    expect(inicioPeriodoCuota("2026-01-15", "semana", 2)).toBe("2026-01-01");
    expect(inicioPeriodoCuota("2027-01-10", "anio", 1)).toBe("2026-01-10");
  });

  it("progreso: al día (faltan más de 7 días)", () => {
    expect(progresoCuota({ vence: "2026-10-10", hoy: "2026-10-01" })).toEqual({
      porcentaje: 70,
      estado: "al_dia",
      diasRestantes: 9,
      diasTranscurridos: 21,
      diasPeriodo: 30,
    });
  });

  it("progreso: cerca de vencer (≤ 7 días)", () => {
    const progreso = progresoCuota({ vence: "2026-10-10", hoy: "2026-10-05" });
    expect(progreso?.estado).toBe("cerca");
    expect(progreso?.diasRestantes).toBe(5);
  });

  it("progreso: vencida (días restantes negativos, barra al 100%)", () => {
    const progreso = progresoCuota({ vence: "2026-10-10", hoy: "2026-10-12" });
    expect(progreso?.estado).toBe("vencida");
    expect(progreso?.diasRestantes).toBe(-2);
    expect(progreso?.porcentaje).toBe(100);
  });

  it("sin vence o vence inválido devuelve null", () => {
    expect(progresoCuota({ vence: null, hoy: HOY })).toBeNull();
    expect(progresoCuota({ vence: "no-es-fecha", hoy: HOY })).toBeNull();
  });
});
