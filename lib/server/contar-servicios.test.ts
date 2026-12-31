// lib/server/contar-servicios.test.ts
//
// Regresión del bug de configuración: una peluquería con 2 servicios activos
// y el flag `reservas_online: true` debe habilitar el interruptor. El conteo
// lo hace `contarServiciosActivos` con service-role (mismo origen que la
// action), y un error de query se propaga en vez de convertirse en 0.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockFrom, mockCreateClient } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockCreateClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mockCreateClient }));

import {
  errorPostgrest,
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import type { Horarios } from "@/lib/domain/horarios";
import {
  puedeActivarReservasOnline,
  reservasOnlineActivas,
  rubroUsaServicios,
} from "@/lib/domain/reservas";
import { contarServiciosActivos } from "./negocio-config";

const HORARIOS: Horarios = {
  dias: {
    "0": { abierto: false },
    "1": { abierto: true, desde: "09:00", hasta: "18:00" },
    "2": { abierto: true, desde: "09:00", hasta: "18:00" },
    "3": { abierto: true, desde: "09:00", hasta: "18:00" },
    "4": { abierto: true, desde: "09:00", hasta: "18:00" },
    "5": { abierto: true, desde: "09:00", hasta: "18:00" },
    "6": { abierto: true, desde: "09:00", hasta: "13:00" },
  },
};

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateClient.mockReturnValue({ from: mockFrom });
  db = prepararMockSupabase(mockFrom);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("contarServiciosActivos (service-role)", () => {
  it("cuenta las filas activas del negocio (peluquería con 2 servicios)", async () => {
    db.encolar("servicios", {
      data: [{ id: "s1" }, { id: "s2" }],
      error: null,
    });

    const cantidad = await contarServiciosActivos("neg-pelu");

    expect(cantidad).toBe(2);
    const consulta = db.consultas("servicios")[0];
    expect(consulta.select).toHaveBeenCalledWith("id");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "neg-pelu");
    expect(consulta.eq).toHaveBeenCalledWith("activo", true);
  });

  it("peluquería con 2 servicios activos + flag boolean true => se puede activar", async () => {
    db.encolar("servicios", {
      data: [{ id: "s1" }, { id: "s2" }],
      error: null,
    });

    const serviciosActivos = await contarServiciosActivos("neg-pelu");
    const habilitacion = puedeActivarReservasOnline({
      rubro: "peluqueria",
      horarios: HORARIOS,
      serviciosActivos,
    });

    expect(habilitacion).toEqual({ ok: true });
    expect(reservasOnlineActivas({ reservas_online: true })).toBe(true);
    expect(rubroUsaServicios("peluqueria")).toBe(true);
  });

  it("un error de permisos de la query LANZA (no devuelve 0 silencioso)", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    db.encolar("servicios", {
      data: null,
      error: errorPostgrest("permission denied for table servicios", "42501"),
    });

    await expect(contarServiciosActivos("neg-pelu")).rejects.toThrow(
      /servicios/i,
    );
    expect(spy).toHaveBeenCalled();
  });
});
