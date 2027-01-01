// lib/domain/reservas.test.ts
//
// Tests del núcleo genérico de reservas online (ronda 10):
// - config por rubro (la única parte que cambia entre peluquería y profe)
// - ventana en hora de Tucumán (anticipación 2 h, máximo 30 días, cancelación
//   3 h) con instantes simulados cerca de las 21:00 y de la medianoche
// - validaciones antiabuso (teléfono AR, nombre, honeypot)
// - paridad con lib/domain/turnos.ts y lib/domain/puestos.ts (mismos casos
//   que sus tests) + bloqueo por clases grupales
// - disponibilidad pública (solo hora + libre) y contador "Reservas nuevas"
//
// Los casos de paridad son los mismos que replica docs/ronda10-sql.md:
// SI CAMBIA UNA, CAMBIA LA OTRA.

import { describe, expect, it } from "vitest";
import type { Horarios } from "./horarios";
import {
  ANTICIPACION_MINIMA_MIN,
  CONFIG_RESERVAS,
  DIAS_MAXIMOS_RESERVA,
  HORAS_MIN_CANCELACION,
  MAX_RESERVAS_ONLINE_POR_HORA,
  MAX_TURNOS_FUTUROS_POR_TELEFONO,
  claseBloqueaReserva,
  configReservas,
  contarReservasNuevas,
  disponibilidadReserva,
  esRubroConReservas,
  esTurnoFuturoNoCancelado,
  esTurnoOnline,
  evaluarSlotReserva,
  fechaHoraTucuman,
  honeypotLleno,
  mensajeRechazoReserva,
  mensajeSinHorariosReserva,
  motivoSinHorariosReserva,
  normalizarTelefonoReserva,
  puedeActivarReservasOnline,
  puedeCancelarReserva,
  reservaDentroDeVentana,
  reservasOnlineActivas,
  reservasVistasHasta,
  rubroUsaServicios,
  slotsDelDiaReserva,
  telefonoClave,
  validarNombreReserva,
  type ClaseReserva,
  type ContextoSlotReserva,
  type TurnoOcupadoReserva,
} from "./reservas";

// Lunes 2026-09-28 (día de semana 1).
const LUNES = "2026-09-28";

function horariosComo(
  abiertos: Partial<
    Record<
      "0" | "1" | "2" | "3" | "4" | "5" | "6",
      {
        desde: string;
        hasta: string;
        corte?: { desde: string; hasta: string };
      }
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
      dias[clave] = {
        abierto: true,
        desde: dia.desde,
        hasta: dia.hasta,
        ...(dia.corte ? { corte: dia.corte } : {}),
      };
    }
  }
  return { dias };
}

function turno(over: Partial<TurnoOcupadoReserva> = {}): TurnoOcupadoReserva {
  return {
    id: "t1",
    fecha: LUNES,
    hora: "09:00",
    duracion: 60,
    estado: "confirmado",
    profesional_id: null,
    puesto_id: null,
    ...over,
  };
}

function clase(over: Partial<ClaseReserva> = {}): ClaseReserva {
  return {
    activo: true,
    dia_semana: 1,
    dias_semana: [1],
    hora: "09:00",
    duracion_min: 60,
    profesional_id: null,
    ...over,
  };
}

function ctxPeluqueria(
  over: Partial<ContextoSlotReserva> = {},
): ContextoSlotReserva {
  return {
    fecha: LUNES,
    hora: "09:00",
    duracionMin: 60,
    tipoPuesto: null,
    config: CONFIG_RESERVAS.peluqueria,
    turnos: [],
    clases: [],
    puestos: [],
    profesionales: [],
    profesionalId: null,
    ...over,
  };
}

function ctxProfe(
  over: Partial<ContextoSlotReserva> = {},
): ContextoSlotReserva {
  return ctxPeluqueria({
    config: CONFIG_RESERVAS.profesor,
    ...over,
  });
}

