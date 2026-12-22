// lib/domain/horarios.test.ts
//
// Reglas puras de horarios de atención: default sin configuración, día
// cerrado, corte de mediodía, fin de la franja, fin de mes, resumen y zod.

import { describe, expect, it } from "vitest";
import {
  descripcionHorarioDeDia,
  descripcionHorarioDia,
  dentroDeHorario,
  dentroDeHorarioDia,
  esDiaCerrado,
  horarioDiaSchema,
  horariosSchema,
  horasDisponibles,
  leerHorariosDeConfig,
  minutosDisponiblesDelDia,
  normalizarHorarios,
  resumenHorarios,
  type ClaveDia,
  type HorarioDia,
  type Horarios,
} from "./horarios";

/** Horarios con todos los días cerrados salvo los indicados. */
function crearHorarios(dias: Partial<Record<ClaveDia, HorarioDia>>): Horarios {
  const base: Record<ClaveDia, HorarioDia> = {
    "0": { abierto: false },
    "1": { abierto: false },
    "2": { abierto: false },
    "3": { abierto: false },
    "4": { abierto: false },
    "5": { abierto: false },
    "6": { abierto: false },
  };
  return { dias: { ...base, ...dias } };
}

const HABIL = { abierto: true, desde: "09:00", hasta: "19:00" } as const;

/** Lun-Vie 9-19, Sáb 9-13, Dom cerrado (ejemplo del spec). */
const NEGOCIO_TIPICO = crearHorarios({
  "1": { ...HABIL },
  "2": { ...HABIL },
  "3": { ...HABIL },
  "4": { ...HABIL },
  "5": { ...HABIL },
  "6": { abierto: true, desde: "09:00", hasta: "13:00" },
});

// 2026-09-28 = lunes; 2026-09-30 = miércoles; 2026-10-03 = sábado;
// 2026-10-04 = domingo.
const LUNES = "2026-09-28";
const MIERCOLES = "2026-09-30";
const SABADO = "2026-10-03";
const DOMINGO = "2026-10-04";

describe("horasDisponibles · sin configuración (default histórico)", () => {
  it("devuelve 08:00 a 20:00 todos los días, incluso domingo", () => {
    const horas = horasDisponibles(null, LUNES, 60);
    expect(horas[0]).toBe("08:00");
    expect(horas[horas.length - 1]).toBe("20:00");
    expect(horas).toContain("14:30");
    expect(horas).toHaveLength(25);
    expect(horasDisponibles(undefined, DOMINGO, 60)).toEqual(horas);
  });

  it("no filtra por duración: se comporta exactamente como la lista fija de hoy", () => {
    expect(horasDisponibles(null, LUNES, 480)).toEqual(
      horasDisponibles(null, LUNES, 30),
    );
  });
});

describe("horasDisponibles · día cerrado", () => {
  it("domingo cerrado devuelve lista vacía", () => {
    expect(horasDisponibles(NEGOCIO_TIPICO, DOMINGO, 30)).toEqual([]);
    expect(esDiaCerrado(NEGOCIO_TIPICO, DOMINGO)).toBe(true);
    expect(esDiaCerrado(NEGOCIO_TIPICO, LUNES)).toBe(false);
  });

  it("sin horarios ningún día se considera cerrado", () => {
    expect(esDiaCerrado(null, DOMINGO)).toBe(false);
  });
});

