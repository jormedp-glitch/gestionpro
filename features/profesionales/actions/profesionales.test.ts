// features/profesionales/actions/profesionales.test.ts
//
// Tests de las Server Actions del equipo del negocio. Sin DB real ni red: se
// mockean lib/supabase/server (query builder fluido), lib/server/negocio,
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
import {
  actualizarProfesional,
  alternarActivoProfesional,
  crearProfesional,
} from "./profesionales";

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

describe("crearProfesional", () => {
  it("inserta scopeado al negocio, activo por defecto y revalida", async () => {
    db.encolar("profesionales", { data: null, error: null });

    const result = await crearProfesional(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "Ana Pérez", foto_url: "" }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("pelo-test");
    expect(mockRequireOwner).toHaveBeenCalledWith("negocio-1");
    expect(db.consultas("profesionales")[0].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      nombre: "Ana Pérez",
      activo: true,
      foto_url: null,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/configuracion");
  });

  it("guarda la foto cuando es una URL http(s)", async () => {
    db.encolar("profesionales", { data: null, error: null });

    await crearProfesional(
      { ok: false },
      fd({
        slug: "pelo-test",
        nombre: "Ana",
        foto_url: "https://cdn.example.com/ana.jpg",
      }),
    );

    expect(db.consultas("profesionales")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({ foto_url: "https://cdn.example.com/ana.jpg" }),
    );
  });

  it("zod rechaza nombre vacío sin tocar datos ni exigir owner", async () => {
    const result = await crearProfesional(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "   " }),
    );

    expect(result).toEqual({ ok: false, error: "Completá el nombre" });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockRequireOwner).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("si el insert falla devuelve error amable sin revalidar", async () => {
    db.encolar("profesionales", { error: errorPostgrest("boom") });

    const result = await crearProfesional(
      { ok: false },
      fd({ slug: "pelo-test", nombre: "Ana" }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo agregar al equipo.",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

describe("actualizarProfesional / alternarActivoProfesional", () => {
  it("actualiza nombre y foto por id y negocio", async () => {
    db.encolar("profesionales", { data: null, error: null });

    const result = await actualizarProfesional(
      { ok: false },
      fd({
        slug: "pelo-test",
        id: ID,
        nombre: "Ana Gómez",
        foto_url: "",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireOwner).toHaveBeenCalledWith("negocio-1");
    const consulta = db.consultas("profesionales")[0];
    expect(consulta.update).toHaveBeenCalledWith({
      nombre: "Ana Gómez",
      foto_url: null,
    });
    expect(consulta.eq).toHaveBeenCalledWith("id", ID);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/configuracion");
  });

  it("alterna el activo por id y negocio", async () => {
    db.encolar("profesionales", { data: null, error: null });

    const result = await alternarActivoProfesional(
      { ok: false },
      fd({ slug: "pelo-test", id: ID, activo: "false" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("profesionales")[0];
    expect(consulta.update).toHaveBeenCalledWith({ activo: false });
    expect(consulta.eq).toHaveBeenCalledWith("id", ID);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/configuracion");
  });

  it("id inválido no toca datos ni exige owner", async () => {
    const result = await alternarActivoProfesional(
      { ok: false },
      fd({ slug: "pelo-test", id: "no-es-uuid", activo: "true" }),
    );

    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockRequireOwner).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
