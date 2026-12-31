// lib/domain/reservas-calendario.test.ts
//
// Tests de la lógica pura del paso "Día y hora": semana visible, estado de un
// día con motivo, agrupación de horarios por franja y primer día disponible.

import { describe, expect, it } from "vitest";
import type { Horarios } from "./horarios";
import {
  agruparHorariosPorFranja,
  armarSemanaVisible,
  estadoDiaReserva,
  etiquetaDiaCorta,
  etiquetaMesReserva,
  etiquetaMesVisible,
  horasLibresDe,
  inicioSemanaReserva,
  partesDiaCorto,
  primerDiaConHorarioLibre,
  primerHorarioLibre,
  puedeAvanzarSemana,
  puedeRetrocederSemana,
  semanasDeBusqueda,
} from "./reservas-calendario";

const HOY = "2026-12-30"; // miércoles
const FECHA_MAX = "2027-01-29";

function horariosConAbiertos(
  abiertos: Partial<
    Record<
      "0" | "1" | "2" | "3" | "4" | "5" | "6",
      { desde: string; hasta: string }
    >
  >,
): Horarios {
  const cerrado = { abierto: false };
  const dias = {
    "0": cerrado,
    "1": cerrado,
    "2": cerrado,
    "3": cerrado,
    "4": cerrado,
    "5": cerrado,
    "6": cerrado,
  } as Horarios["dias"];
  for (const clave of Object.keys(abiertos) as Array<keyof typeof abiertos>) {
    const dia = abiertos[clave];
    if (dia) {
      dias[clave] = { abierto: true, desde: dia.desde, hasta: dia.hasta };
    }
  }
  return { dias };
}

// Solo miércoles (3) y jueves (4) abiertos.
const HORARIOS = horariosConAbiertos({
  "3": { desde: "09:00", hasta: "18:00" },
  "4": { desde: "09:00", hasta: "18:00" },
});

describe("semana visible (lunes a domingo)", () => {
  it("inicioSemanaReserva devuelve el lunes de la semana de la fecha", () => {
    expect(inicioSemanaReserva("2026-12-30")).toBe("2026-12-28");
    expect(inicioSemanaReserva("2026-12-28")).toBe("2026-12-28");
    expect(inicioSemanaReserva("2027-01-03")).toBe("2026-12-28");
  });

  it("armarSemanaVisible arma 7 días corridos desde el lunes", () => {
    expect(armarSemanaVisible("2026-12-28")).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  });

  it("flecha anterior deshabilitada en la semana de hoy; habilitada si retrocedió", () => {
    expect(puedeRetrocederSemana("2026-12-28", HOY)).toBe(false);
    expect(puedeRetrocederSemana("2026-12-21", HOY)).toBe(true);
  });

  it("flecha siguiente deshabilitada si la semana siguiente queda fuera de los 30 días", () => {
    expect(puedeAvanzarSemana("2026-12-28", FECHA_MAX)).toBe(true);
    expect(puedeAvanzarSemana("2027-01-25", FECHA_MAX)).toBe(false);
    expect(puedeAvanzarSemana("2027-01-25", "2027-02-01")).toBe(true);
  });

  it("semanasDeBusqueda recorre como máximo 5 semanas desde la de hoy", () => {
    const semanas = semanasDeBusqueda(HOY, FECHA_MAX);
    expect(semanas).toEqual([
      "2026-12-28",
      "2027-01-04",
      "2027-01-11",
      "2027-01-18",
      "2027-01-25",
    ]);
    expect(semanas).toHaveLength(5);
    // Si el rango termina antes, corta antes.
    expect(semanasDeBusqueda(HOY, "2027-01-05")).toEqual([
      "2026-12-28",
      "2027-01-04",
    ]);
  });

  it("mes visible y etiquetas de día", () => {
    expect(etiquetaMesReserva("2027-01-15")).toBe("Enero 2027");
    const semana = armarSemanaVisible("2026-12-28");
    expect(etiquetaMesVisible(semana, "2027-01-02")).toBe("Enero 2027");
    expect(etiquetaMesVisible(semana, null)).toBe("Diciembre 2026");
    expect(partesDiaCorto("2026-12-30")).toEqual({
      diaSemana: "Mié",
      numeroDia: "30",
    });
    expect(etiquetaDiaCorta("2026-12-30")).toBe("mié 30/12");
  });
});

