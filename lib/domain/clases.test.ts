// lib/domain/clases.test.ts
//
// Reglas de las clases grupales: etiquetas y validación de día de la semana,
// cupo disponible / clase llena, orden semanal y clases del día de hoy.

import { describe, expect, it } from "vitest";
import {
  DIAS_SEMANA,
  avisoFueraDeHorario,
  claseEsHoy,
  claseLlena,
  clasesDeHoy,
  clasesOrdenadas,
  cupoDisponible,
  diasDeClase,
  diasFueraDeHorario,
  esDiaSemana,
  etiquetaDiaSemana,
  etiquetaDias,
  faltaColumnaDias,
  normalizarDiasSemana,
} from "./clases";
import type { Horarios } from "./horarios";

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

  it("incluye las clases de varios días en cada uno de sus días", () => {
    const multi = [
      { id: "funcional", dia_semana: 1, dias_semana: [1, 3, 5] },
      { id: "vieja", dia_semana: 3 },
    ];
    // 2026-09-28 lunes, 2026-09-30 miércoles, 2026-10-02 viernes.
    expect(clasesDeHoy(multi, "2026-09-28").map((c) => c.id)).toEqual([
      "funcional",
    ]);
    expect(clasesDeHoy(multi, "2026-09-30").map((c) => c.id)).toEqual([
      "funcional",
      "vieja",
    ]);
    expect(clasesDeHoy(multi, "2026-10-02").map((c) => c.id)).toEqual([
      "funcional",
    ]);
  });

  it("con una fecha inválida devuelve []", () => {
    expect(clasesDeHoy(clases, "2026-02-30")).toEqual([]);
    expect(clasesDeHoy(clases, "")).toEqual([]);
  });
});

describe("normalizarDiasSemana / diasDeClase", () => {
  it("normaliza: válidos, sin repetidos y orden lunes..domingo", () => {
    expect(normalizarDiasSemana([5, 1, 3, 1])).toEqual([1, 3, 5]);
    expect(normalizarDiasSemana([0, 6, 1])).toEqual([1, 6, 0]);
    expect(normalizarDiasSemana([7, -1, 2, 2])).toEqual([2]);
    expect(normalizarDiasSemana([])).toEqual([]);
  });

  it("clase vieja sin dias_semana usa su único dia_semana", () => {
    expect(diasDeClase({ dia_semana: 3 })).toEqual([3]);
    expect(diasDeClase({ dia_semana: 0, dias_semana: null })).toEqual([0]);
  });

  it("con dias_semana usa la lista ordenada y sin repetidos", () => {
    expect(diasDeClase({ dia_semana: 5, dias_semana: [5, 1, 3, 1] })).toEqual([
      1, 3, 5,
    ]);
    expect(diasDeClase({ dia_semana: 1, dias_semana: [0, 1] })).toEqual([1, 0]);
  });

  it("si dias_semana está vacío cae a dia_semana", () => {
    expect(diasDeClase({ dia_semana: 2, dias_semana: [] })).toEqual([2]);
    expect(diasDeClase({ dia_semana: 2, dias_semana: [9] })).toEqual([2]);
  });

  it("un dia_semana inválido sin lista devuelve []", () => {
    expect(diasDeClase({ dia_semana: 7 })).toEqual([]);
  });
});

describe("claseEsHoy", () => {
  const funcional = { dia_semana: 1, dias_semana: [1, 3, 5] };

  it("es true solo en los días de la clase (lun-mié-vie)", () => {
    // 2026-09-28 lun, 29 mar, 30 mié, 01 jue, 02 vie.
    expect(claseEsHoy(funcional, "2026-09-28")).toBe(true);
    expect(claseEsHoy(funcional, "2026-09-29")).toBe(false);
    expect(claseEsHoy(funcional, "2026-09-30")).toBe(true);
    expect(claseEsHoy(funcional, "2026-10-01")).toBe(false);
    expect(claseEsHoy(funcional, "2026-10-02")).toBe(true);
  });

  it("funciona con clases viejas de un solo día y con domingo", () => {
    const domingo = { dia_semana: 0 };
    expect(claseEsHoy(domingo, "2026-10-04")).toBe(true);
    expect(claseEsHoy(domingo, "2026-10-05")).toBe(false);
  });

  it("considera fechas de fin de mes", () => {
    // 2026-10-31 es sábado.
    expect(claseEsHoy({ dia_semana: 6 }, "2026-10-31")).toBe(true);
    expect(
      claseEsHoy({ dia_semana: 1, dias_semana: [1, 3, 5] }, "2026-10-31"),
    ).toBe(false);
  });

  it("con una fecha inválida devuelve false", () => {
    expect(claseEsHoy(funcional, "2026-02-30")).toBe(false);
    expect(claseEsHoy(funcional, "")).toBe(false);
  });
});