describe("config por rubro (genérica)", () => {
  it("peluquería pide profesional (con 'me da igual') y usa puestos", () => {
    const cfg = configReservas("peluqueria");
    expect(cfg).not.toBeNull();
    expect(cfg?.pideProfesional).toBe(true);
    expect(cfg?.permiteMeDaIgual).toBe(true);
    expect(cfg?.usaPuestos).toBe(true);
    expect(cfg?.bloqueos.puestos).toBe(true);
    expect(cfg?.bloqueos.clases).toBe(false);
    expect(cfg?.pasos).toContain("profesional");
    expect(cfg?.pasos).toContain("dia_hora");
    expect(cfg?.pasos).not.toContain("fecha");
    expect(cfg?.pasos).not.toContain("hora");
    expect(cfg?.etiquetaRecurso).toBe("Estilista");
    expect(cfg?.etiquetaServicio).toBe("Servicio");
  });

  it("profe no pide profesional, no usa puestos y bloquea por clases", () => {
    const cfg = configReservas("profesor");
    expect(cfg?.pideProfesional).toBe(false);
    expect(cfg?.usaPuestos).toBe(false);
    expect(cfg?.bloqueos.clases).toBe(true);
    expect(cfg?.pasos).not.toContain("profesional");
    expect(cfg?.pasos[0]).toBe("servicio");
    expect(cfg?.pasos).toContain("dia_hora");
    expect(cfg?.etiquetaRecurso).toBe("Profe");
    expect(cfg?.etiquetaServicio).toBe("Tipo de sesión");
  });

  it("mensajes de rechazo: ocupado, demasiadas, apagada y datos inválidos", () => {
    expect(mensajeRechazoReserva("ocupado")).toBe(
      "Ese horario se acaba de ocupar, elegí otro.",
    );
    expect(mensajeRechazoReserva("demasiadas")).toBe(
      "Probá de nuevo en un rato.",
    );
    expect(mensajeRechazoReserva("apagada")).toBe(
      "Este negocio todavía no recibe reservas online.",
    );
    expect(mensajeRechazoReserva("datos_invalidos")).toContain(
      "Revisá el nombre y el teléfono",
    );
    // Ronda 12: teléfono bloqueado -> mensaje genérico (no revela el bloqueo).
    expect(mensajeRechazoReserva("bloqueado")).toBe(
      "No pudimos tomar esa reserva. Escribile al negocio por WhatsApp.",
    );
    expect(mensajeRechazoReserva("motivo_desconocido")).toBe(
      "No se pudo completar la reserva. Probá de nuevo.",
    );
  });

  it("esTurnoFuturoNoCancelado: solo fecha >= hoy y estado distinto de cancelado", () => {
    const hoy = "2026-09-25";
    expect(
      esTurnoFuturoNoCancelado(
        { fecha: "2026-09-25", estado: "confirmado" },
        hoy,
      ),
    ).toBe(true);
    expect(
      esTurnoFuturoNoCancelado(
        { fecha: "2026-09-28", estado: "confirmado" },
        hoy,
      ),
    ).toBe(true);
    expect(
      esTurnoFuturoNoCancelado(
        { fecha: "2026-09-24", estado: "confirmado" },
        hoy,
      ),
    ).toBe(false);
    expect(
      esTurnoFuturoNoCancelado(
        { fecha: "2026-09-28", estado: "cancelado" },
        hoy,
      ),
    ).toBe(false);
  });

  it("servicio técnico (taller) no tiene reservas online", () => {
    expect(configReservas("servicio_tecnico")).toBeNull();
    expect(esRubroConReservas("servicio_tecnico")).toBe(false);
    expect(esRubroConReservas("peluqueria")).toBe(true);
    expect(esRubroConReservas("profesor")).toBe(true);
  });

  it("ambos rubros comparten los mismos topes y ventanas", () => {
    for (const rubro of ["peluqueria", "profesor"] as const) {
      const cfg = CONFIG_RESERVAS[rubro];
      expect(cfg.anticipacionMin).toBe(ANTICIPACION_MINIMA_MIN);
      expect(cfg.diasMax).toBe(DIAS_MAXIMOS_RESERVA);
      expect(cfg.maxTurnosFuturosPorTelefono).toBe(
        MAX_TURNOS_FUTUROS_POR_TELEFONO,
      );
      expect(cfg.maxReservasOnlinePorHora).toBe(MAX_RESERVAS_ONLINE_POR_HORA);
      expect(cfg.horasMinCancelacion).toBe(HORAS_MIN_CANCELACION);
      expect(cfg.confirmacionAutomatica).toBe(true);
      expect(cfg.usaServicios).toBe(true);
    }
  });

  it("flag usaServicios: peluquería, profe y servicio técnico", () => {
    expect(rubroUsaServicios("peluqueria")).toBe(true);
    expect(rubroUsaServicios("profesor")).toBe(true);
    expect(rubroUsaServicios("servicio_tecnico")).toBe(true);
    expect(rubroUsaServicios("gimnasio")).toBe(false);
    expect(rubroUsaServicios("")).toBe(false);
  });
});

describe("habilitación del interruptor Reservas online", () => {
  const HORARIOS = horariosComo({ "1": { desde: "09:00", hasta: "18:00" } });

  it("se puede activar con horarios y al menos un servicio activo", () => {
    expect(
      puedeActivarReservasOnline({
        rubro: "peluqueria",
        horarios: HORARIOS,
        serviciosActivos: 1,
      }),
    ).toEqual({ ok: true });
    expect(
      puedeActivarReservasOnline({
        rubro: "profesor",
        horarios: HORARIOS,
        serviciosActivos: 2,
      }),
    ).toEqual({ ok: true });
  });

  it("frena sin horarios o sin servicios y explica el motivo", () => {
    const sinHorarios = puedeActivarReservasOnline({
      rubro: "peluqueria",
      horarios: null,
      serviciosActivos: 1,
    });
    expect(sinHorarios.ok).toBe(false);
    if (!sinHorarios.ok) {
      expect(sinHorarios.motivo).toBe("sin_horarios");
      expect(sinHorarios.mensaje).toMatch(/horarios/i);
    }

    const sinServicios = puedeActivarReservasOnline({
      rubro: "profesor",
      horarios: HORARIOS,
      serviciosActivos: 0,
    });
    expect(sinServicios.ok).toBe(false);
    if (!sinServicios.ok) {
      expect(sinServicios.motivo).toBe("sin_servicios");
      expect(sinServicios.mensaje).toMatch(/servicio/i);
    }
  });

  it("taller no es habilitable", () => {
    const resultado = puedeActivarReservasOnline({
      rubro: "servicio_tecnico",
      horarios: HORARIOS,
      serviciosActivos: 3,
    });
    expect(resultado.ok).toBe(false);
    if (!resultado.ok) expect(resultado.motivo).toBe("rubro_no_habilitado");
  });

  it("lee reservas_online y reservas_vistas_hasta de negocios.config", () => {
    expect(reservasOnlineActivas({})).toBe(false);
    expect(reservasOnlineActivas({ reservas_online: true })).toBe(true);
    expect(reservasOnlineActivas({ reservas_online: "true" })).toBe(false);
    expect(reservasOnlineActivas(null)).toBe(false);

    expect(reservasVistasHasta({})).toBeNull();
    expect(
      reservasVistasHasta({ reservas_vistas_hasta: "no-es-fecha" }),
    ).toBeNull();
    expect(
      reservasVistasHasta({ reservas_vistas_hasta: "2026-12-31T03:05:00Z" }),
    ).toBe("2026-12-31T03:05:00Z");
  });
});

