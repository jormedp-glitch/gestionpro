// lib/domain/seguimiento.test.ts
//
// Reglas del seguimiento público (Ronda 3b): frase por estado, 5 pasos con
// fechas del historial y mensajes humanos sin notas internas.

import { describe, expect, it } from "vitest";
import {
  eventosHistorialSeguimiento,
  fraseEstadoSeguimiento,
  mensajeHistorialSeguimiento,
  pasosSeguimiento,
} from "./seguimiento";

const SIN_DATOS = { saldo: 0, fechaEntrega: null };

describe("fraseEstadoSeguimiento", () => {
  it.each([
    ["recibido", "Recibimos tu equipo"],
    ["en_diagnostico", "Estamos viendo qué le pasa"],
    ["presupuesto_enviado", "Tenemos tu presupuesto"],
    ["en_reparacion", "en reparación"],
    ["sin_reparacion", "No pudimos repararlo"],
  ])("%s tiene una frase simple", (estado, fragmento) => {
    expect(fraseEstadoSeguimiento(estado, SIN_DATOS)).toContain(fragmento);
  });

  it("listo incluye el saldo a pagar", () => {
    const frase = fraseEstadoSeguimiento("listo_para_retirar", {
      saldo: 27000,
      fechaEntrega: null,
    });
    expect(frase).toContain("listo");
    expect(frase).toContain("$27.000");
  });

  it("entregado incluye la fecha si existe", () => {
    expect(
      fraseEstadoSeguimiento("entregado", {
        saldo: 0,
        fechaEntrega: "2026-09-25T12:00:00Z",
      }),
    ).toContain("Entregado el 25/09/2026");
    expect(fraseEstadoSeguimiento("entregado", SIN_DATOS)).not.toContain(
      "Entregado el",
    );
  });

  it("un estado desconocido devuelve string vacío", () => {
    expect(fraseEstadoSeguimiento("raro", SIN_DATOS)).toBe("");
  });
});

describe("pasosSeguimiento", () => {
  const HISTORIAL = [
    { estado_nuevo: "recibido", fecha: "2026-09-01T10:00:00Z" },
    { estado_nuevo: "en_diagnostico", fecha: "2026-09-02T10:00:00Z" },
    { estado_nuevo: "en_reparacion", fecha: "2026-09-04T10:00:00Z" },
    { estado_nuevo: "listo_para_retirar", fecha: "2026-09-06T10:00:00Z" },
  ];

  it("marca los pasos cumplidos, el actual y las fechas del historial", () => {
    const pasos = pasosSeguimiento(HISTORIAL, "listo_para_retirar");
    expect(pasos.map((p) => p.key)).toEqual([
      "recibido",
      "diagnostico",
      "reparacion",
      "listo",
      "entregado",
    ]);
    expect(pasos.map((p) => p.cumplido)).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(pasos[3].actual).toBe(true);
    expect(pasos[0].fecha).toBe("01/09/2026");
    expect(pasos[2].fecha).toBe("04/09/2026");
    // El paso futuro no tiene fecha.
    expect(pasos[4].fecha).toBeNull();
  });

  it("en presupuesto_enviado el paso actual es Reparación (sin fecha de en_reparacion)", () => {
    const pasos = pasosSeguimiento(
      [
        { estado_nuevo: "recibido", fecha: "2026-09-01T10:00:00Z" },
        { estado_nuevo: "en_diagnostico", fecha: "2026-09-02T10:00:00Z" },
        { estado_nuevo: "presupuesto_enviado", fecha: "2026-09-03T10:00:00Z" },
      ],
      "presupuesto_enviado",
    );
    expect(pasos[2].actual).toBe(true);
    expect(pasos[2].fecha).toBeNull();
  });
});

describe("historial público", () => {
  it("mensajeHistorialSeguimiento ignora estados desconocidos", () => {
    expect(mensajeHistorialSeguimiento("recibido")).toContain("Recibimos");
    expect(mensajeHistorialSeguimiento("nota_interna")).toBeNull();
  });

  it("eventosHistorialSeguimiento excluye desconocidos y ordena nuevo→viejo", () => {
    const eventos = eventosHistorialSeguimiento([
      { estado_nuevo: "recibido", fecha: "2026-09-01T10:00:00Z" },
      {
        estado_nuevo: "nota_interna",
        fecha: "2026-09-02T10:00:00Z",
        comentario: "dato privado del taller",
      },
      { estado_nuevo: "en_reparacion", fecha: "2026-09-03T10:00:00Z" },
    ]);
    expect(eventos.map((e) => e.estado_nuevo)).toEqual([
      "en_reparacion",
      "recibido",
    ]);
    expect(eventos.map((e) => e.mensaje)).not.toContain("dato privado");
  });
});
