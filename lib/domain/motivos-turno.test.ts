// lib/domain/motivos-turno.test.ts
//
// Motivos cortos de la agenda del dueño: "No hay lavatorio libre",
// "No hay silla libre", "Juan está ocupado" y "Fuera de horario". La lógica de
// disponibilidad se reutiliza de puestos.ts/turnos.ts (no se duplica).

import { describe, expect, it } from "vitest";
import type { Horarios } from "./horarios";
import {
  MENSAJE_FUERA_DE_HORARIO,
  mensajePuestoNoLibre,
  mensajeProfesionalOcupado,
  motivoTurnoNoCargable,
  motivoTurnoNoDisponible,
  type ContextoMotivoTurno,
} from "./motivos-turno";
import type { TipoPuesto, TurnoConPuesto } from "./puestos";

const CANDIDATO = { fecha: "2026-09-28", hora: "10:00", duracion: 60 };

const JUAN = { id: "p1", nombre: "Juan" };
const ANA = { id: "p2", nombre: "Ana" };

const SILLA = { id: "silla-1", tipo: "silla" as TipoPuesto, activo: true };
const LAVATORIO = {
  id: "lav-1",
  tipo: "lavatorio" as TipoPuesto,
  activo: true,
};

function turno(over: Partial<TurnoConPuesto> = {}): TurnoConPuesto {
  return {
    id: "t1",
    fecha: CANDIDATO.fecha,
    hora: CANDIDATO.hora,
    duracion: 60,
    estado: "confirmado",
    profesional_id: ANA.id,
    puesto_id: null,
    ...over,
  };
}

type ContextoPrueba = ContextoMotivoTurno & {
  horarios?: Horarios | null;
  conservaHorarioPropio?: boolean;
};

function ctx(over: Partial<ContextoPrueba> = {}): ContextoPrueba {
  return {
    candidato: CANDIDATO,
    existentes: [],
    profesionales: [JUAN, ANA],
    seleccionado: JUAN.id,
    puestos: [],
    tipoRequerido: null,
    ...over,
  };
}

const HORARIOS: Horarios = {
  dias: {
    "0": { abierto: false },
    "1": { abierto: true, desde: "09:00", hasta: "13:00" },
    "2": { abierto: false },
    "3": { abierto: false },
    "4": { abierto: false },
    "5": { abierto: false },
    "6": { abierto: false },
  },
};

describe("motivoTurnoNoDisponible (persona y puesto)", () => {
  it("horario libre → null", () => {
    expect(motivoTurnoNoDisponible(ctx())).toBeNull();
  });

  it("No hay silla libre (persona libre, silla ocupada por otro turno)", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        profesionales: [JUAN, ANA],
        seleccionado: JUAN.id,
        puestos: [SILLA],
        tipoRequerido: "silla",
        existentes: [turno({ profesional_id: ANA.id, puesto_id: "silla-1" })],
      }),
    );
    expect(motivo).toBe("No hay silla libre");
  });

  it("No hay lavatorio libre", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        profesionales: [JUAN, ANA],
        seleccionado: JUAN.id,
        puestos: [LAVATORIO],
        tipoRequerido: "lavatorio",
        existentes: [turno({ profesional_id: ANA.id, puesto_id: "lav-1" })],
      }),
    );
    expect(motivo).toBe("No hay lavatorio libre");
  });

  it("Juan está ocupado cuando el profesional elegido tiene un turno", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        seleccionado: JUAN.id,
        existentes: [turno({ profesional_id: JUAN.id })],
      }),
    );
    expect(motivo).toBe("Juan está ocupado");
  });

  it("un solo profesional ocupado con 'Cualquiera' también dice su nombre", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        profesionales: [JUAN],
        seleccionado: null,
        existentes: [turno({ profesional_id: JUAN.id })],
      }),
    );
    expect(motivo).toBe("Juan está ocupado");
  });

  it("varios profesionales ocupados con 'Cualquiera' → sin profesionales libres", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        seleccionado: null,
        existentes: [
          turno({ id: "a", profesional_id: JUAN.id }),
          turno({ id: "b", profesional_id: ANA.id }),
        ],
      }),
    );
    expect(motivo).toBe("No hay profesionales libres");
  });

  it("sin profesionales configurados y choque legacy → horario ocupado", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        profesionales: [],
        seleccionado: null,
        existentes: [turno({ profesional_id: null })],
      }),
    );
    expect(motivo).toBe("Ese horario está ocupado");
  });

  it("un turno cancelado o el propio (excluirId) no bloquean", () => {
    expect(
      motivoTurnoNoDisponible(
        ctx({ existentes: [turno({ estado: "cancelado" })] }),
      ),
    ).toBeNull();
    expect(
      motivoTurnoNoDisponible(
        ctx({
          existentes: [turno({ id: "propio", profesional_id: JUAN.id })],
          excluirId: "propio",
        }),
      ),
    ).toBeNull();
  });

  it("ignora puestos inactivos y respeta el tipo requerido", () => {
    const motivo = motivoTurnoNoDisponible(
      ctx({
        puestos: [{ ...SILLA, activo: false }],
        tipoRequerido: "silla",
      }),
    );
    expect(motivo).toBeNull();
  });

  it("helpers de texto: etiquetas cortas", () => {
    expect(mensajeProfesionalOcupado("Juan")).toBe("Juan está ocupado");
    expect(mensajeProfesionalOcupado(null)).toBe(
      "Ese profesional está ocupado",
    );
    expect(mensajePuestoNoLibre("silla")).toBe("No hay silla libre");
    expect(mensajePuestoNoLibre("lavatorio")).toBe("No hay lavatorio libre");
    expect(mensajePuestoNoLibre("otro")).toBe("No hay puesto libre");
  });
});

describe("motivoTurnoNoCargable (incluye horario de atención)", () => {
  it("fuera de la franja → 'Fuera de horario'", () => {
    expect(
      motivoTurnoNoCargable(
        ctx({
          candidato: { fecha: "2026-09-28", hora: "08:00", duracion: 60 },
          horarios: HORARIOS,
        }),
      ),
    ).toBe(MENSAJE_FUERA_DE_HORARIO);
    expect(MENSAJE_FUERA_DE_HORARIO).toBe("Fuera de horario");
  });

  it("día cerrado → 'Fuera de horario'", () => {
    expect(
      motivoTurnoNoCargable(
        ctx({
          candidato: { fecha: "2026-09-29", hora: "10:00", duracion: 60 },
          horarios: HORARIOS,
        }),
      ),
    ).toBe("Fuera de horario");
  });

  it("en horario y con lugar → null", () => {
    expect(motivoTurnoNoCargable(ctx({ horarios: HORARIOS }))).toBeNull();
  });

  it("conservar el horario propio de una edición no marca fuera de horario", () => {
    expect(
      motivoTurnoNoCargable(
        ctx({
          candidato: { fecha: "2026-09-28", hora: "08:00", duracion: 60 },
          horarios: HORARIOS,
          conservaHorarioPropio: true,
        }),
      ),
    ).toBeNull();
  });

  it("en horario pero con silla ocupada → motivo de puesto", () => {
    expect(
      motivoTurnoNoCargable(
        ctx({
          horarios: HORARIOS,
          puestos: [SILLA],
          tipoRequerido: "silla",
          existentes: [turno({ profesional_id: ANA.id, puesto_id: "silla-1" })],
        }),
      ),
    ).toBe("No hay silla libre");
  });
});
