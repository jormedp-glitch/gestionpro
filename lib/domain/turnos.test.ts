// lib/domain/turnos.test.ts
//
// Tests del prefill de turno desde la reparación (#180): el turno del taller
// se agenda desde el equipo, así que cliente/teléfono salen del join y
// servicio/notas describen el retiro/entrega y el número de orden.

import { describe, expect, it } from "vitest";
import {
  ETIQUETAS_ESTADO_TURNO,
  asignarProfesional,
  esCancelableEnSerie,
  esTurnoPasado,
  etiquetaEstadoTurno,
  fechaConChoque,
  hayDisponibilidad,
  minutosDeHora,
  primerProfesionalLibre,
  profesionalLibre,
  sinCerrar,
  valoresTurnoDesdeEquipo,
} from "./turnos";

describe("valoresTurnoDesdeEquipo", () => {
  it("con cliente completo toma nombre y teléfono del join", () => {
    expect(
      valoresTurnoDesdeEquipo({
        numero_orden: "0042",
        categoria: "Notebook",
        marca: "Lenovo",
        modelo: "IdeaPad 3",
        clientes: { nombre: "Ana Pérez", telefono: "5491112345678" },
      }),
    ).toEqual({
      clienteNombre: "Ana Pérez",
      telefono: "5491112345678",
      servicio: "Retiro/Entrega Notebook Lenovo IdeaPad 3",
      notas: "Reparación 0042",
    });
  });

  it("sin cliente deja nombre y teléfono vacíos", () => {
    expect(
      valoresTurnoDesdeEquipo({
        numero_orden: "0043",
        categoria: "TV",
        marca: "Samsung",
        modelo: null,
        clientes: null,
      }),
    ).toEqual({
      clienteNombre: "",
      telefono: "",
      servicio: "Retiro/Entrega TV Samsung",
      notas: "Reparación 0043",
    });
  });

  it("sin marca ni modelo no deja espacios dobles", () => {
    expect(
      valoresTurnoDesdeEquipo({
        numero_orden: "0044",
        categoria: "PC / Desktop",
        marca: null,
        modelo: null,
        clientes: { nombre: "Bruno", telefono: "5491199999999" },
      }),
    ).toEqual({
      clienteNombre: "Bruno",
      telefono: "5491199999999",
      servicio: "Retiro/Entrega PC / Desktop",
      notas: "Reparación 0044",
    });
  });
});

describe("esCancelableEnSerie", () => {
  const HOY = "2026-09-25";

  it("cancela turnos de hoy en adelante que no estén resueltos", () => {
    expect(esCancelableEnSerie(HOY, "confirmado", HOY)).toBe(true);
    expect(esCancelableEnSerie("2026-10-02", "confirmado", HOY)).toBe(true);
    expect(esCancelableEnSerie("2026-10-09", null, HOY)).toBe(true);
  });

  it("no toca turnos pasados ni completados/no_asistio", () => {
    expect(esCancelableEnSerie("2026-09-01", "confirmado", HOY)).toBe(false);
    expect(esCancelableEnSerie("2026-10-02", "completado", HOY)).toBe(false);
    expect(esCancelableEnSerie("2026-10-09", "no_asistio", HOY)).toBe(false);
  });
});

describe("ETIQUETAS_ESTADO_TURNO / etiquetaEstadoTurno", () => {
  it("traduce los valores crudos de la DB a etiquetas legibles", () => {
    expect(ETIQUETAS_ESTADO_TURNO).toEqual({
      confirmado: "Confirmado",
      completado: "Atendido",
      cancelado: "Cancelado",
      no_asistio: "No vino",
    });
    expect(etiquetaEstadoTurno("no_asistio")).toBe("No vino");
    expect(etiquetaEstadoTurno("completado")).toBe("Atendido");
  });

  it("un estado desconocido o vacío cae a un guion", () => {
    expect(etiquetaEstadoTurno("raro")).toBe("—");
    expect(etiquetaEstadoTurno(null)).toBe("—");
    expect(etiquetaEstadoTurno("")).toBe("—");
  });
});

