// features/reservas/actions/bloqueados.test.ts
//
// Tests de las Server Actions de la Ronda 12: bloquear/desbloquear teléfonos
// y anulación en lote. Sin DB real ni red: se mockea lib/supabase/server
// (query builder fluido, ver lib/testing/supabase-query-mock),
// lib/server/negocio y next/cache. Se verifica el scope por `negocio_id`
// (aislamiento entre negocios) y que el bloqueo + anulación de futuros toque
// solo los turnos futuros no cancelados de ese teléfono en ese negocio.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom, mockRequireNegocio, mockRevalidatePath } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRequireNegocio: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));

vi.mock("@/lib/server/negocio", () => ({
  requireNegocio: mockRequireNegocio,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

import {
  errorPostgrest,
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import {
  anularTurnosSeleccionados,
  bloquearTelefono,
  desbloquearTelefono,
} from "./bloqueados";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Pelu Test",
  slug: "pelu-test",
  rubro: "peluqueria",
  created_at: "2026-01-01T00:00:00Z",
};

const ID_A = "11111111-1111-4111-8111-111111111111";
const ID_B = "22222222-2222-4222-8222-222222222222";

function fd(entries: Record<string, string | string[]>): FormData {
  const form = new FormData();
  for (const [clave, valor] of Object.entries(entries)) {
    if (Array.isArray(valor)) {
      for (const item of valor) form.append(clave, item);
    } else {
      form.set(clave, valor);
    }
  }
  return form;
}

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  // "Hoy" fijo en Argentina: 2026-09-25 (mediodía UTC = 09:00 AR).
  vi.useFakeTimers({ now: new Date("2026-09-25T12:00:00.000Z") });
  db = prepararMockSupabase(mockFrom);
  mockRequireNegocio.mockResolvedValue(NEGOCIO);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("bloquearTelefono", () => {
  it("bloquea el teléfono normalizado (10 dígitos) en el negocio y no toca turnos si no se pide", async () => {
    db.encolar("telefonos_bloqueados", { data: null, error: null });

    const resultado = await bloquearTelefono(
      { ok: false },
      fd({ slug: "pelu-test", telefono: "381 15 5123456" }),
    );

    expect(resultado).toEqual({ ok: true, anulados: 0 });
    const consulta = db.consultas("telefonos_bloqueados")[0];
    expect(consulta.upsert).toHaveBeenCalledWith(
      { negocio_id: "negocio-1", telefono: "3815123456", motivo: null },
      { onConflict: "negocio_id,telefono", ignoreDuplicates: true },
    );
    expect(db.consultas("turnos")).toHaveLength(0);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelu-test");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelu-test/configuracion");
  });

  it("bloqueo + anular futuros: anula solo los futuros no cancelados de ese teléfono en ese negocio", async () => {
    db.encolar("telefonos_bloqueados", { data: null, error: null });
    db.encolar("turnos", {
      data: [
        // Futuro, confirmado, mismo teléfono (guardado con 54): se anula.
        {
          id: ID_A,
          fecha: "2026-09-28",
          estado: "confirmado",
          telefono: "543815123456",
        },
        // Cancelado: no se toca.
        {
          id: ID_B,
          fecha: "2026-09-28",
          estado: "cancelado",
          telefono: "543815123456",
        },
        // Otro teléfono: no se toca.
        {
          id: "t-otro",
          fecha: "2026-09-28",
          estado: "confirmado",
          telefono: "541155551234",
        },
        // Pasado: no se toca.
        {
          id: "t-pasado",
          fecha: "2026-09-20",
          estado: "confirmado",
          telefono: "543815123456",
        },
        // Hoy (futuro según fecha >= hoy) con formato sin 54: se anula.
        {
          id: "t-hoy",
          fecha: "2026-09-25",
          estado: "confirmado",
          telefono: "3815123456",
        },
      ],
      error: null,
    });
    db.encolar("turnos", {
      data: [{ id: ID_A }, { id: "t-hoy" }],
      error: null,
    });

    const resultado = await bloquearTelefono(
      { ok: false },
      fd({
        slug: "pelu-test",
        telefono: "3815123456",
        anular_futuros: "1",
      }),
    );

    expect(resultado).toEqual({ ok: true, anulados: 2 });
    const consultas = db.consultas("turnos");
    expect(consultas[0].eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(consultas[0].gte).toHaveBeenCalledWith("fecha", "2026-09-25");
    expect(consultas[1].update).toHaveBeenCalledWith({
      estado: "cancelado",
    });
    expect(consultas[1].in).toHaveBeenCalledWith("id", [ID_A, "t-hoy"]);
    expect(consultas[1].eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("si falla el bloqueo devuelve error y no intenta anular", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.encolar("telefonos_bloqueados", {
      data: null,
      error: errorPostgrest("boom"),
    });

    const resultado = await bloquearTelefono(
      { ok: false },
      fd({
        slug: "pelu-test",
        telefono: "3815123456",
        anular_futuros: "1",
      }),
    );

    expect(resultado).toEqual({
      ok: false,
      error: "No se pudo bloquear el teléfono.",
    });
    expect(db.consultas("turnos")).toHaveLength(0);
  });

  it("teléfono inválido: error sin tocar la base", async () => {
    const resultado = await bloquearTelefono(
      { ok: false },
      fd({ slug: "pelu-test", telefono: "123" }),
    );
    expect(resultado).toEqual({
      ok: false,
      error: "El teléfono no es válido.",
    });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(db.consultas("telefonos_bloqueados")).toHaveLength(0);
  });
});

describe("anularTurnosSeleccionados", () => {
  it("anula en lote los turnos seleccionados del negocio actual", async () => {
    db.encolar("turnos", {
      data: [{ id: ID_A }, { id: ID_B }],
      error: null,
    });

    const resultado = await anularTurnosSeleccionados(
      { ok: false },
      fd({ slug: "pelu-test", turno_ids: [ID_A, ID_B] }),
    );

    expect(resultado).toEqual({ ok: true, anulados: 2 });
    const consulta = db.consultas("turnos")[0];
    expect(consulta.update).toHaveBeenCalledWith({ estado: "cancelado" });
    expect(consulta.in).toHaveBeenCalledWith("id", [ID_A, ID_B]);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelu-test");
  });

  it("aislamiento: el update siempre filtra por negocio_id (ids ajenos no se alcanzan)", async () => {
    // La base solo devuelve las filas que el filtro por negocio_id deja pasar.
    db.encolar("turnos", { data: [{ id: ID_A }], error: null });

    const resultado = await anularTurnosSeleccionados(
      { ok: false },
      fd({ slug: "pelu-test", turno_ids: [ID_A, ID_B] }),
    );

    expect(resultado).toEqual({ ok: true, anulados: 1 });
    const consulta = db.consultas("turnos")[0];
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(consulta.in).toHaveBeenCalledWith("id", [ID_A, ID_B]);
  });

  it("sin selección o con ids inválidos: error de validación sin tocar la base", async () => {
    const vacio = await anularTurnosSeleccionados(
      { ok: false },
      fd({ slug: "pelu-test" }),
    );
    expect(vacio).toEqual({ ok: false, error: "Elegí al menos un turno." });

    const invalido = await anularTurnosSeleccionados(
      { ok: false },
      fd({ slug: "pelu-test", turno_ids: ["no-es-uuid"] }),
    );
    expect(invalido).toEqual({ ok: false, error: "Elegí al menos un turno." });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(db.consultas("turnos")).toHaveLength(0);
  });

  it("si el update falla devuelve error", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    db.encolar("turnos", {
      data: null,
      error: errorPostgrest("boom"),
    });

    const resultado = await anularTurnosSeleccionados(
      { ok: false },
      fd({ slug: "pelu-test", turno_ids: [ID_A] }),
    );

    expect(resultado).toEqual({
      ok: false,
      error: "No se pudieron anular los turnos.",
    });
  });
});

describe("desbloquearTelefono", () => {
  it("borra solo el bloqueo del negocio actual (filtra por id y negocio_id)", async () => {
    db.encolar("telefonos_bloqueados", { data: null, error: null });

    const resultado = await desbloquearTelefono(
      { ok: false },
      fd({ slug: "pelu-test", id: ID_A }),
    );

    expect(resultado).toEqual({ ok: true });
    const consulta = db.consultas("telefonos_bloqueados")[0];
    expect(consulta.delete).toHaveBeenCalled();
    expect(consulta.eq).toHaveBeenCalledWith("id", ID_A);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelu-test/configuracion");
  });

  it("id inválido: error de validación sin tocar la base", async () => {
    const resultado = await desbloquearTelefono(
      { ok: false },
      fd({ slug: "pelu-test", id: "no-es-uuid" }),
    );
    expect(resultado).toEqual({ ok: false, error: "Datos inválidos." });
    expect(db.consultas("telefonos_bloqueados")).toHaveLength(0);
  });
});