describe("hora de Tucumán (America/Argentina/Tucuman)", () => {
  it("cerca de las 21:00 locales no corre al día siguiente (UTC ya es otro día)", () => {
    // 2026-12-31T00:30:00Z = 2026-12-30 21:30 en Tucumán (UTC-3).
    const local = fechaHoraTucuman(new Date("2026-12-31T00:30:00Z"));
    expect(local).toEqual({
      fecha: "2026-12-30",
      hora: "21:30",
      minutos: 1290,
    });
  });

  it("cerca y justo en la medianoche local", () => {
    expect(fechaHoraTucuman(new Date("2027-01-01T02:59:00Z"))).toEqual({
      fecha: "2026-12-31",
      hora: "23:59",
      minutos: 1439,
    });
    expect(fechaHoraTucuman(new Date("2027-01-01T03:00:00Z"))).toEqual({
      fecha: "2027-01-01",
      hora: "00:00",
      minutos: 0,
    });
  });
});

describe("ventana de reserva (anticipación 2 h, máximo 30 días)", () => {
  it("cerca de las 21:00 locales: 2 h justas se aceptan, un minuto menos no", () => {
    // 2026-12-30 21:30 en Tucumán.
    const ahora = new Date("2026-12-31T00:30:00Z");
    expect(reservaDentroDeVentana("2026-12-30", "23:30", ahora)).toEqual({
      ok: true,
    });
    expect(reservaDentroDeVentana("2026-12-30", "23:29", ahora)).toEqual({
      ok: false,
      motivo: "anticipacion",
    });
    // Ya pasó (20:00 local del mismo día).
    expect(reservaDentroDeVentana("2026-12-30", "20:00", ahora)).toEqual({
      ok: false,
      motivo: "anticipacion",
    });
    // Día siguiente temprano: 2 h 30 min → permitido (UTC todavía no cambió de día).
    expect(reservaDentroDeVentana("2026-12-31", "00:00", ahora)).toEqual({
      ok: true,
    });
  });

  it("cerca de la medianoche local: el corte de 2 h cruza el día sin corrimiento", () => {
    // 2026-12-31 23:50 en Tucumán.
    const ahora = new Date("2027-01-01T02:50:00Z");
    expect(reservaDentroDeVentana("2027-01-01", "01:50", ahora)).toEqual({
      ok: true,
    });
    expect(reservaDentroDeVentana("2027-01-01", "01:49", ahora)).toEqual({
      ok: false,
      motivo: "anticipacion",
    });
    expect(reservaDentroDeVentana("2026-12-31", "23:59", ahora)).toEqual({
      ok: false,
      motivo: "anticipacion",
    });
  });

  it("máximo 30 días corridos por fecha local", () => {
    const ahora = new Date("2026-12-31T00:30:00Z"); // 2026-12-30 local
    expect(reservaDentroDeVentana("2027-01-29", "10:00", ahora)).toEqual({
      ok: true,
    });
    expect(reservaDentroDeVentana("2027-01-30", "10:00", ahora)).toEqual({
      ok: false,
      motivo: "fuera_de_rango",
    });
    expect(reservaDentroDeVentana("2026-12-29", "10:00", ahora)).toEqual({
      ok: false,
      motivo: "fuera_de_rango",
    });
  });

  it("una fecha inválida queda fuera de rango", () => {
    expect(
      reservaDentroDeVentana(
        "2026-02-30",
        "10:00",
        new Date("2026-01-01T12:00:00Z"),
      ),
    ).toEqual({ ok: false, motivo: "fuera_de_rango" });
  });
});