describe("sinCerrar", () => {
  const HOY = "2026-09-25";

  function turno(parcial: {
    fecha?: string;
    hora?: string;
    duracion?: number | null;
    estado?: string | null;
  }) {
    return {
      fecha: "2026-09-24",
      hora: "10:00",
      duracion: 30,
      estado: "confirmado",
      ...parcial,
    };
  }

  it("un turno confirmado de ayer está sin cerrar", () => {
    expect(sinCerrar(turno({}), HOY, "09:00")).toBe(true);
  });

  it("hoy cuenta desde que termina la duración (inclusive)", () => {
    expect(sinCerrar(turno({ fecha: HOY }), HOY, "10:29")).toBe(false);
    expect(sinCerrar(turno({ fecha: HOY }), HOY, "10:30")).toBe(true);
    expect(sinCerrar(turno({ fecha: HOY }), HOY, "09:00")).toBe(false);
  });

  it("un turno futuro no está sin cerrar", () => {
    expect(sinCerrar(turno({ fecha: "2026-09-26" }), HOY, "23:59")).toBe(false);
  });

  it("solo el estado confirmado cuenta", () => {
    for (const estado of ["completado", "no_asistio", "cancelado", null]) {
      expect(sinCerrar(turno({ estado }), HOY, "09:00")).toBe(false);
    }
  });

  it("Atendido lo pasa a Por cobrar y No vino lo saca del aviso", () => {
    const ayer = turno({ fecha: "2026-09-24" });
    // Sin cerrar: la plata todavía no está en "Por cobrar".
    expect(sinCerrar({ ...ayer, estado: "confirmado" }, HOY, "09:00")).toBe(
      true,
    );
    // Atendido (completado) ya no es aviso: entra a "Por cobrar".
    expect(sinCerrar({ ...ayer, estado: "completado" }, HOY, "09:00")).toBe(
      false,
    );
    // No vino tampoco es aviso.
    expect(sinCerrar({ ...ayer, estado: "no_asistio" }, HOY, "09:00")).toBe(
      false,
    );
  });

  it("una hora inválida no se considera cerrada", () => {
    expect(sinCerrar(turno({ fecha: HOY, hora: "nope" }), HOY, "23:59")).toBe(
      false,
    );
  });
});

describe("esTurnoPasado", () => {
  const HOY = "2026-09-25";

  it("una fecha anterior es pasada y una posterior no", () => {
    expect(esTurnoPasado("2026-09-24", "23:00", HOY, "10:00")).toBe(true);
    expect(esTurnoPasado("2026-09-26", "00:00", HOY, "10:00")).toBe(false);
  });

  it("hoy compara la hora con la actual", () => {
    expect(esTurnoPasado(HOY, "09:00", HOY, "10:00")).toBe(true);
    expect(esTurnoPasado(HOY, "10:00", HOY, "10:00")).toBe(true);
    expect(esTurnoPasado(HOY, "10:30", HOY, "10:00")).toBe(false);
  });
});

describe("fechaConChoque", () => {
  const HOY = "2026-09-28";

  it("detecta solapamiento por hora y duración", () => {
    expect(
      fechaConChoque({ fecha: HOY, hora: "09:00", duracion: 60 }, [
        {
          id: "otro",
          fecha: HOY,
          hora: "09:30",
          duracion: 60,
          estado: "confirmado",
        },
      ]),
    ).toBe(HOY);
  });

  it("no marca choque si el turno existente está cancelado o es el propio", () => {
    expect(
      fechaConChoque({ fecha: HOY, hora: "09:00", duracion: 60 }, [
        {
          id: "otro",
          fecha: HOY,
          hora: "09:30",
          duracion: 60,
          estado: "cancelado",
        },
      ]),
    ).toBeNull();
    expect(
      fechaConChoque(
        { fecha: HOY, hora: "09:00", duracion: 60 },
        [
          {
            id: "propio",
            fecha: HOY,
            hora: "09:00",
            duracion: 60,
            estado: "confirmado",
          },
        ],
        "propio",
      ),
    ).toBeNull();
  });

  it("minutosDeHora acepta HH:MM y HH:MM:SS", () => {
    expect(minutosDeHora("09:30")).toBe(570);
    expect(minutosDeHora("09:30:00")).toBe(570);
    expect(minutosDeHora("nope")).toBeNull();
  });
});

