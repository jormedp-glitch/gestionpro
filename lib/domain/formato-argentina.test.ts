// lib/domain/formato-argentina.test.ts
//
// formatFechaHoraArgentina: fecha y hora de un timestamp en el huso de
// Argentina, sin depender del huso del navegador ni del server.

import { describe, expect, it } from "vitest";
import { formatFechaHoraArgentina } from "./formato";

describe("formatFechaHoraArgentina", () => {
  it("formatea un timestamp en hora de Argentina (UTC-3)", () => {
    expect(formatFechaHoraArgentina("2026-09-25T12:34:00Z")).toBe(
      "25/09/2026 09:34",
    );
  });

  it("un timestamp inválido o vacío devuelve string vacío", () => {
    expect(formatFechaHoraArgentina("")).toBe("");
    expect(formatFechaHoraArgentina("no-es-fecha")).toBe("");
  });
});