describe("cancelación del cliente (>= 3 h antes, hora de Tucumán)", () => {
  it("exactamente 3 h antes se puede; 2 h 59 no", () => {
    const ahora = new Date("2026-12-31T00:30:00Z"); // 2026-12-30 21:30 local
    expect(puedeCancelarReserva("2026-12-31", "00:30", ahora)).toBe(true);
    expect(puedeCancelarReserva("2026-12-31", "00:29", ahora)).toBe(false);
  });

  it("cerca de la medianoche el cálculo no depende del huso del servidor", () => {
    const ahora = new Date("2027-01-01T02:50:00Z"); // 2026-12-31 23:50 local
    expect(puedeCancelarReserva("2027-01-01", "02:50", ahora)).toBe(true);
    expect(puedeCancelarReserva("2027-01-01", "02:49", ahora)).toBe(false);
  });

  it("un turno pasado o una hora inválida no es cancelable", () => {
    const ahora = new Date("2027-01-01T02:50:00Z");
    expect(puedeCancelarReserva("2026-12-30", "10:00", ahora)).toBe(false);
    expect(puedeCancelarReserva("2027-01-02", "nope", ahora)).toBe(false);
  });
});

describe("validaciones antiabuso", () => {
  it("normaliza teléfonos argentinos válidos a 10 dígitos nacionales", () => {
    for (const entrada of [
      "11 1234-5678",
      "+54 9 11 1234 5678",
      "011 1234 5678",
      "5491112345678",
      "541112345678",
      "91112345678",
    ]) {
      expect(normalizarTelefonoReserva(entrada)).toEqual({
        ok: true,
        nacional: "1112345678",
        normalizado: "541112345678",
      });
    }
    expect(telefonoClave("549-11-1234-5678")).toBe("1112345678");
    // Prefijo "15" (área de 3 dígitos): se quita antes de la regla de 10.
    expect(normalizarTelefonoReserva("381 15 5123456")).toEqual({
      ok: true,
      nacional: "3815123456",
      normalizado: "543815123456",
    });
    // Móvil con 9 + área de 3.
    expect(normalizarTelefonoReserva("+54 9 381 5123456")).toEqual({
      ok: true,
      nacional: "3815123456",
      normalizado: "543815123456",
    });
    // Prefijo "15" con área de 4 dígitos (dígitos 5-6).
    expect(normalizarTelefonoReserva("3865 15 123456")).toEqual({
      ok: true,
      nacional: "3865123456",
      normalizado: "543865123456",
    });
  });

  it("rechaza teléfonos incompletos o inválidos", () => {
    for (const entrada of [
      "",
      "12345",
      "111234567",
      "11123456789",
      "381 15 512345", // 11 dígitos: no llega a 10 tras quitar 15
      "3865 15 12345", // 11 dígitos tras quitar 15: queda en 9
      "abc",
      null,
      undefined,
    ]) {
      expect(normalizarTelefonoReserva(entrada)).toEqual({
        ok: false,
        motivo: "telefono_invalido",
      });
    }
    expect(telefonoClave("123")).toBeNull();
  });

  it("valida el largo del nombre (2..80, sin espacios sobrantes)", () => {
    expect(validarNombreReserva("  Ana  ")).toEqual({
      ok: true,
      nombre: "Ana",
    });
    expect(validarNombreReserva("A")).toEqual({
      ok: false,
      motivo: "nombre_invalido",
    });
    expect(validarNombreReserva("   ")).toEqual({
      ok: false,
      motivo: "nombre_invalido",
    });
    expect(validarNombreReserva("x".repeat(81))).toEqual({
      ok: false,
      motivo: "nombre_invalido",
    });
    expect(validarNombreReserva("x".repeat(80)).ok).toBe(true);
  });

  it("honeypot lleno = bot", () => {
    expect(honeypotLleno("")).toBe(false);
    expect(honeypotLleno("   ")).toBe(false);
    expect(honeypotLleno(undefined)).toBe(false);
    expect(honeypotLleno("http://spam")).toBe(true);
  });
});

describe("paridad con lib/domain/turnos.ts (mismos casos que turnos.test.ts)", () => {
  it("sin profesionales: solo importa el choque global", () => {
    expect(evaluarSlotReserva(ctxPeluqueria()).disponible).toBe(true);
    expect(
      evaluarSlotReserva(ctxPeluqueria({ turnos: [turno({ hora: "09:30" })] }))
        .disponible,
    ).toBe(false);
    // Duración 60 por defecto: 10:00 no solapa con 09:00-10:00.
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          duracionMin: undefined,
          turnos: [turno({ hora: "10:00", duracion: 60 })],
        }),
      ).disponible,
    ).toBe(true);
  });

  it("ignora turnos cancelados", () => {
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          turnos: [turno({ hora: "09:30", estado: "cancelado" })],
        }),
      ).disponible,
    ).toBe(true);
  });

  it("con profesionales: elegido bloqueado por el propio y por legacy null", () => {
    const profesionales = [{ id: "p1" }, { id: "p2" }];
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales,
          profesionalId: "p1",
          turnos: [turno({ hora: "09:30", profesional_id: "p1" })],
        }),
      ).disponible,
    ).toBe(false);
    // Un turno de otro profesional no lo bloquea.
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales,
          profesionalId: "p1",
          turnos: [turno({ hora: "09:30", profesional_id: "p2" })],
        }),
      ).disponible,
    ).toBe(true);
    // Legacy sin asignar bloquea a todos.
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales,
          profesionalId: "p1",
          turnos: [turno({ hora: "09:30", profesional_id: null })],
        }),
      ).disponible,
    ).toBe(false);
  });

  it("'me da igual' asigna el primer profesional libre", () => {
    const profesionales = [{ id: "p1" }, { id: "p2" }];
    expect(
      evaluarSlotReserva(ctxPeluqueria({ profesionales })).profesionalId,
    ).toBe("p1");
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales,
          turnos: [turno({ hora: "09:30", profesional_id: "p1" })],
        }),
      ).profesionalId,
    ).toBe("p2");
    // Ambos ocupados o legacy null → no hay lugar.
    const ambos = evaluarSlotReserva(
      ctxPeluqueria({
        profesionales,
        turnos: [
          turno({ id: "a", hora: "09:30", profesional_id: "p1" }),
          turno({ id: "b", hora: "09:15", profesional_id: "p2" }),
        ],
      }),
    );
    expect(ambos.disponible).toBe(false);
    expect(ambos.motivo).toBe("ocupado");
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales,
          turnos: [turno({ hora: "09:30", profesional_id: null })],
        }),
      ).disponible,
    ).toBe(false);
  });

  it("un profesional desconocido o inactivo no está disponible", () => {
    const r = evaluarSlotReserva(
      ctxPeluqueria({ profesionales: [{ id: "p1" }], profesionalId: "pX" }),
    );
    expect(r.disponible).toBe(false);
    expect(r.motivo).toBe("ocupado");
  });

  it("un turno cancelado del profesional tampoco bloquea", () => {
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales: [{ id: "p1" }],
          profesionalId: "p1",
          turnos: [
            turno({ hora: "09:30", profesional_id: "p1", estado: "cancelado" }),
          ],
        }),
      ).disponible,
    ).toBe(true);
  });
});

