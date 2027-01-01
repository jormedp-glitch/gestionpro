// features/reservas/actions/rate-limit.test.ts
//
// Tests del límite por IP persistente (Ronda 11): extracción de IP confiable,
// clave/ventana/tope por operación, IP desconocida con tope más estricto,
// falla del RPC y mensaje único. Sin DB ni red.

import { createHash } from "node:crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockHeaders, mockRpc, mockCreateClient } = vi.hoisted(() => ({
  mockHeaders: vi.fn(),
  mockRpc: vi.fn(),
  mockCreateClient: vi.fn(),
}));

vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("@supabase/supabase-js", () => ({ createClient: mockCreateClient }));

import {
  IP_DESCONOCIDA,
  ipDelPedido,
  primeraIpValida,
} from "@/lib/server/ip-cliente";
import {
  LIMITES_RESERVA,
  MENSAJE_DEMASIADOS_INTENTOS,
  SAL_RATE_LIMIT_POR_DEFECTO,
  claveLimite,
  consumirLimiteReserva,
  esIpDesconocida,
  huellaIp,
} from "./rate-limit";

const IP = "203.0.113.7";
const SAL_TEST = "sal-de-test";
const HUELLA = createHash("sha256")
  .update(`${SAL_TEST}:${IP}`)
  .digest("hex")
  .slice(0, 16);

