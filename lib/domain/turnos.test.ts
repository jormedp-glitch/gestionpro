// lib/domain/turnos.test.ts
//
// Tests del prefill de turno desde la reparación (#180): el turno del taller
// se agenda desde el equipo, así que cliente/teléfono salen del join y
// servicio/notas describen el retiro/entrega y el número de orden.

import { describe, expect, it } from "vitest";
import {
  esCancelableEnSerie,
  esTurnoPasado,
  fechaConChoque,
  minutosDeHora,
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