describe("paridad con lib/domain/puestos.ts (mismos casos que puestos.test.ts)", () => {
  const SILLA = { id: "silla-1", tipo: "silla" as const, activo: true };
  const SILLA_2 = { id: "silla-2", tipo: "silla" as const, activo: true };
  const LAVATORIO = { id: "lav-1", tipo: "lavatorio" as const, activo: true };

  it("un puesto libre se asigna cuando no hay turnos", () => {
    const r = evaluarSlotReserva(
      ctxPeluqueria({ tipoPuesto: "silla", puestos: [SILLA] }),
    );
    expect(r.disponible).toBe(true);
    expect(r.puestoId).toBe("silla-1");
  });

  it("bloquea si el turno del mismo puesto se solapa parcialmente", () => {
    const r = evaluarSlotReserva(
      ctxPeluqueria({
        tipoPuesto: "silla",
        puestos: [SILLA],
        turnos: [turno({ hora: "09:15", duracion: 30, puesto_id: "silla-1" })],
      }),
    );
    expect(r.disponible).toBe(false);
    expect(r.motivo).toBe("puesto");
  });

  it("ignora turnos cancelados y turnos legacy sin puesto", () => {
    // Se elige p2 y los turnos del caso son de p1 para aislar la regla de
    // puestos (p1 no bloquea el recurso de p2).
    const profesionales = [{ id: "p1" }, { id: "p2" }];
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          profesionales,
          profesionalId: "p2",
          tipoPuesto: "silla",
          puestos: [SILLA],
          turnos: [
            turno({
              id: "c",
              hora: "09:15",
              profesional_id: "p1",
              puesto_id: "silla-1",
              estado: "cancelado",
            }),
            turno({
              id: "l",
              hora: "09:15",
              profesional_id: "p1",
              puesto_id: null,
            }),
          ],
        }),
      ).disponible,
    ).toBe(true);
  });

  it("solo bloquea el puesto reservado, no los demás", () => {
    const profesionales = [{ id: "p1" }, { id: "p2" }];
    const r = evaluarSlotReserva(
      ctxPeluqueria({
        profesionales,
        profesionalId: "p2",
        tipoPuesto: "silla",
        puestos: [SILLA, SILLA_2],
        turnos: [
          turno({ hora: "09:15", profesional_id: "p1", puesto_id: "silla-1" }),
        ],
      }),
    );
    expect(r.disponible).toBe(true);
    expect(r.puestoId).toBe("silla-2");
  });

  it("sin sillas libres del tipo pedido no hay lugar (aunque haya lavatorio)", () => {
    const r = evaluarSlotReserva(
      ctxPeluqueria({
        tipoPuesto: "silla",
        puestos: [SILLA, LAVATORIO],
        turnos: [turno({ hora: "09:15", puesto_id: "silla-1" })],
      }),
    );
    expect(r.disponible).toBe(false);
    expect(r.motivo).toBe("puesto");
  });

  it("ignora puestos inactivos", () => {
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          tipoPuesto: "silla",
          puestos: [{ ...SILLA, activo: false }],
        }),
      ).disponible,
    ).toBe(true);
  });

  it("sin tipo requerido o sin puestos activos no consume puesto", () => {
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          tipoPuesto: null,
          puestos: [SILLA],
          turnos: [turno({ hora: "09:15", puesto_id: "silla-1" })],
        }),
      ).puestoId,
    ).toBeNull();
    expect(
      evaluarSlotReserva(ctxPeluqueria({ tipoPuesto: "silla", puestos: [] })),
    ).toEqual({
      disponible: true,
      profesionalId: null,
      puestoId: null,
    });
  });
});