function cabeceras(mapa: Record<string, string>) {
  return { get: (nombre: string) => mapa[nombre] ?? null };
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.stubEnv("RATE_LIMIT_SALT", SAL_TEST);
  mockCreateClient.mockReturnValue({ rpc: mockRpc });
  mockRpc.mockResolvedValue({ data: true, error: null });
  mockHeaders.mockResolvedValue(cabeceras({}));
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("ipDelPedido (IP confiable)", () => {
  it("usa x-real-ip cuando es una IP válida", async () => {
    mockHeaders.mockResolvedValue(cabeceras({ "x-real-ip": "203.0.113.7" }));
    await expect(ipDelPedido()).resolves.toBe("203.0.113.7");
  });

  it("si x-real-ip no es válida, usa la primera IP de x-vercel-forwarded-for", async () => {
    mockHeaders.mockResolvedValue(
      cabeceras({
        "x-real-ip": "no-es-ip",
        "x-vercel-forwarded-for": "198.51.100.9, 10.0.0.1",
      }),
    );
    await expect(ipDelPedido()).resolves.toBe("198.51.100.9");
  });

  it("ignora x-forwarded-for (lo controla el cliente)", async () => {
    mockHeaders.mockResolvedValue(
      cabeceras({ "x-forwarded-for": "9.9.9.9, 10.0.0.1" }),
    );
    await expect(ipDelPedido()).resolves.toBe(IP_DESCONOCIDA);
  });

  it("acepta IPv6 por x-real-ip", async () => {
    mockHeaders.mockResolvedValue(cabeceras({ "x-real-ip": "2001:db8::1" }));
    await expect(ipDelPedido()).resolves.toBe("2001:db8::1");
  });

  it("sin cabeceras (o headers() falla) devuelve 'desconocida'", async () => {
    mockHeaders.mockResolvedValue(cabeceras({}));
    await expect(ipDelPedido()).resolves.toBe("desconocida");

    mockHeaders.mockRejectedValue(new Error("fuera de un request"));
    await expect(ipDelPedido()).resolves.toBe("desconocida");
  });

  it("primeraIpValida descarta valores inválidos o vacíos", () => {
    expect(primeraIpValida("  1.2.3.4 , 5.6.7.8")).toBe("1.2.3.4");
    expect(primeraIpValida("no-es-ip")).toBeNull();
    expect(primeraIpValida("")).toBeNull();
    expect(primeraIpValida(null)).toBeNull();
    expect(primeraIpValida(undefined)).toBeNull();
  });
});

describe("LIMITES_RESERVA (constantes)", () => {
  it("tope y ventana por operación", () => {
    expect(LIMITES_RESERVA.crear).toEqual({
      ventanaSeg: 600,
      max: 10,
      maxDesconocida: 3,
    });
    expect(LIMITES_RESERVA.disponibilidad).toEqual({
      ventanaSeg: 60,
      max: 60,
      maxDesconocida: 20,
    });
    expect(LIMITES_RESERVA.cancelar).toEqual({
      ventanaSeg: 600,
      max: 10,
      maxDesconocida: 3,
    });
    expect(LIMITES_RESERVA.turno).toEqual({
      ventanaSeg: 600,
      max: 30,
      maxDesconocida: 10,
    });
    for (const config of Object.values(LIMITES_RESERVA)) {
      expect(config.maxDesconocida).toBeLessThan(config.max);
    }
  });

  it("mensaje único de límite superado", () => {
    expect(MENSAJE_DEMASIADOS_INTENTOS).toBe(
      "Hiciste muchos intentos seguidos. Esperá unos minutos y volvé a probar.",
    );
  });
});

describe("claveLimite / huellaIp / esIpDesconocida", () => {
  it("arma la clave con operación, slug y la huella de la IP (nunca la IP)", () => {
    const clave = claveLimite("crear", "pelu", IP);
    expect(clave).toBe(`reserva:crear:pelu:${HUELLA}`);
    expect(clave).not.toContain(IP);
  });

  it("sin slug (cancelar / pagina del turno) la clave es operación + huella", () => {
    expect(claveLimite("cancelar", null, IP)).toBe(
      `reserva:cancelar:${HUELLA}`,
    );
    expect(claveLimite("turno", null, IP)).toBe(`reserva:turno:${HUELLA}`);
  });

  it("huellaIp: sha256 con sal, truncado a 16 hex, y cambia con la sal", () => {
    expect(huellaIp(IP)).toBe(HUELLA);
    expect(huellaIp(IP)).toHaveLength(16);
    expect(huellaIp(IP)).toMatch(/^[0-9a-f]{16}$/);
    vi.stubEnv("RATE_LIMIT_SALT", "otra-sal");
    expect(huellaIp(IP)).not.toBe(HUELLA);
  });

  it("sin RATE_LIMIT_SALT usa la sal fija del código", () => {
    vi.stubEnv("RATE_LIMIT_SALT", "");
    const esperado = createHash("sha256")
      .update(`${SAL_RATE_LIMIT_POR_DEFECTO}:${IP}`)
      .digest("hex")
      .slice(0, 16);
    expect(huellaIp(IP)).toBe(esperado);
  });

  it("vacía o 'desconocida' se normaliza a la clave 'desconocida'", () => {
    expect(claveLimite("turno", null, "  ")).toBe("reserva:turno:desconocida");
    expect(huellaIp("")).toBe("desconocida");
    expect(esIpDesconocida("")).toBe(true);
    expect(esIpDesconocida("desconocida")).toBe(true);
    expect(esIpDesconocida(IP)).toBe(false);
  });
});

describe("consumirLimiteReserva (RPC rate_limite_consumir)", () => {
  it("llama al RPC con ventana y tope de la operación y permite si devuelve true", async () => {
    const resultado = await consumirLimiteReserva("crear", "pelu", IP);
    expect(resultado).toEqual({ permitido: true });
    expect(mockRpc).toHaveBeenCalledWith("rate_limite_consumir", {
      p_clave: `reserva:crear:pelu:${HUELLA}`,
      p_ventana_seg: 600,
      p_max: 10,
    });
  });

  it("devuelve tope cuando el RPC responde false", async () => {
    mockRpc.mockResolvedValue({ data: false, error: null });
    const resultado = await consumirLimiteReserva("disponibilidad", "pelu", IP);
    expect(resultado).toEqual({ permitido: false, motivo: "tope" });
    expect(mockRpc).toHaveBeenCalledWith("rate_limite_consumir", {
      p_clave: `reserva:disponibilidad:pelu:${HUELLA}`,
      p_ventana_seg: 60,
      p_max: 60,
    });
  });

  it("IP 'desconocida' o vacía usa el tope más estricto", async () => {
    await consumirLimiteReserva("crear", "pelu", "desconocida");
    expect(mockRpc).toHaveBeenLastCalledWith("rate_limite_consumir", {
      p_clave: "reserva:crear:pelu:desconocida",
      p_ventana_seg: 600,
      p_max: 3,
    });

    await consumirLimiteReserva("disponibilidad", "pelu", "");
    expect(mockRpc).toHaveBeenLastCalledWith("rate_limite_consumir", {
      p_clave: "reserva:disponibilidad:pelu:desconocida",
      p_ventana_seg: 60,
      p_max: 20,
    });

    await consumirLimiteReserva("turno", null, "desconocida");
    expect(mockRpc).toHaveBeenLastCalledWith("rate_limite_consumir", {
      p_clave: "reserva:turno:desconocida",
      p_ventana_seg: 600,
      p_max: 10,
    });
  });

  it("si el RPC devuelve error: motivo 'error' y log", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: "rpc caido" },
    });

    const resultado = await consumirLimiteReserva("cancelar", null, IP);

    expect(resultado).toEqual({ permitido: false, motivo: "error" });
    expect(spy).toHaveBeenCalledWith("[rate-limit] rpc:", "rpc caido");
  });

  it("si el RPC tira excepción: motivo 'error' y log", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRpc.mockRejectedValue(new Error("sin red"));

    const resultado = await consumirLimiteReserva("turno", null, IP);

    expect(resultado).toEqual({ permitido: false, motivo: "error" });
    expect(spy).toHaveBeenCalledWith("[rate-limit]", expect.any(Error));
  });
});