describe("profesionalLibre / disponibilidad por profesional", () => {
  const FECHA = "2026-09-28";
  const CANDIDATO = { fecha: FECHA, hora: "09:00", duracion: 60 };

  function turno(
    hora: string,
    profesional_id: string | null,
    over: Record<string, unknown> = {},
  ) {
    return {
      id: `t-${hora}-${profesional_id ?? "null"}`,
      fecha: FECHA,
      hora,
      duracion: 60,
      estado: "confirmado",
      profesional_id,
      ...over,
    };
  }

  it("con 0 profesionales la disponibilidad cae al choque global (comportamiento de hoy)", () => {
    expect(hayDisponibilidad(CANDIDATO, [], [], null)).toBe(true);
    expect(hayDisponibilidad(CANDIDATO, [turno("09:30", null)], [], null)).toBe(
      false,
    );
    // Con profesionales configurados, el listado vacío de turnos siempre está libre.
    expect(hayDisponibilidad(CANDIDATO, [], [{ id: "p1" }], "p1")).toBe(true);
  });

  it("con 1 profesional solo considera sus turnos + los legacy sin asignar", () => {
    const p1 = [{ id: "p1" }];
    expect(hayDisponibilidad(CANDIDATO, [turno("09:30", "p1")], p1, null)).toBe(
      false,
    );
    // Un turno de otro profesional no lo bloquea.
    expect(hayDisponibilidad(CANDIDATO, [turno("09:30", "p2")], p1, null)).toBe(
      true,
    );
    // Un turno legacy sin asignar bloquea a todos.
    expect(hayDisponibilidad(CANDIDATO, [turno("09:30", null)], p1, null)).toBe(
      false,
    );
  });

  it("con 2 profesionales evalúa solo el elegido o cualquiera libre", () => {
    const dos = [{ id: "p1" }, { id: "p2" }];
    const ocupados = [turno("09:30", "p1")];
    expect(hayDisponibilidad(CANDIDATO, ocupados, dos, "p1")).toBe(false);
    expect(hayDisponibilidad(CANDIDATO, ocupados, dos, "p2")).toBe(true);
    // "Cualquiera": p2 sigue libre.
    expect(hayDisponibilidad(CANDIDATO, ocupados, dos, null)).toBe(true);
    // Con ambos ocupados, "Cualquiera" ya no tiene lugar.
    expect(
      hayDisponibilidad(
        CANDIDATO,
        [...ocupados, turno("09:15", "p2")],
        dos,
        null,
      ),
    ).toBe(false);
  });

  it("el primer profesional libre se usa cuando es Cualquiera", () => {
    const dos = [{ id: "p1" }, { id: "p2" }];
    expect(
      asignarProfesional(CANDIDATO, [turno("09:30", "p1")], dos, null),
    ).toBe("p2");
    expect(asignarProfesional(CANDIDATO, [], dos, "p2")).toBe("p2");
    // Sin profesionales configurados no se asigna ninguno.
    expect(asignarProfesional(CANDIDATO, [], [], null)).toBeNull();
  });

  it("un turno legacy sin asignar bloquea a todos", () => {
    const dos = [{ id: "p1" }, { id: "p2" }];
    expect(profesionalLibre(CANDIDATO, [turno("09:30", null)], "p1")).toBe(
      false,
    );
    expect(
      asignarProfesional(CANDIDATO, [turno("09:30", null)], dos, null),
    ).toBeNull();
    expect(
      primerProfesionalLibre(dos, CANDIDATO, [turno("09:30", null)]),
    ).toBeNull();
  });

  it("excluye el propio turno al editar", () => {
    const propio = turno("09:00", "p1", { id: "turno-1" });
    expect(profesionalLibre(CANDIDATO, [propio], "p1", "turno-1")).toBe(true);
    expect(profesionalLibre(CANDIDATO, [propio], "p1")).toBe(false);
  });

  it("ignora los turnos cancelados", () => {
    expect(
      profesionalLibre(
        CANDIDATO,
        [turno("09:30", "p1", { estado: "cancelado" })],
        "p1",
      ),
    ).toBe(true);
  });
});