describe("bloqueo por clases grupales (profe)", () => {
  it("una clase activa bloquea la sesión individual en su horario", () => {
    const r = evaluarSlotReserva(
      ctxProfe({ clases: [clase({ hora: "09:00", duracion_min: 60 })] }),
    );
    expect(r.disponible).toBe(false);
    expect(r.motivo).toBe("ocupado");
    // Solape parcial: 09:30 dentro de 09:00-10:00.
    expect(
      evaluarSlotReserva(
        ctxProfe({ hora: "09:30", clases: [clase({ duracion_min: 60 })] }),
      ).disponible,
    ).toBe(false);
    // 10:00 arranca justo cuando termina: no solapa.
    expect(
      evaluarSlotReserva(
        ctxProfe({ hora: "10:00", clases: [clase({ duracion_min: 60 })] }),
      ).disponible,
    ).toBe(true);
  });

  it("bloquea por TODOS los días de la clase (dias_semana y fallback dia_semana)", () => {
    const multi = clase({ dia_semana: 1, dias_semana: [1, 3], hora: "18:00" });
    expect(
      evaluarSlotReserva(
        ctxProfe({ fecha: LUNES, hora: "18:00", clases: [multi] }),
      ).disponible,
    ).toBe(false);
    // Miércoles 2026-09-30 también bloqueado.
    expect(
      evaluarSlotReserva(
        ctxProfe({ fecha: "2026-09-30", hora: "18:00", clases: [multi] }),
      ).disponible,
    ).toBe(false);
    // Martes 2026-09-29 no.
    expect(
      evaluarSlotReserva(
        ctxProfe({
          fecha: "2026-09-29",
          hora: "18:00",
          clases: [multi],
        }),
      ).disponible,
    ).toBe(true);
    // Clase legacy sin dias_semana: usa dia_semana.
    const legado = clase({ dia_semana: 1, dias_semana: null });
    expect(
      evaluarSlotReserva(
        ctxProfe({ fecha: LUNES, hora: "09:00", clases: [legado] }),
      ).disponible,
    ).toBe(false);
  });

  it("una clase inactiva no bloquea", () => {
    expect(
      evaluarSlotReserva(ctxProfe({ clases: [clase({ activo: false })] }))
        .disponible,
    ).toBe(true);
  });

  it("clase con profesional_id null bloquea todo el negocio", () => {
    const profesionales = [{ id: "p1" }, { id: "p2" }];
    expect(
      evaluarSlotReserva(
        ctxProfe({
          profesionales,
          profesionalId: "p2",
          clases: [clase({ profesional_id: null })],
        }),
      ).disponible,
    ).toBe(false);
    expect(
      evaluarSlotReserva(
        ctxProfe({
          profesionales,
          clases: [clase({ profesional_id: null })],
        }),
      ).disponible,
    ).toBe(false);
  });

  it("clase con profesional_id bloquea solo ese recurso", () => {
    const profesionales = [{ id: "p1" }, { id: "p2" }];
    expect(
      evaluarSlotReserva(
        ctxProfe({
          profesionales,
          profesionalId: "p1",
          clases: [clase({ profesional_id: "p1" })],
        }),
      ).disponible,
    ).toBe(false);
    expect(
      evaluarSlotReserva(
        ctxProfe({
          profesionales,
          profesionalId: "p2",
          clases: [clase({ profesional_id: "p1" })],
        }),
      ).disponible,
    ).toBe(true);
    // "me da igual": elige el primer libre (p2).
    const libre = evaluarSlotReserva(
      ctxProfe({
        profesionales,
        clases: [clase({ profesional_id: "p1" })],
      }),
    );
    expect(libre.disponible).toBe(true);
    expect(libre.profesionalId).toBe("p2");
  });

  it("profe sin profesionales (recurso único del negocio) también se bloquea", () => {
    expect(
      evaluarSlotReserva(
        ctxProfe({ clases: [clase({ profesional_id: null })] }),
      ).disponible,
    ).toBe(false);
  });

  it("en peluquería las clases no bloquean (fuente desactivada por config)", () => {
    expect(
      evaluarSlotReserva(ctxPeluqueria({ clases: [clase({ hora: "09:00" })] }))
        .disponible,
    ).toBe(true);
  });

  it("claseBloqueaReserva respeta el recurso y los días", () => {
    const candidato = { hora: "09:30", duracion: 60 };
    expect(
      claseBloqueaReserva(
        clase({ hora: "09:00" }),
        LUNES,
        candidato,
        null,
        false,
      ),
    ).toBe(true);
    expect(
      claseBloqueaReserva(
        clase({ hora: "09:00", profesional_id: "p2" }),
        LUNES,
        candidato,
        "p1",
        true,
      ),
    ).toBe(false);
    expect(
      claseBloqueaReserva(
        clase({ hora: "09:00", profesional_id: "p1" }),
        LUNES,
        candidato,
        "p1",
        true,
      ),
    ).toBe(true);
  });
});

