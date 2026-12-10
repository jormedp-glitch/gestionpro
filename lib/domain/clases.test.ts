// lib/domain/clases.test.ts
//
// Reglas de las clases grupales: etiquetas y validación de día de la semana,
// cupo disponible / clase llena, orden semanal y clases del día de hoy.

import { describe, expect, it } from "vitest";
import {
  DIAS_SEMANA,
  claseLlena,
  clasesDeHoy,
  clasesOrdenadas,
  cupoDisponible,
  esDiaSemana,
  etiquetaDiaSemana,
} from "./clases";

describe("DIAS_SEMANA / esDiaSemana / etiquetaDiaSemana", () => {
  it("lista los días de domingo a sábado", () => {
    expect(DIAS_SEMANA).toHaveLength(7);
    expect(DIAS_SEMANA[0]).toBe("Domingo");
    expect(DIAS_SEMANA[1]).toBe("Lunes");
    expect(DIAS_SEMANA[6]).toBe("Sábado");
  });

  it("acepta solo enteros 0..6", () => {
    for (let dia = 0; dia <= 6; dia += 1) {
      expect(esDiaSemana(dia)).toBe(true);
    }
    expect(esDiaSemana(-1)).toBe(false);
    expect(esDiaSemana(7)).toBe(false);
    expect(esDiaSemana(1.5)).toBe(false);
  });

  it("devuelve la etiqueta o vacío si el día es inválido", () => {
    expect(etiquetaDiaSemana(0)).toBe("Domingo");
    expect(etiquetaDiaSemana(3)).toBe("Miércoles");
    expect(etiquetaDiaSemana(6)).toBe("Sábado");
    expect(etiquetaDiaSemana(7)).toBe("");
    expect(etiquetaDiaSemana(-1)).toBe("");
  });
});

describe("cupoDisponible / claseLlena", () => {
  it("calcula los lugares libres", () => {
    expect(cupoDisponible(10, 4)).toBe(6);
    expect(cupoDisponible(10, 0)).toBe(10);
  });

  it("nunca devuelve negativo aunque haya sobrecupo", () => {
    expect(cupoDisponible(5, 8)).toBe(0);
  });

  it("marca llena cuando no quedan lugares", () => {
    expect(claseLlena(10, 9)).toBe(false);
    expect(claseLlena(10, 10)).toBe(true);
    expect(claseLlena(10, 12)).toBe(true);
  });
});

describe("clasesOrdenadas", () => {
  it("ordena por día y luego por hora sin mutar la entrada", () => {
    const clases = [
      { id: "b", dia_semana: 1, hora: "18:00" },
      { id: "a", dia_semana: 1, hora: "09:00" },
      { id: "c", dia_semana: 0, hora: "10:00" },
    ];
    const ordenadas = clasesOrdenadas(clases);

    expect(ordenadas.map((clase) => clase.id)).toEqual(["c", "a", "b"]);
    expect(clases.map((clase) => clase.id)).toEqual(["b", "a", "c"]);
  });

  it("con la misma hora conserva un orden estable por día", () => {
    const clases = [
      { id: "x", dia_semana: 2, hora: "08:00" },
      { id: "y", dia_semana: 2, hora: "08:00" },
    ];
    expect(clasesOrdenadas(clases).map((clase) => clase.id)).toEqual([
      "x",
      "y",
    ]);
  });
});

describe("clasesDeHoy", () => {
  const clases = [
    { id: "dom", dia_semana: 0 },
    { id: "lun", dia_semana: 1 },
    { id: "lun-2", dia_semana: 1 },
  ];

  it("filtra por el día de la semana de hoy", () => {
    // 2026-09-28 es lunes.
    expect(clasesDeHoy(clases, "2026-09-28").map((c) => c.id)).toEqual([
      "lun",
      "lun-2",
    ]);
    // 2026-09-27 es domingo.
    expect(clasesDeHoy(clases, "2026-09-27").map((c) => c.id)).toEqual(["dom"]);
  });

  it("con una fecha inválida devuelve []", () => {
    expect(clasesDeHoy(clases, "2026-02-30")).toEqual([]);
    expect(clasesDeHoy(clases, "")).toEqual([]);
  });
});
