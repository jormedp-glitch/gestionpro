// features/reparaciones/actions/fotos.test.ts
//
// Tests de las Server Actions de fotos de una reparación. Sin DB real ni red:
// se mockean lib/supabase/server (query builder fluido), lib/server/negocio y
// next/cache, igual que el resto de las actions del repo.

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
import { agregarFotoEquipo, eliminarFotoEquipo } from "./fotos";

const NEGOCIO = {
  id: "neg-1",
  nombre: "Taller Test",
  slug: "taller-test",
  rubro: "taller",
  created_at: "2026-01-01T00:00:00Z",
};

const EQUIPO_ID = "equipo-1";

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
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("agregarFotoEquipo", () => {
  it("verifica el equipo, inserta scopeado por negocio y revalida", async () => {
    db.encolar("equipos", { data: { id: EQUIPO_ID }, error: null });
    db.encolar("equipo_fotos", { data: [{ id: "f1" }], error: null });
    db.encolar("equipo_fotos", { data: null, error: null });

    const result = await agregarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        url: "https://cdn.test/a.jpg",
        tipo: "reparado",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("taller-test");

    const consultaEquipo = db.consultas("equipos")[0];
    expect(consultaEquipo.eq).toHaveBeenCalledWith("id", EQUIPO_ID);
    expect(consultaEquipo.eq).toHaveBeenCalledWith("negocio_id", "neg-1");

    const consultasFotos = db.consultas("equipo_fotos");
    expect(consultasFotos[1].insert).toHaveBeenCalledWith({
      negocio_id: "neg-1",
      equipo_id: EQUIPO_ID,
      url: "https://cdn.test/a.jpg",
      tipo: "reparado",
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      `/taller-test/reparaciones/${EQUIPO_ID}`,
    );
  });

  it("rechaza la quinta foto con el mensaje de tope sin insertar", async () => {
    db.encolar("equipos", { data: { id: EQUIPO_ID }, error: null });
    db.encolar("equipo_fotos", {
      data: [{ id: "1" }, { id: "2" }, { id: "3" }, { id: "4" }],
      error: null,
    });

    const result = await agregarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        url: "https://cdn.test/5.jpg",
        tipo: "ingreso",
      }),
    );

    expect(result).toEqual({ ok: false, error: "Máximo 4 fotos por orden." });
    const consultasFotos = db.consultas("equipo_fotos");
    expect(consultasFotos).toHaveLength(1);
    expect(consultasFotos[0].insert).not.toHaveBeenCalled();
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("zod rechaza una URL que no es http(s) sin tocar datos", async () => {
    const result = await agregarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        url: "no-es-url",
        tipo: "ingreso",
      }),
    );

    expect(result.ok).toBe(false);
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("zod rechaza un tipo inválido sin tocar datos", async () => {
    const result = await agregarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        url: "https://cdn.test/a.jpg",
        tipo: "otro",
      }),
    );

    expect(result.ok).toBe(false);
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("si el equipo no es del negocio no inserta nada", async () => {
    db.encolar("equipos", { data: null, error: null });

    const result = await agregarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-ajeno",
        url: "https://cdn.test/a.jpg",
        tipo: "ingreso",
      }),
    );

    expect(result).toEqual({ ok: false, error: "Reparación no encontrada." });
    expect(db.consultas("equipo_fotos")).toHaveLength(0);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("si el insert falla devuelve error amable sin revalidar", async () => {
    db.encolar("equipos", { data: { id: EQUIPO_ID }, error: null });
    db.encolar("equipo_fotos", { data: [], error: null });
    db.encolar("equipo_fotos", { error: errorPostgrest("boom") });

    const result = await agregarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        url: "https://cdn.test/a.jpg",
        tipo: "ingreso",
      }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo guardar la foto.",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

describe("eliminarFotoEquipo", () => {
  it("borra por id scopeado al negocio y revalida el detalle", async () => {
    db.encolar("equipo_fotos", { data: null, error: null });

    const result = await eliminarFotoEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        foto_id: "foto-1",
        equipo_id: EQUIPO_ID,
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("taller-test");
    const consulta = db.consultas("equipo_fotos")[0];
    expect(consulta.delete).toHaveBeenCalled();
    expect(consulta.eq).toHaveBeenCalledWith("id", "foto-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "neg-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      `/taller-test/reparaciones/${EQUIPO_ID}`,
    );
  });

  it("zod rechaza sin foto_id sin tocar datos", async () => {
    const result = await eliminarFotoEquipo(
      { ok: false },
      fd({ slug: "taller-test" }),
    );

    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