describe("slots y disponibilidad pública (solo hora + libre)", () => {
  it("sin horarios configurados usa la franja histórica 08:00–20:00 cada 30 min", () => {
    const slots = slotsDelDiaReserva(null, LUNES, 60);
    expect(slots[0]).toBe("08:00");
    expect(slots[slots.length - 1]).toBe("19:00");
    expect(slots).not.toContain("19:30");
    expect(slots).not.toContain("20:00");
    // 60 min: 08:00..19:00 cada 30 → 23 slots.
    expect(slots).toHaveLength(23);
  });

  it("duración NULL/ausente usa 60 (paridad servicios.duracion_min nullable)", () => {
    const conNull = slotsDelDiaReserva(null, LUNES, null);
    expect(conNull[0]).toBe("08:00");
    expect(conNull[conNull.length - 1]).toBe("19:00");
    expect(slotsDelDiaReserva(null, LUNES, undefined)).toEqual(conNull);
    expect(
      evaluarSlotReserva(
        ctxPeluqueria({
          duracionMin: null,
          turnos: [turno({ hora: "09:30", duracion: 60 })],
        }),
      ).disponible,
    ).toBe(false);
  });

  it("respeta apertura, cierre, corte y día cerrado", () => {
    const horarios = horariosComo({
      "1": {
        desde: "09:00",
        hasta: "18:00",
        corte: { desde: "12:00", hasta: "13:00" },
      },
    });
    const slots = slotsDelDiaReserva(horarios, LUNES, 60);
    expect(slots).toContain("09:00");
    expect(slots).toContain("11:00");
    expect(slots).not.toContain("11:30"); // termina 12:30, pisa el corte
    expect(slots).not.toContain("12:00");
    expect(slots).not.toContain("12:30");
    expect(slots).toContain("13:00");
    expect(slots).toContain("17:00");
    expect(slots).not.toContain("17:30");
    // Martes cerrado.
    expect(slotsDelDiaReserva(horarios, "2026-09-29", 60)).toEqual([]);
  });

  it("disponibilidadReserva filtra por anticipación de 2 h y marca libre/ocupado", () => {
    const horarios = horariosComo({ "1": { desde: "09:00", hasta: "14:00" } });
    // 2026-09-28 08:00 en Tucumán.
    const ahora = new Date("2026-09-28T11:00:00Z");
    const slots = disponibilidadReserva({
      fecha: LUNES,
      duracionMin: 60,
      tipoPuesto: null,
      config: CONFIG_RESERVAS.peluqueria,
      horarios,
      ahora,
      turnos: [
        turno({
          id: "t-10",
          hora: "10:00",
          duracion: 60,
          profesional_id: null,
        }),
      ],
      clases: [],
      puestos: [],
      profesionales: [],
      profesionalId: null,
    });
    const horas = slots.map((s) => s.hora);
    expect(horas).not.toContain("09:00"); // 1 h: menor a la anticipación mínima
    expect(horas[0]).toBe("10:00");
    expect(slots.find((s) => s.hora === "10:00")?.libre).toBe(false);
    expect(slots.find((s) => s.hora === "11:00")?.libre).toBe(true);
    // Solo expone hora y libre.
    for (const slot of slots) {
      expect(Object.keys(slot).sort()).toEqual(["hora", "libre"]);
    }
  });

  it("disponibilidadReserva con 'me da igual' sigue libre si queda algún profesional", () => {
    const horarios = horariosComo({ "1": { desde: "09:00", hasta: "12:00" } });
    const ahora = new Date("2026-09-28T11:00:00Z"); // 08:00 local
    const slots = disponibilidadReserva({
      fecha: LUNES,
      duracionMin: 60,
      tipoPuesto: null,
      config: CONFIG_RESERVAS.peluqueria,
      horarios,
      ahora,
      turnos: [
        turno({ id: "a", hora: "10:00", profesional_id: "p1" }),
        turno({ id: "b", hora: "10:00", profesional_id: "p2" }),
      ],
      clases: [],
      puestos: [],
      profesionales: [{ id: "p1" }, { id: "p2" }],
      profesionalId: null,
    });
    expect(slots.find((s) => s.hora === "10:00")?.libre).toBe(false);
    expect(slots.find((s) => s.hora === "11:00")?.libre).toBe(true);
  });

  it("profe: la clase grupal aparece ocupada en la disponibilidad", () => {
    const horarios = horariosComo({ "1": { desde: "09:00", hasta: "12:00" } });
    const ahora = new Date("2026-09-28T11:00:00Z"); // 08:00 local
    const slots = disponibilidadReserva({
      fecha: LUNES,
      duracionMin: 60,
      tipoPuesto: null,
      config: CONFIG_RESERVAS.profesor,
      horarios,
      ahora,
      turnos: [],
      clases: [clase({ hora: "10:00", duracion_min: 60 })],
      puestos: [],
      profesionales: [],
      profesionalId: null,
    });
    expect(slots.find((s) => s.hora === "10:00")?.libre).toBe(false);
    expect(slots.find((s) => s.hora === "11:00")?.libre).toBe(true);
  });
});

