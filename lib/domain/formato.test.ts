// lib/domain/formato.test.ts
//
// Red de seguridad aditiva sobre formatos ARS y fechas (REQ-DT-9).
// Assert regex donde el formato ICU varía por entorno (sin dependencia TZ).

import { describe, it, expect } from "vitest";
import {
  formatARS,
  formatFecha,
  formatFechaHora,
  formatHora,
  horaArgentina,
} from "./formato";

describe("formatARS", () => {
  it("formatea montos positivos con separador de miles", () => {
    expect(formatARS(1234)).toBe("$1.234");
  });

  it("formatea cero sin separadores", () => {
    expect(formatARS(0)).toBe("$0");
  });

  it("conserva el signo negativo anteponiendo $ (regex, no string exacto)", () => {
    expect(formatARS(-500)).toMatch(/^\$-?\d/);
    expect(formatARS(-500)).toContain("-");
  });
});

describe("formatFecha", () => {
  it.each([
    ["2026-09-03", "03/09/2026"], // fecha ISO
    ["2026-09-03T10:30:00", "03/09/2026"], // datetime ISO (descarta hora)
  ])("formatFecha(%j) → %s", (entrada, esperado) => {
    expect(formatFecha(entrada)).toBe(esperado);
  });

  it("devuelve vacío cuando no hay fecha", () => {
    expect(formatFecha("")).toBe("");
  });
});

describe("formatFechaHora", () => {
  it("devuelve dd/mm/aaaa hh:mm es-AR (regex, sin dependencia TZ)", () => {
    const salida = formatFechaHora("2026-09-03T10:30:00");
    expect(salida).toMatch(/^\d{2}\/\d{2}\/\d{4}.*\d{2}:\d{2}/);
    expect(salida).toContain("03/09/2026");
    expect(salida).toContain("10:30");
  });
});

describe("formatHora", () => {
  it.each([
    ["14:00:00", "14:00"], // `turnos.hora` (time) llega con segundos
    ["14:00", "14:00"], // ya normalizada
    ["09:05:30", "09:05"],
    ["9:05", "09:05"],
  ])("formatHora(%j) → %s", (entrada, esperado) => {
    expect(formatHora(entrada)).toBe(esperado);
  });

  it("devuelve vacío cuando no hay hora", () => {
    expect(formatHora("")).toBe("");
  });

  it("devuelve el valor original si no tiene forma de hora", () => {
    expect(formatHora("sin hora")).toBe("sin hora");
  });
});

describe("horaArgentina", () => {
  it("devuelve la hora local argentina (UTC-3) como HH:MM", () => {
    expect(horaArgentina(new Date("2026-12-08T17:30:00Z"))).toBe("14:30");
  });

  it("a medianoche usa 00:xx (no 24:xx)", () => {
    expect(horaArgentina(new Date("2026-12-08T03:05:00Z"))).toBe("00:05");
  });
});