describe("estadoDiaReserva (con motivo)", () => {
  const base = { hoy: HOY, fechaMax: FECHA_MAX, horarios: HORARIOS };

  it("pasado (sin base)", () => {
    expect(
      estadoDiaReserva({
        ...base,
        fecha: "2026-12-29",
        disponibilidad: [{ hora: "10:00", libre: true }],
      }),
    ).toEqual({
      estado: "deshabilitado",
      motivo: "pasado",
      etiqueta: "pasado",
    });
  });

  it("fuera de rango (más de 30 días)", () => {
    expect(estadoDiaReserva({ ...base, fecha: "2027-01-30" })).toEqual({
      estado: "deshabilitado",
      motivo: "fuera_de_rango",
      etiqueta: "fuera de rango",
    });
  });

  it("cerrado (el local no atiende ese día), aunque haya disponibilidad", () => {
    expect(
      estadoDiaReserva({
        ...base,
        fecha: "2027-01-01", // viernes cerrado en HORARIOS
        disponibilidad: [{ hora: "10:00", libre: true }],
      }),
    ).toEqual({
      estado: "deshabilitado",
      motivo: "cerrado",
      etiqueta: "cerrado",
    });
  });

  it("día abierto y en rango sin consultar → cargando (esqueleto)", () => {
    expect(estadoDiaReserva({ ...base, fecha: HOY })).toEqual({
      estado: "cargando",
    });
  });

  it("sin lugar: hoy abierto pero sin libres por la anticipación de 2 h", () => {
    expect(
      estadoDiaReserva({ ...base, fecha: HOY, disponibilidad: [] }),
    ).toEqual({
      estado: "deshabilitado",
      motivo: "sin_lugar",
      etiqueta: "completo",
    });
  });

  it("sin lugar: día abierto completo (todo ocupado)", () => {
    expect(
      estadoDiaReserva({
        ...base,
        fecha: "2026-12-31",
        horarios: horariosConAbiertos({
          "4": { desde: "09:00", hasta: "18:00" },
        }),
        disponibilidad: [{ hora: "10:00", libre: false }],
      }),
    ).toEqual({
      estado: "deshabilitado",
      motivo: "sin_lugar",
      etiqueta: "completo",
    });
  });

  it("habilitado cuando hay al menos un horario libre", () => {
    expect(
      estadoDiaReserva({
        ...base,
        fecha: HOY,
        disponibilidad: [
          { hora: "09:00", libre: false },
          { hora: "10:00", libre: true },
        ],
      }),
    ).toEqual({ estado: "habilitado" });
  });
});

describe("horarios libres y agrupación por franja", () => {
  it("horasLibresDe filtra ocupados, ordena y descarta inválidos", () => {
    expect(
      horasLibresDe([
        { hora: "14:30", libre: true },
        { hora: "09:00", libre: true },
        { hora: "10:00", libre: false },
        { hora: "nope", libre: true },
      ]),
    ).toEqual(["09:00", "14:30"]);
    expect(horasLibresDe(undefined)).toEqual([]);
    expect(
      primerHorarioLibre([
        { hora: "14:30", libre: true },
        { hora: "09:00", libre: true },
      ]),
    ).toBe("09:00");
  });

  it("agrupa Mañana (<12:00), Tarde (12:00-19:59) y Noche (>=20:00)", () => {
    expect(
      agruparHorariosPorFranja([
        "14:30",
        "09:00",
        "20:00",
        "19:59",
        "12:00",
        "11:59",
        "20:00",
        "nope",
      ]),
    ).toEqual([
      { franja: "manana", etiqueta: "Mañana", horas: ["09:00", "11:59"] },
      {
        franja: "tarde",
        etiqueta: "Tarde",
        horas: ["12:00", "14:30", "19:59"],
      },
      { franja: "noche", etiqueta: "Noche", horas: ["20:00"] },
    ]);
  });

  it("no muestra grupos vacíos y conserva formato 24 hs", () => {
    expect(agruparHorariosPorFranja(["14:30"])).toEqual([
      { franja: "tarde", etiqueta: "Tarde", horas: ["14:30"] },
    ]);
    expect(agruparHorariosPorFranja([])).toEqual([]);
    expect(agruparHorariosPorFranja(["nope"])).toEqual([]);
  });
});

describe("primerDiaConHorarioLibre", () => {
  const fechas = ["2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31"];

  it("elige el primer día habilitado con al menos un horario libre", () => {
    expect(
      primerDiaConHorarioLibre({
        fechas,
        hoy: "2026-12-28",
        fechaMax: "2027-01-27",
        horarios: null,
        disponibilidadPorFecha: {
          "2026-12-28": undefined,
          "2026-12-29": [{ hora: "10:00", libre: false }],
          "2026-12-30": undefined,
          "2026-12-31": [
            { hora: "14:30", libre: true },
            { hora: "09:00", libre: true },
          ],
        },
      }),
    ).toEqual({ fecha: "2026-12-31", hora: "09:00" });
  });

  it("saltea días deshabilitados (pasado/cerrado) y devuelve null si no hay", () => {
    expect(
      primerDiaConHorarioLibre({
        fechas,
        hoy: "2026-12-30",
        fechaMax: "2027-01-29",
        horarios: null,
        disponibilidadPorFecha: {
          "2026-12-29": [{ hora: "09:00", libre: true }], // pasado
          "2026-12-30": [],
          "2026-12-31": [{ hora: "09:00", libre: false }],
        },
      }),
    ).toBeNull();
  });
});
