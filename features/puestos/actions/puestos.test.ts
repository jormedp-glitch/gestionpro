// features/puestos/actions/puestos.test.ts
//
// Tests de las Server Actions de puestos. Sin DB real ni red: se mockean
// lib/supabase/server (query builder fluido), lib/server/negocio,
// lib/auth/dal y next/cache, igual que el resto de las actions del repo.

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const { mockFrom, mockRequireNegocio, mockRequireOwner, mockRevalidatePath } =
  vi.hoisted(() => ({
    mockFrom: vi.fn(),
    mockRequireNegocio: vi.fn(),
    mockRequireOwner: vi.fn(),
    mockRevalidatePath: vi.fn(),
  }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));

vi.mock("@/lib/server/negocio", () => ({
  requireNegocio: mockRequireNegocio,
}));

vi.mock("@/lib/auth/dal", () => ({
  requireOwner: mockRequireOwner,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

import {
  errorPostgrest,
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import { actualizarPuesto, alternarActivoPuesto, crearPuesto } from "./puestos";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Peluquería Test",
  slug: "pelo-test",
  rubro: "peluqueria",
  created_at: "2026-01-01T00:00:00Z",
};

const ID = "b3087001-8239-4d11-9440-6c9016a84297";

function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  db = prepararMockSupabase(mockFrom);
  mockRequireNegocio.mockResolvedValue(NEGOCIO);
  mockRequireOwner.mockResolvedValue({ id: "user-1" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("crearPuesto", () => {
  it("inserta scopeado al negocio, activo por defecto y revalida", async () => {
    db.encolar("puestos", { data: null, error: null });

    const result = await crearPuesto(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "Silla 1", tipo: "silla" }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("pelo-test");
    expect(mockRequireOwner).toHaveBeenCalledWith("negocio-1");
    expect(db.consultas("puestos")[0].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      nombre: "Silla 1",
      tipo: "silla",
      activo: true,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/configuracion");
  });

  it("zod rechaza nombre vacío sin tocar datos ni exigir owner", async () => {
    const result = await crearPuesto(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "   ", tipo: "silla" }),
    );

    expect(result).toEqual({ ok: false, error: "Completá el nombre" });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockRequireOwner).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("zod rechaza un tipo inválido sin tocar datos", async () => {
    const result = await crearPuesto(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "Silla 1", tipo: "camilla" }),
    );

    expect(result.ok).toBe(false);
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("si el insert falla devuelve error amable sin revalidar", async () => {
    db.encolar("puestos", { error: errorPostgrest("boom") });

    const result = await crearPuesto(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "Silla 1", tipo: "silla" }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo agregar el puesto.",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

describe("actualizarPuesto / alternarActivoPuesto", () => {
  it("actualiza nombre y tipo por id y negocio", async () => {
    db.encolar("puestos", { data: null, error: null });

    const result = await actualizarPuesto(
      { ok: false },
      fd({
        slug: "pelo-test",
        id: ID,
        nombre: "Lavatorio 1",
        tipo: "lavatorio",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireOwner).toHaveBeenCalledWith("negocio-1");
    const consulta = db.consultas("puestos")[0];
    expect(consulta.update).toHaveBeenCalledWith({
      nombre: "Lavatorio 1",
      tipo: "lavatorio",
    });
    expect(consulta.eq).toHaveBeenCalledWith("id", ID);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/configuracion");
  });

  it("alterna el activo por id y negocio", async () => {
    db.encolar("puestos", { data: null, error: null });

    const result = await alternarActivoPuesto(
      { ok: false },
      fd({ slug: "pelo-test", id: ID, activo: "false" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("puestos")[0];
    expect(consulta.update).toHaveBeenCalledWith({ activo: false });
    expect(consulta.eq).toHaveBeenCalledWith("id", ID);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/configuracion");
  });

  it("id inválido no toca datos ni exige owner", async () => {
    const result = await alternarActivoPuesto(
      { ok: false },
      fd({ slug: "pelo-test", id: "no-es-uuid", activo: "true" }),
    );

    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockRequireOwner).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