describe("horasDisponibles · franja y duración", () => {
  it("solo ofrece horas de a 30 min dentro de la franja", () => {
    const horas = horasDisponibles(NEGOCIO_TIPICO, LUNES, 60);
    expect(horas[0]).toBe("09:00");
    // 18:00 + 60 = 19:00 entra justo; 18:30 + 60 se pasa.
    expect(horas).toContain("18:00");
    expect(horas).not.toContain("18:30");
    expect(horas).not.toContain("19:00");
    expect(horas).not.toContain("08:30");
  });

  it("recalcula según la duración: un servicio de 2 h termina antes", () => {
    const cortas = horasDisponibles(NEGOCIO_TIPICO, LUNES, 30);
    const largas = horasDisponibles(NEGOCIO_TIPICO, LUNES, 120);
    expect(cortas).toContain("18:30");
    expect(largas).not.toContain("18:30");
    expect(largas).toContain("17:00");
    expect(largas).not.toContain("17:30");
  });

  it("sábado usa su propia franja más corta", () => {
    const horas = horasDisponibles(NEGOCIO_TIPICO, SABADO, 60);
    expect(horas[0]).toBe("09:00");
    expect(horas).toContain("12:00");
    expect(horas).not.toContain("12:30");
  });

  it("una fecha de fin de mes calcula el día correcto sin corrimiento", () => {
    // 2026-10-31 es sábado (fin de mes): franja de sábado 9-13.
    const finDeMes = "2026-10-31";
    const horas = horasDisponibles(NEGOCIO_TIPICO, finDeMes, 60);
    expect(horas).toContain("12:00");
    expect(horas).not.toContain("18:00");
    // 2026-09-30 es miércoles (fin de mes) y usa la franja larga.
    expect(horasDisponibles(NEGOCIO_TIPICO, MIERCOLES, 60)).toContain("18:00");
  });
});

describe("horasDisponibles · corte de mediodía", () => {
  const CON_CORTE = crearHorarios({
    "1": {
      abierto: true,
      desde: "09:00",
      hasta: "19:00",
      corte: { desde: "13:00", hasta: "15:00" },
    },
  });

  it("excluye los turnos que se superponen con el corte", () => {
    const horas = horasDisponibles(CON_CORTE, LUNES, 60);
    // 12:00-13:00 termina justo al iniciar el corte: válido.
    expect(horas).toContain("12:00");
    // 12:30-13:30 cruza el corte: inválido.
    expect(horas).not.toContain("12:30");
    // 14:00/14:30 caen dentro del corte.
    expect(horas).not.toContain("14:00");
    expect(horas).not.toContain("14:30");
    // 15:00 arranca justo al terminar el corte: válido.
    expect(horas).toContain("15:00");
  });

  it("un turno de 30 min que termina justo al iniciar el corte es válido", () => {
    const horas = horasDisponibles(CON_CORTE, LUNES, 30);
    expect(horas).toContain("12:30");
    expect(horas).not.toContain("14:30");
  });
});