describe("etiquetaDias", () => {
  it("arma listas legibles y ordenadas", () => {
    expect(etiquetaDias([1, 3, 5])).toBe("Lun, Mié y Vie");
    expect(etiquetaDias([5, 3, 1, 3])).toBe("Lun, Mié y Vie");
    expect(etiquetaDias([2, 4])).toBe("Mar y Jue");
    expect(etiquetaDias([1, 2, 3, 4, 5])).toBe("Lun a Vie");
    expect(etiquetaDias([0, 1, 2, 3, 4, 5, 6])).toBe("Todos los días");
    expect(etiquetaDias([6])).toBe("Sáb");
    expect(etiquetaDias([0])).toBe("Dom");
    expect(etiquetaDias([])).toBe("");
  });
});

describe("diasFueraDeHorario / avisoFueraDeHorario", () => {
  const HORARIOS: Horarios = {
    dias: {
      "0": { abierto: false },
      "1": { abierto: true, desde: "09:00", hasta: "19:00" },
      "2": { abierto: true, desde: "09:00", hasta: "19:00" },
      "3": { abierto: true, desde: "09:00", hasta: "19:00" },
      "4": { abierto: true, desde: "09:00", hasta: "19:00" },
      "5": { abierto: true, desde: "09:00", hasta: "19:00" },
      "6": { abierto: true, desde: "09:00", hasta: "13:00" },
    },
  };

  it("lista los días fuera del horario de ESE día", () => {
    // 12:30 + 60 termina 13:30: el sábado cierra 13:00, el lunes 19:00.
    expect(diasFueraDeHorario([1, 6], "12:30", 60, HORARIOS)).toEqual([6]);
    expect(diasFueraDeHorario([1, 3, 5], "09:00", 60, HORARIOS)).toEqual([]);
    expect(diasFueraDeHorario([1, 3], "09:00", 60, null)).toEqual([]);
  });

  it("arma el aviso con la franja de cada día fuera", () => {
    expect(avisoFueraDeHorario([6], "12:30", 60, HORARIOS)).toBe(
      "⚠️ Fuera del horario el sábado (9:00-13:00)",
    );
    expect(avisoFueraDeHorario([1], "20:00", 60, HORARIOS)).toBe(
      "⚠️ Fuera del horario el lunes (9:00-19:00)",
    );
    expect(avisoFueraDeHorario([0, 6], "12:30", 60, HORARIOS)).toBe(
      "⚠️ Fuera del horario el sábado (9:00-13:00), el domingo (cerrado)",
    );
    expect(avisoFueraDeHorario([1], "09:00", 60, HORARIOS)).toBeNull();
    expect(avisoFueraDeHorario([1], "09:00", 60, null)).toBeNull();
  });
});

describe("faltaColumnaDias", () => {
  it("detecta el error de columna inexistente (SQL sin correr)", () => {
    expect(
      faltaColumnaDias(
        "Could not find the 'dias_semana' column of 'clases_grupales' in the schema cache",
      ),
    ).toBe(true);
    expect(faltaColumnaDias('column "dias_semana" does not exist')).toBe(true);
    expect(faltaColumnaDias("boom")).toBe(false);
    expect(faltaColumnaDias(null)).toBe(false);
    expect(
      faltaColumnaDias(
        'new row for relation "clases_grupales" violates check constraint "clases_grupales_dias_semana_check"',
      ),
    ).toBe(false);
  });
});
