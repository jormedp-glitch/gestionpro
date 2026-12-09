// lib/domain/estados-reparacion-aprobacion.test.ts
//
// Decisión de la aprobación web del presupuesto: solo se aprueba desde
// presupuesto_enviado; un estado ya aprobado o posterior es idempotente.

import { describe, expect, it } from "vitest";
import { decisionAprobacionCliente } from "./estados-reparacion";

describe("decisionAprobacionCliente (aprobación web idempotente)", () => {
  it("solo permite aprobar desde presupuesto_enviado", () => {
    expect(decisionAprobacionCliente("presupuesto_enviado")).toBe("aprobar");
  });

  it("un estado ya aprobado o posterior es idempotente (no duplica)", () => {
    for (const estado of [
      "aprobado",
      "en_reparacion",
      "listo_para_retirar",
      "entregado",
    ]) {
      expect(decisionAprobacionCliente(estado)).toBe("ya_aprobado");
    }
  });

  it("otros estados no permiten aprobar desde la web", () => {
    for (const estado of [
      "recibido",
      "en_diagnostico",
      "esperando_aprobacion",
      "sin_reparacion",
      null,
      "raro",
    ]) {
      expect(decisionAprobacionCliente(estado)).toBe("no_disponible");
    }
  });
});