describe("dentroDeHorario", () => {
  it("sin horarios configurables siempre es válido (sin validación)", () => {
    expect(dentroDeHorario(null, LUNES, "23:00", 60)).toEqual({ ok: true });
    expect(dentroDeHorario(undefined, DOMINGO, "03:00", 30)).toEqual({
      ok: true,
    });
  });

  it("día cerrado devuelve motivo 'cerrado ese día'", () => {
    expect(dentroDeHorario(NEGOCIO_TIPICO, DOMINGO, "10:00", 30)).toEqual({
      ok: false,
      motivo: "cerrado ese día",
    });
  });

  it("fuera de la franja por antes de abrir o después de cerrar", () => {
    expect(dentroDeHorario(NEGOCIO_TIPICO, LUNES, "08:30", 30)).toEqual({
      ok: false,
      motivo: "fuera de la franja",
    });
    expect(dentroDeHorario(NEGOCIO_TIPICO, LUNES, "19:00", 30)).toEqual({
      ok: false,
      motivo: "fuera de la franja",
    });
  });

  it("un turno que termina justo al cierre es válido y uno que se pasa 1 min es inválido", () => {
    // 18:00 + 60 = 19:00 exacto: válido.
    expect(dentroDeHorario(NEGOCIO_TIPICO, LUNES, "18:00", 60)).toEqual({
      ok: true,
    });
    // 18:01 + 60 = 19:01: se pasa un minuto del cierre.
    expect(dentroDeHorario(NEGOCIO_TIPICO, LUNES, "18:01", 60)).toEqual({
      ok: false,
      motivo: "fuera de la franja",
    });
  });

  it("un turno que cruza el corte devuelve motivo 'dentro del corte'", () => {
    const conCorte = crearHorarios({
      "1": {
        abierto: true,
        desde: "09:00",
        hasta: "19:00",
        corte: { desde: "13:00", hasta: "15:00" },
      },
    });
    expect(dentroDeHorario(conCorte, LUNES, "12:30", 60)).toEqual({
      ok: false,
      motivo: "dentro del corte",
    });
    expect(dentroDeHorario(conCorte, LUNES, "14:00", 30)).toEqual({
      ok: false,
      motivo: "dentro del corte",
    });
    // Termina justo al iniciar el corte: no se superpone.
    expect(dentroDeHorario(conCorte, LUNES, "12:00", 60)).toEqual({
      ok: true,
    });
  });

  it("sábado y domingo respetan su configuración", () => {
    expect(dentroDeHorario(NEGOCIO_TIPICO, SABADO, "12:00", 60)).toEqual({
      ok: true,
    });
    expect(dentroDeHorario(NEGOCIO_TIPICO, SABADO, "13:00", 30)).toEqual({
      ok: false,
      motivo: "fuera de la franja",
    });
    expect(dentroDeHorario(NEGOCIO_TIPICO, DOMINGO, "10:00", 60)).toEqual({
      ok: false,
      motivo: "cerrado ese día",
    });
  });

  it("acepta la hora con segundos (time de Supabase)", () => {
    expect(dentroDeHorario(NEGOCIO_TIPICO, LUNES, "10:00:00", 60)).toEqual({
      ok: true,
    });
  });

  it("dentroDeHorarioDia valida por día de la semana (clases grupales)", () => {
    // 1 = lunes.
    expect(dentroDeHorarioDia(NEGOCIO_TIPICO, 1, "20:00", 60)).toEqual({
      ok: false,
      motivo: "fuera de la franja",
    });
    expect(dentroDeHorarioDia(NEGOCIO_TIPICO, 0, "10:00", 60)).toEqual({
      ok: false,
      motivo: "cerrado ese día",
    });
    expect(dentroDeHorarioDia(NEGOCIO_TIPICO, 6, "10:00", 60)).toEqual({
      ok: true,
    });
  });
});

describe("resumenHorarios", () => {
  it("agrupa días consecutivos con la misma franja", () => {
    expect(resumenHorarios(NEGOCIO_TIPICO)).toBe(
      "Lun a Vie 9:00-19:00 · Sáb 9:00-13:00",
    );
  });

  it("sin horarios resume el default 08:00-20:00 todos los días", () => {
    expect(resumenHorarios(null)).toBe("Lun a Dom 8:00-20:00");
  });

  it("si todos los días están cerrados informa Cerrado", () => {
    expect(resumenHorarios(crearHorarios({}))).toBe("Cerrado");
  });

  it("incluye el corte en el texto del día", () => {
    const conCorte = crearHorarios({
      "1": {
        abierto: true,
        desde: "09:00",
        hasta: "19:00",
        corte: { desde: "13:00", hasta: "15:00" },
      },
    });
    expect(resumenHorarios(conCorte)).toBe("Lun 9:00-13:00 y 15:00-19:00");
  });

  it("no agrupa días no consecutivos con la misma franja", () => {
    const saltado = crearHorarios({
      "1": { ...HABIL },
      "3": { ...HABIL },
    });
    expect(resumenHorarios(saltado)).toBe("Lun 9:00-19:00 · Mié 9:00-19:00");
  });
});