describe("'Reservas nuevas' (marca online + contador)", () => {
  it("detecta turnos online", () => {
    expect(esTurnoOnline({ origen: "online" })).toBe(true);
    expect(esTurnoOnline({ origen: "manual" })).toBe(false);
    expect(esTurnoOnline({})).toBe(false);
  });

  it("cuenta solo online + confirmado + posteriores a vistasHasta", () => {
    const turnos = [
      {
        origen: "online",
        estado: "confirmado",
        created_at: "2026-12-31T03:05:00Z",
      },
      {
        origen: "online",
        estado: "cancelado",
        created_at: "2026-12-31T03:06:00Z",
      },
      {
        origen: "online",
        estado: "completado",
        created_at: "2026-12-31T03:07:00Z",
      },
      {
        origen: "manual",
        estado: "confirmado",
        created_at: "2026-12-31T03:08:00Z",
      },
      {
        origen: "online",
        estado: "confirmado",
        created_at: "2026-12-31T02:40:00Z",
      },
    ];
    // Visto a las 23:55 del 30/12 en Tucumán (02:55Z del 31/12).
    expect(contarReservasNuevas(turnos, "2026-12-31T02:55:00Z")).toBe(1);
    // Nunca abrió la sección: cuentan todas las online confirmadas.
    expect(contarReservasNuevas(turnos, null)).toBe(2);
    expect(contarReservasNuevas(turnos, undefined)).toBe(2);
  });

  it("created_at inexistente no cuenta como nuevo si hay visto", () => {
    expect(
      contarReservasNuevas(
        [{ origen: "online", estado: "confirmado", created_at: null }],
        "2026-12-31T02:55:00Z",
      ),
    ).toBe(0);
  });
});

describe("mensaje cuando la disponibilidad viene vacía (3 casos)", () => {
  // 2026-12-30 21:30 en Tucumán (UTC ya es 31/12).
  const AHORA = new Date("2026-12-31T00:30:00Z");
  const HOY = "2026-12-30"; // miércoles (día 3)
  // Solo el miércoles (día 3) está abierto.
  const HORARIOS = horariosComo({
    "3": { desde: "09:00", hasta: "18:00" },
  });

  it("caso 1: HOY (Tucumán) con el día abierto → anticipación de 2 h", () => {
    expect(motivoSinHorariosReserva(HOY, HORARIOS, AHORA)).toBe(
      "hoy_anticipacion",
    );
    expect(mensajeSinHorariosReserva("hoy_anticipacion")).toBe(
      "Hoy ya no quedan horarios disponibles. Para que podamos prepararnos, las reservas online se hacen con al menos 2 horas de anticipación. Probá con mañana u otro día.",
    );
  });

  it("caso 1 cerca de la medianoche: 'hoy' es la fecha local de Tucumán", () => {
    // 2026-12-31 23:50 en Tucumán.
    const casiMedianoche = new Date("2027-01-01T02:50:00Z");
    const abiertosJueves = horariosComo({
      "4": { desde: "09:00", hasta: "18:00" },
    });
    expect(
      motivoSinHorariosReserva("2026-12-31", abiertosJueves, casiMedianoche),
    ).toBe("hoy_anticipacion");
    // El día siguiente (ya no es hoy) abierto no usa el mensaje de hoy.
    const abiertosViernes = horariosComo({
      "5": { desde: "09:00", hasta: "18:00" },
    });
    expect(
      motivoSinHorariosReserva("2027-01-01", abiertosViernes, casiMedianoche),
    ).toBe("dia_completo");
  });

  it("caso 2: día cerrado en horarios de atención → no atiende", () => {
    // Jueves 31/12 no está abierto en HORARIOS (solo el miércoles).
    expect(motivoSinHorariosReserva("2026-12-31", HORARIOS, AHORA)).toBe(
      "dia_cerrado",
    );
    // Hoy pero cerrado también es "no atiende".
    const abiertosOtroDia = horariosComo({
      "4": { desde: "09:00", hasta: "18:00" },
    });
    expect(motivoSinHorariosReserva(HOY, abiertosOtroDia, AHORA)).toBe(
      "dia_cerrado",
    );
    expect(mensajeSinHorariosReserva("dia_cerrado")).toBe(
      "Ese día el local no atiende. Elegí otro día.",
    );
  });

  it("caso 3: otro día abierto sin horarios libres → día completo", () => {
    // Miércoles 06/01/2027 abierto, futuro y sin cupos.
    expect(motivoSinHorariosReserva("2027-01-06", HORARIOS, AHORA)).toBe(
      "dia_completo",
    );
    expect(mensajeSinHorariosReserva("dia_completo")).toBe(
      "Ese día ya no quedan horarios libres. Probá con otra fecha.",
    );
  });

  it("sin horarios configurados: hoy → anticipación; futuro → día completo", () => {
    expect(motivoSinHorariosReserva(HOY, null, AHORA)).toBe("hoy_anticipacion");
    expect(motivoSinHorariosReserva("2027-01-06", null, AHORA)).toBe(
      "dia_completo",
    );
  });

  it("el texto no depende del rubro: la función no recibe rubro", () => {
    // Peluquería y profe usan las mismas tres cadenas (misma función pura).
    expect(mensajeSinHorariosReserva("hoy_anticipacion")).toContain(
      "2 horas de anticipación",
    );
    expect(mensajeSinHorariosReserva("dia_cerrado")).toContain(
      "el local no atiende",
    );
    expect(mensajeSinHorariosReserva("dia_completo")).toContain(
      "no quedan horarios libres",
    );
  });
});
