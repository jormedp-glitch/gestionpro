// lib/domain/puestos.test.ts
//
// Reglas de ocupación de puestos (sillas / lavatorios): un turno reserva un
// puesto concreto, los cancelados no bloquean y los turnos legacy sin puesto
// no bloquean un recurso específico. También cubre tipos y etiquetas.

import { describe, expect, it } from "vitest";
import {
  esTipoPuesto,
  etiquetaTipoPuesto,
  hayPuestoDisponible,
  hayTurnoDisponible,
  primerPuestoLibreDeTipo,
  puestoLibre,
  type TurnoConPuesto,
} from "./puestos";

const CANDIDATO = { fecha: "2026-05-10", hora: "10:00", duracion: 30 };

const SILLA = { id: "silla-1", tipo: "silla" as const, activo: true };
const SILLA_2 = { id: "silla-2", tipo: "silla" as const, activo: true };
const LAVATORIO = { id: "lav-1", tipo: "lavatorio" as const, activo: true };

function turno(overrides: Partial<TurnoConPuesto>): TurnoConPuesto {
  return {
    id: "t1",
    fecha: CANDIDATO.fecha,
    hora: "10:00",
    duracion: 30,
    estado: "confirmado",
    puesto_id: "silla-1",
    ...overrides,
  };
}

describe("esTipoPuesto / etiquetaTipoPuesto", () => {
  it("reconoce solo los tipos válidos", () => {
    expect(esTipoPuesto("silla")).toBe(true);
    expect(esTipoPuesto("lavatorio")).toBe(true);
    expect(esTipoPuesto("otro")).toBe(true);
    expect(esTipoPuesto("camilla")).toBe(false);
    expect(esTipoPuesto("")).toBe(false);
  });

  it("devuelve la etiqueta legible", () => {
    expect(etiquetaTipoPuesto("silla")).toBe("Silla");
    expect(etiquetaTipoPuesto("lavatorio")).toBe("Lavatorio");
    expect(etiquetaTipoPuesto("otro")).toBe("Otro");
  });
});

describe("puestoLibre", () => {
  it("un puesto libre cuando no hay turnos", () => {
    expect(puestoLibre(CANDIDATO, [], "silla-1")).toBe(true);
  });

  it("se bloquea si un turno del mismo puesto se solapa parcialmente", () => {
    const existentes = [turno({ hora: "10:15", duracion: 30 })];
    expect(puestoLibre(CANDIDATO, existentes, "silla-1")).toBe(false);
  });

  it("ignora los turnos cancelados", () => {
    const existentes = [turno({ estado: "cancelado" })];
    expect(puestoLibre(CANDIDATO, existentes, "silla-1")).toBe(true);
  });

  it("un turno legacy sin puesto no bloquea un puesto específico", () => {
    const existentes = [turno({ puesto_id: null })];
    expect(puestoLibre(CANDIDATO, existentes, "silla-1")).toBe(true);
  });

  it("solo bloquea el puesto reservado, no los demás", () => {
    const existentes = [turno({ puesto_id: "silla-1" })];
    expect(puestoLibre(CANDIDATO, existentes, "silla-2")).toBe(true);
  });

  it("puede excluir el turno que se está editando", () => {
    const existentes = [turno({ id: "t-edit" })];
    expect(puestoLibre(CANDIDATO, existentes, "silla-1")).toBe(false);
    expect(puestoLibre(CANDIDATO, existentes, "silla-1", "t-edit")).toBe(true);
    expect(puestoLibre(CANDIDATO, existentes, "silla-1", "otro")).toBe(false);
  });
});

describe("primerPuestoLibreDeTipo / hayPuestoDisponible", () => {
  it("sin puestos devuelve null / false", () => {
    expect(primerPuestoLibreDeTipo([], "silla", CANDIDATO, [])).toBeNull();
    expect(hayPuestoDisponible([], "silla", CANDIDATO, [])).toBe(false);
  });

  it("devuelve la primera silla libre", () => {
    expect(primerPuestoLibreDeTipo([SILLA], "silla", CANDIDATO, [])).toBe(
      "silla-1",
    );
    expect(hayPuestoDisponible([SILLA], "silla", CANDIDATO, [])).toBe(true);
  });

  it("sin sillas libres (todas ocupadas) devuelve null", () => {
    const existentes = [
      turno({ id: "t1", puesto_id: "silla-1" }),
      turno({ id: "t2", puesto_id: "silla-2" }),
    ];
    expect(
      primerPuestoLibreDeTipo([SILLA, SILLA_2], "silla", CANDIDATO, existentes),
    ).toBeNull();
    expect(
      hayPuestoDisponible([SILLA, SILLA_2], "silla", CANDIDATO, existentes),
    ).toBe(false);
  });

  it("un lavatorio libre no sirve si se requiere silla", () => {
    expect(
      primerPuestoLibreDeTipo([LAVATORIO], "silla", CANDIDATO, []),
    ).toBeNull();
    expect(hayPuestoDisponible([LAVATORIO], "silla", CANDIDATO, [])).toBe(
      false,
    );
  });

  it("ignora los puestos inactivos", () => {
    const inactiva = { ...SILLA, activo: false };
    expect(
      primerPuestoLibreDeTipo([inactiva], "silla", CANDIDATO, []),
    ).toBeNull();
  });
});

describe("hayTurnoDisponible (persona + puesto)", () => {
  const PROFESIONALES = [{ id: "p1" }, { id: "p2" }];

  it("con persona y puesto libres → true", () => {
    expect(
      hayTurnoDisponible(CANDIDATO, [], PROFESIONALES, null, [SILLA], "silla"),
    ).toBe(true);
  });

  it("persona libre pero todos los puestos del tipo ocupados → false", () => {
    const existentes = [turno({ profesional_id: "p1", puesto_id: "silla-1" })];
    expect(
      hayTurnoDisponible(
        CANDIDATO,
        existentes,
        PROFESIONALES,
        "p2",
        [SILLA],
        "silla",
      ),
    ).toBe(false);
  });

  it("puesto libre pero persona ocupada → false", () => {
    const existentes = [turno({ profesional_id: "p1", puesto_id: null })];
    expect(
      hayTurnoDisponible(
        CANDIDATO,
        existentes,
        PROFESIONALES,
        "p1",
        [SILLA],
        "silla",
      ),
    ).toBe(false);
  });

  it("sin puestos cae al comportamiento de persona", () => {
    expect(
      hayTurnoDisponible(CANDIDATO, [], PROFESIONALES, null, [], "silla"),
    ).toBe(true);
    const ocupada = [turno({ profesional_id: "p1", puesto_id: null })];
    expect(
      hayTurnoDisponible(CANDIDATO, ocupada, PROFESIONALES, "p1", [], "silla"),
    ).toBe(false);
  });

  it("sin tipo requerido cae al comportamiento de persona", () => {
    const existentes = [turno({ profesional_id: "p1", puesto_id: "silla-1" })];
    expect(
      hayTurnoDisponible(
        CANDIDATO,
        existentes,
        PROFESIONALES,
        "p2",
        [SILLA],
        null,
      ),
    ).toBe(true);
  });
});