describe("descripcionHorarioDia y minutosDisponiblesDelDia", () => {
  it("describe la franja del día para el mensaje de error", () => {
    expect(descripcionHorarioDia(NEGOCIO_TIPICO, LUNES)).toBe("lun 9:00-19:00");
    expect(descripcionHorarioDia(NEGOCIO_TIPICO, DOMINGO)).toBe("dom cerrado");
    expect(descripcionHorarioDia(null, LUNES)).toBe("lun 8:00-20:00");
  });

  it("describe un día de la semana directo (sin fecha)", () => {
    expect(descripcionHorarioDeDia(NEGOCIO_TIPICO, 1)).toBe("lun 9:00-19:00");
    expect(descripcionHorarioDeDia(NEGOCIO_TIPICO, 6)).toBe("sáb 9:00-13:00");
    expect(descripcionHorarioDeDia(NEGOCIO_TIPICO, 0)).toBe("dom cerrado");
    expect(descripcionHorarioDeDia(null, 1)).toBe("lun 8:00-20:00");
    expect(descripcionHorarioDeDia(NEGOCIO_TIPICO, 9)).toBe("");
  });

  it("calcula los minutos disponibles descontando el corte", () => {
    const conCorte = crearHorarios({
      "1": {
        abierto: true,
        desde: "09:00",
        hasta: "19:00",
        corte: { desde: "13:00", hasta: "15:00" },
      },
    });
    expect(minutosDisponiblesDelDia(conCorte, 1)).toBe(8 * 60);
    expect(minutosDisponiblesDelDia(conCorte, 0)).toBeNull();
    expect(minutosDisponiblesDelDia(null, 1)).toBeNull();
  });
});

describe("validación zod de horarios", () => {
  const VALIDO = {
    abierto: true,
    desde: "09:00",
    hasta: "19:00",
    corte: { desde: "13:00", hasta: "15:00" },
  };

  it("acepta un día abierto válido con y sin corte", () => {
    expect(horarioDiaSchema.safeParse(VALIDO).success).toBe(true);
    expect(
      horarioDiaSchema.safeParse({
        abierto: true,
        desde: "09:00",
        hasta: "19:00",
      }).success,
    ).toBe(true);
    expect(horarioDiaSchema.safeParse({ abierto: false }).success).toBe(true);
  });

  it("rechaza HH:MM inválidas", () => {
    expect(
      horarioDiaSchema.safeParse({
        abierto: true,
        desde: "9:00",
        hasta: "19:00",
      }).success,
    ).toBe(false);
    expect(
      horarioDiaSchema.safeParse({
        abierto: true,
        desde: "09:00",
        hasta: "24:00",
      }).success,
    ).toBe(false);
  });

  it("rechaza desde >= hasta", () => {
    expect(
      horarioDiaSchema.safeParse({
        abierto: true,
        desde: "19:00",
        hasta: "09:00",
      }).success,
    ).toBe(false);
    expect(
      horarioDiaSchema.safeParse({
        abierto: true,
        desde: "09:00",
        hasta: "09:00",
      }).success,
    ).toBe(false);
  });

  it("rechaza un corte fuera de la franja o con desde >= hasta", () => {
    expect(
      horarioDiaSchema.safeParse({
        ...VALIDO,
        corte: { desde: "08:00", hasta: "10:00" },
      }).success,
    ).toBe(false);
    expect(
      horarioDiaSchema.safeParse({
        ...VALIDO,
        corte: { desde: "18:00", hasta: "20:00" },
      }).success,
    ).toBe(false);
    expect(
      horarioDiaSchema.safeParse({
        ...VALIDO,
        corte: { desde: "15:00", hasta: "13:00" },
      }).success,
    ).toBe(false);
  });

  it("horariosSchema exige los 7 días y normaliza/lee desde config", () => {
    expect(horariosSchema.safeParse(NEGOCIO_TIPICO).success).toBe(true);
    expect(horariosSchema.safeParse({ dias: { "1": VALIDO } }).success).toBe(
      false,
    );
    expect(normalizarHorarios({ dias: {} })).toBeNull();
    expect(
      leerHorariosDeConfig({ whatsapp: "11", horarios: NEGOCIO_TIPICO }),
    ).toEqual(NEGOCIO_TIPICO);
    expect(leerHorariosDeConfig({ whatsapp: "11" })).toBeNull();
  });
});
