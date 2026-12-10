// features/gym/actions/congelamiento.test.ts
//
// Tests de las Server Actions de congelamiento (Fase 4). Sin DB real ni red:
// se mockean lib/supabase/server (query builder fluido, ver
// lib/testing/supabase-query-mock) y lib/server/negocio; revalidatePath con
// next/cache. El tiempo se congela para que "hoy" sea determinista.

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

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
import { congelarCuota, descongelarCuota } from "./congelamiento";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Gym Test",
  slug: "gym-test",
  rubro: "gimnasio",
  created_at: "2026-01-01T00:00:00Z",
};

/** FormData con las entradas dadas (helper del patrón del repo). */
function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-09-25T12:00:00.000Z") });
  db = prepararMockSupabase(mockFrom);
  mockRequireNegocio.mockResolvedValue(NEGOCIO);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("congelarCuota", () => {
  it("marca congelado_desde = hoy, scopeado al negocio, y revalida", async () => {
    db.encolar("gym_alumnos", {
      data: { congelado_desde: null },
      error: null,
    });
    db.encolar("gym_alumnos", { data: null, error: null });

    const result = await congelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-1" }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("gym-test");
    const actualizar = db.consultas("gym_alumnos")[1];
    expect(actualizar.update).toHaveBeenCalledWith({
      congelado_desde: "2026-09-25",
    });
    expect(actualizar.eq).toHaveBeenCalledWith("cliente_id", "cliente-1");
    expect(actualizar.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test/gestion");
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      "/gym-test/gym/alumnos/cliente-1",
    );
  });

  it("si ya está congelada no vuelve a escribir", async () => {
    db.encolar("gym_alumnos", {
      data: { congelado_desde: "2026-09-01" },
      error: null,
    });

    const result = await congelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-1" }),
    );

    expect(result).toEqual({
      ok: false,
      error: "La cuota ya está congelada.",
    });
    expect(db.consultas("gym_alumnos")).toHaveLength(1);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("alumno inexistente → no encontrado", async () => {
    db.encolar("gym_alumnos", { data: null, error: null });

    const result = await congelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-ajeno" }),
    );

    expect(result).toEqual({ ok: false, error: "No se encontró el alumno." });
  });

  it("validación zod: sin cliente_id no toca datos", async () => {
    const result = await congelarCuota({ ok: false }, fd({ slug: "gym-test" }));

    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("descongelarCuota", () => {
  it("suma los días congelados al vence, limpia el estado y registra el historial", async () => {
    db.encolar("gym_alumnos", {
      data: { congelado_desde: "2026-09-01" },
      error: null,
    });
    db.encolar("clientes", { data: { vence: "2026-10-01" }, error: null });
    db.encolar("gym_alumnos", { data: null, error: null });
    db.encolar("clientes", { data: null, error: null });
    db.encolar("cuota_congelamientos", { data: null, error: null });

    const result = await descongelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-1" }),
    );

    expect(result).toEqual({ ok: true });

    // 24 días entre 2026-09-01 y 2026-09-25 → 2026-10-01 + 24 = 2026-10-25.
    const vence = db.consultas("clientes")[1];
    expect(vence.update).toHaveBeenCalledWith({ vence: "2026-10-25" });
    expect(vence.eq).toHaveBeenCalledWith("id", "cliente-1");
    expect(vence.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");

    const clear = db.consultas("gym_alumnos")[1];
    expect(clear.update).toHaveBeenCalledWith({ congelado_desde: null });
    expect(clear.eq).toHaveBeenCalledWith("cliente_id", "cliente-1");
    expect(clear.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");

    expect(db.consultas("cuota_congelamientos")[0].insert).toHaveBeenCalledWith(
      {
        negocio_id: "negocio-1",
        alumno_id: "cliente-1",
        desde: "2026-09-01",
        hasta: "2026-09-25",
        dias: 24,
      },
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test/gestion");
  });

  it("sin vence no actualiza el cliente pero sí registra el historial", async () => {
    db.encolar("gym_alumnos", {
      data: { congelado_desde: "2026-09-20" },
      error: null,
    });
    db.encolar("clientes", { data: { vence: null }, error: null });
    db.encolar("gym_alumnos", { data: null, error: null });
    db.encolar("cuota_congelamientos", { data: null, error: null });

    const result = await descongelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-1" }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("clientes")).toHaveLength(1); // solo el select
    expect(db.consultas("cuota_congelamientos")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({ dias: 5 }),
    );
  });

  it("si no está congelada no consulta el cliente ni escribe", async () => {
    db.encolar("gym_alumnos", {
      data: { congelado_desde: null },
      error: null,
    });

    const result = await descongelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-1" }),
    );

    expect(result).toEqual({
      ok: false,
      error: "La cuota no está congelada.",
    });
    expect(db.consultas("clientes")).toHaveLength(0);
    expect(db.consultas("cuota_congelamientos")).toHaveLength(0);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("si falla el update del vence, restaura el estado congelado", async () => {
    db.encolar("gym_alumnos", {
      data: { congelado_desde: "2026-09-01" },
      error: null,
    });
    db.encolar("clientes", { data: { vence: "2026-10-01" }, error: null });
    db.encolar("gym_alumnos", { data: null, error: null });
    db.encolar("clientes", {
      data: null,
      error: errorPostgrest("boom vence"),
    });
    db.encolar("gym_alumnos", { data: null, error: null });

    const result = await descongelarCuota(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cliente-1" }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo descongelar la cuota.",
    });
    // gym_alumnos: select, clear (null), restore (desde).
    const restore = db.consultas("gym_alumnos")[2];
    expect(restore.update).toHaveBeenCalledWith({
      congelado_desde: "2026-09-01",
    });
    expect(db.consultas("cuota_congelamientos")).toHaveLength(0);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});
