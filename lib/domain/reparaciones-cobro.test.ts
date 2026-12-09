// lib/domain/reparaciones-cobro.test.ts
//
// Red de seguridad del saldo de reparaciones: presupuesto − suma de cobros con
// el equipo, regla de entrega con deuda y estado visible de cobro.

import { describe, expect, it } from "vitest";
import {
  calcularSaldoReparacion,
  conceptoReparacion,
  conceptoRevision,
  esEstadoRevision,
  estadoCobroReparacion,
  puedeCobrarRevision,
  puedeEntregarConSaldo,
} from "./reparaciones-cobro";

describe("calcularSaldoReparacion", () => {
  it("sin cobros: el saldo es el presupuesto completo", () => {
    expect(calcularSaldoReparacion({ presupuesto: 47000, cobros: [] })).toEqual(
      { presupuesto: 47000, pagado: 0, saldo: 47000 },
    );
  });

  it("con una seña parcial: pagado y saldo se calculan sobre el presupuesto", () => {
    expect(
      calcularSaldoReparacion({
        presupuesto: 47000,
        cobros: [{ monto: 20000 }],
      }),
    ).toEqual({ presupuesto: 47000, pagado: 20000, saldo: 27000 });
  });

  it("con varios cobros: suma todos los montos del equipo", () => {
    expect(
      calcularSaldoReparacion({
        presupuesto: 47000,
        cobros: [{ monto: 20000 }, { monto: 27000 }],
      }),
    ).toEqual({ presupuesto: 47000, pagado: 47000, saldo: 0 });
  });

  it("un sobrepago no deja saldo negativo", () => {
    const saldo = calcularSaldoReparacion({
      presupuesto: 10000,
      cobros: [{ monto: 12000 }],
    });
    expect(saldo.pagado).toBe(12000);
    expect(saldo.saldo).toBe(0);
  });

  it("presupuesto null o vacío: saldo 0 (no se puede deber lo no presupuestado)", () => {
    expect(
      calcularSaldoReparacion({ presupuesto: null, cobros: [] }).saldo,
    ).toBe(0);
    expect(
      calcularSaldoReparacion({ presupuesto: undefined, cobros: [] }).saldo,
    ).toBe(0);
    expect(calcularSaldoReparacion({ presupuesto: 0, cobros: [] }).saldo).toBe(
      0,
    );
  });
});

describe("puedeEntregarConSaldo", () => {
  it("con saldo 0 se puede entregar sin confirmación", () => {
    expect(puedeEntregarConSaldo(0, false)).toBe(true);
  });

  it("con saldo pendiente exige confirmación explícita", () => {
    expect(puedeEntregarConSaldo(27000, false)).toBe(false);
    expect(puedeEntregarConSaldo(27000, true)).toBe(true);
  });
});

describe("estadoCobroReparacion", () => {
  const saldo = (presupuesto: number, pagado: number) =>
    estadoCobroReparacion({
      presupuesto,
      pagado,
      saldo: Math.max(0, presupuesto - pagado),
    });

  it("sin presupuesto ni cobros es 'sin_presupuesto'", () => {
    expect(saldo(0, 0)).toBe("sin_presupuesto");
  });

  it("con presupuesto y nada cobrado es 'pendiente'", () => {
    expect(saldo(47000, 0)).toBe("pendiente");
  });

  it("con algo cobrado y saldo es 'sena'", () => {
    expect(saldo(47000, 20000)).toBe("sena");
  });

  it("con saldo 0 es 'cobrado'", () => {
    expect(saldo(47000, 47000)).toBe("cobrado");
    expect(saldo(47000, 50000)).toBe("cobrado");
  });
});

describe("conceptoReparacion", () => {
  it("usa el número de orden con el formato pedido", () => {
    expect(conceptoReparacion("0042")).toBe("Reparación N° 0042");
  });
});

describe("revisión (equipo sin presupuesto)", () => {
  it("solo los estados iniciales son estados de revisión", () => {
    for (const estado of ["recibido", "en_diagnostico", "sin_reparacion"]) {
      expect(esEstadoRevision(estado)).toBe(true);
    }
    for (const estado of [
      "en_reparacion",
      "listo_para_retirar",
      "entregado",
      null,
    ]) {
      expect(esEstadoRevision(estado)).toBe(false);
    }
  });

  it("cobra revisión solo sin presupuesto (null o 0) y en estado inicial", () => {
    expect(puedeCobrarRevision(null, "recibido")).toBe(true);
    expect(puedeCobrarRevision(0, "en_diagnostico")).toBe(true);
    expect(puedeCobrarRevision(undefined, "sin_reparacion")).toBe(true);
    // Con presupuesto ya no es revisión (se cobra contra el saldo).
    expect(puedeCobrarRevision(15000, "recibido")).toBe(false);
    // En un estado avanzado tampoco.
    expect(puedeCobrarRevision(null, "en_reparacion")).toBe(false);
  });

  it("la revisión se imputa al equipo y descuenta del presupuesto futuro", () => {
    // Revisión de $8000 cobrada; después se carga un presupuesto de $20000.
    const { pagado, saldo } = calcularSaldoReparacion({
      presupuesto: 20000,
      cobros: [{ monto: 8000 }],
    });
    expect(pagado).toBe(8000);
    expect(saldo).toBe(12000);
  });

  it("el concepto de la revisión referencia el número de orden", () => {
    expect(conceptoRevision("0042")).toBe("Revisión N° 0042");
  });
});
