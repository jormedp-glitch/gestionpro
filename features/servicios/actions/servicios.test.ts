// features/servicios/actions/servicios.test.ts
//
// Tests de las Server Actions del catálogo de servicios. Sin DB real ni red:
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
import {
  actualizarServicio,
  crearServicio,
  eliminarServicio,
} from "./servicios";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Peluquería Test",
  slug: "pelo-test",
  rubro: "peluqueria",
  created_at: "2026-01-01T00:00:00Z",
};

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

describe("crearServicio", () => {
  it("inserta el servicio scopeado al negocio y revalida", async () => {
    db.encolar("servicios", { data: null, error: null });

    const result = await crearServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        nombre: "Corte",
        precio: "12000.50",
        duracion_min: "30",
        activo: "on",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("pelo-test");
    expect(db.consultas("servicios")[0].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      nombre: "Corte",
      precio: 12000.5,
      duracion_min: 30,
      activo: true,
      puesto_tipo: null,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/gestion");
  });

  it("activo=false (hidden) crea el servicio inactivo", async () => {
    db.encolar("servicios", { data: null, error: null });

    await crearServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        nombre: "Color",
        precio: "30000",
        duracion_min: "90",
        activo: "false",
      }),
    );

    expect(db.consultas("servicios")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({ activo: false }),
    );
  });

  it("persiste el puesto_tipo del servicio", async () => {
    db.encolar("servicios", { data: null, error: null });

    await crearServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        nombre: "Color",
        precio: "30000",
        duracion_min: "90",
        activo: "on",
        puesto_tipo: "lavatorio",
      }),
    );

    expect(db.consultas("servicios")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({ puesto_tipo: "lavatorio" }),
    );
  });

  it("puesto_tipo vacío se guarda como null", async () => {
    db.encolar("servicios", { data: null, error: null });

    await crearServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        nombre: "Corte",
        precio: "1000",
        duracion_min: "30",
        activo: "on",
        puesto_tipo: "",
      }),
    );

    expect(db.consultas("servicios")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({ puesto_tipo: null }),
    );
  });

  it("rechaza nombre vacío / precio negativo / duración 0 sin tocar datos", async () => {
    for (const datos of [
      { nombre: "" },
      { precio: "-1" },
      { duracion_min: "0" },
    ]) {
      const result = await crearServicio(
        { ok: false },
        fd({
          slug: "pelo-test",
          nombre: "Corte",
          precio: "1000",
          duracion_min: "30",
          ...datos,
        }),
      );
      expect(result.ok).toBe(false);
    }
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("si el insert falla devuelve error", async () => {
    db.encolar("servicios", { error: errorPostgrest("boom") });

    const result = await crearServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        nombre: "Corte",
        precio: "1000",
        duracion_min: "30",
      }),
    );

    expect(result.ok).toBe(false);
  });
});

describe("actualizarServicio / eliminarServicio", () => {
  it("actualiza por id y negocio", async () => {
    db.encolar("servicios", { data: null, error: null });

    const result = await actualizarServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        servicio_id: "b3087001-8239-4d11-9440-6c9016a84297",
        nombre: "Corte premium",
        precio: "15000",
        duracion_min: "40",
        activo: "false",
      }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("servicios")[0];
    expect(consulta.update).toHaveBeenCalledWith({
      nombre: "Corte premium",
      precio: 15000,
      duracion_min: 40,
      activo: false,
      puesto_tipo: null,
    });
    expect(consulta.eq).toHaveBeenCalledWith(
      "id",
      "b3087001-8239-4d11-9440-6c9016a84297",
    );
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("actualiza el puesto_tipo por id y negocio", async () => {
    db.encolar("servicios", { data: null, error: null });

    const result = await actualizarServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        servicio_id: "b3087001-8239-4d11-9440-6c9016a84297",
        nombre: "Corte",
        precio: "12000",
        duracion_min: "30",
        activo: "on",
        puesto_tipo: "silla",
      }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("servicios")[0];
    expect(consulta.update).toHaveBeenCalledWith(
      expect.objectContaining({ puesto_tipo: "silla" }),
    );
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("elimina por id y negocio", async () => {
    db.encolar("servicios", { data: null, error: null });

    const result = await eliminarServicio(
      { ok: false },
      fd({
        slug: "pelo-test",
        servicio_id: "b3087001-8239-4d11-9440-6c9016a84297",
      }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("servicios")[0];
    expect(consulta.delete).toHaveBeenCalled();
    expect(consulta.eq).toHaveBeenCalledWith(
      "id",
      "b3087001-8239-4d11-9440-6c9016a84297",
    );
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("id inválido no toca datos", async () => {
    const result = await eliminarServicio(
      { ok: false },
      fd({ slug: "pelo-test", servicio_id: "no-es-uuid" }),
    );
    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
