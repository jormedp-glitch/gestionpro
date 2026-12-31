// features/servicios/data/servicios.test.ts
//
// Lectura del catálogo: el query se scopea por negocio y ordena por orden/nombre.
// Ronda 10: un error de query se propaga (no se convierte en [] silencioso).

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const { mockFrom } = vi.hoisted(() => ({ mockFrom: vi.fn() }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));

import {
  errorPostgrest,
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import { getServiciosDeNegocio } from "./servicios";

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  db = prepararMockSupabase(mockFrom);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getServiciosDeNegocio", () => {
  it("devuelve los servicios del negocio en el orden de la consulta", async () => {
    db.encolar("servicios", {
      data: [
        {
          id: "s1",
          negocio_id: "negocio-1",
          nombre: "Corte",
          precio: 12000,
          duracion_min: 30,
          activo: true,
          orden: 1,
          created_at: "2026-01-01T00:00:00Z",
        },
      ],
      error: null,
    });

    const servicios = await getServiciosDeNegocio("negocio-1");

    expect(servicios).toHaveLength(1);
    expect(servicios[0].nombre).toBe("Corte");
    const consulta = db.consultas("servicios")[0];
    expect(consulta.select).toHaveBeenCalledWith("*");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(consulta.order).toHaveBeenCalledWith("orden");
    expect(consulta.order).toHaveBeenCalledWith("nombre");
  });

  it("sin filas devuelve []", async () => {
    db.encolar("servicios", { data: null, error: null });
    await expect(getServiciosDeNegocio("negocio-1")).resolves.toEqual([]);
  });

  it("propaga el error de query (permission denied) en vez de devolver []", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    db.encolar("servicios", {
      data: null,
      error: errorPostgrest("permission denied for table servicios", "42501"),
    });

    await expect(getServiciosDeNegocio("negocio-1")).rejects.toThrow(
      /servicios/i,
    );
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});
