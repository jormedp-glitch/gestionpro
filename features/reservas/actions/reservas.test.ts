// features/reservas/actions/reservas.test.ts
//
// Tests de las Server Actions públicas de reservas online (Ronda 10):
// validación, honeypot, límite de intentos por IP, llamadas a los RPC
// (crear_reserva_online / disponibilidad_reservas / cancelar_reserva_online)
// con el cliente service-role y mapeo de motivos a mensajes. Sin DB ni red.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRpc,
  mockCreateClient,
  mockHeaders,
  mockRequireNegocio,
  mockGuardarConfigNegocio,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockRpc: vi.fn(),
  mockCreateClient: vi.fn(),
  mockHeaders: vi.fn(),
  mockRequireNegocio: vi.fn(),
  mockGuardarConfigNegocio: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mockCreateClient }));
vi.mock("next/headers", () => ({ headers: mockHeaders }));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));
vi.mock("@/lib/server/negocio", () => ({
  requireNegocio: mockRequireNegocio,
}));
vi.mock("@/lib/server/negocio-config", () => ({
  guardarConfigNegocio: mockGuardarConfigNegocio,
}));

import {
  cancelarReservaPublica,
  crearReserva,
  marcarReservasVistas,
  obtenerDisponibilidad,
} from "./reservas";
import {
  permitirIntentoReserva,
  reiniciarIntentosReservaParaTests,
} from "./rate-limit";

const SERVICIO_ID = "11111111-1111-4111-8111-111111111111";
const PROFESIONAL_ID = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";

function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

function formValido(over: Record<string, string> = {}): FormData {
  return fd({
    slug: "pelu",
    servicio_id: SERVICIO_ID,
    fecha: "2026-12-30",
    hora: "10:00",
    profesional_id: "",
    cliente_nombre: "  Ana  ",
    telefono: "381 15 5123456",
    website: "",
    ...over,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  reiniciarIntentosReservaParaTests();
  mockCreateClient.mockReturnValue({ rpc: mockRpc });
  mockHeaders.mockResolvedValue({
    get: (nombre: string) =>
      nombre === "x-forwarded-for" ? "1.2.3.4, 5.6.7.8" : null,
  });
  mockRequireNegocio.mockResolvedValue({
    id: "neg-1",
    nombre: "Pelu Test",
    slug: "pelu",
    rubro: "peluqueria",
  });
  mockGuardarConfigNegocio.mockResolvedValue({ ok: true });
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("crearReserva (público, RPC service-role)", () => {
  it("crea la reserva con nombre y teléfono normalizados y devuelve el token", async () => {
    mockRpc.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });

    const resultado = await crearReserva({ ok: false }, formValido());

    expect(resultado).toEqual({ ok: true, token: TOKEN });
    expect(mockRpc).toHaveBeenCalledWith("crear_reserva_online", {
      p_slug: "pelu",
      p_servicio_id: SERVICIO_ID,
      p_fecha: "2026-12-30",
      p_hora: "10:00",
      p_profesional_id: null,
      p_cliente_nombre: "Ana",
      p_telefono: "543815123456",
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelu");
  });

  it("pasa el profesional elegido cuando viene", async () => {
    mockRpc.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });
    await crearReserva(
      { ok: false },
      formValido({ profesional_id: PROFESIONAL_ID }),
    );
    expect(mockRpc.mock.calls[0][1].p_profesional_id).toBe(PROFESIONAL_ID);
  });

  it("traduce 'ocupado' al mensaje pedido", async () => {
    mockRpc.mockResolvedValue({
      data: { ok: false, motivo: "ocupado" },
      error: null,
    });
    const resultado = await crearReserva({ ok: false }, formValido());
    expect(resultado).toEqual({
      ok: false,
      motivo: "ocupado",
      error: "Ese horario se acaba de ocupar, elegí otro.",
    });
  });

  it("traduce 'demasiadas' y 'apagada'", async () => {
    mockRpc.mockResolvedValue({
      data: { ok: false, motivo: "demasiadas" },
      error: null,
    });
    expect((await crearReserva({ ok: false }, formValido())).error).toBe(
      "Probá de nuevo en un rato.",
    );

    reiniciarIntentosReservaParaTests();
    mockRpc.mockResolvedValue({
      data: { ok: false, motivo: "apagada" },
      error: null,
    });
    expect((await crearReserva({ ok: false }, formValido())).error).toBe(
      "Este negocio todavía no recibe reservas online.",
    );
  });

  it("rechaza teléfono inválido sin llamar al RPC", async () => {
    const resultado = await crearReserva(
      { ok: false },
      formValido({ telefono: "12345" }),
    );
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toContain("Revisá el nombre y el teléfono");
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("rechaza nombre demasiado corto sin llamar al RPC", async () => {
    const resultado = await crearReserva(
      { ok: false },
      formValido({ cliente_nombre: "A" }),
    );
    expect(resultado.ok).toBe(false);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("honeypot lleno = bot: no llama al RPC", async () => {
    const resultado = await crearReserva(
      { ok: false },
      formValido({ website: "http://spam" }),
    );
    expect(resultado.ok).toBe(false);
    expect(mockRpc).not.toHaveBeenCalled();
  });

  it("error del RPC → mensaje genérico", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: "boom" },
    });
    const resultado = await crearReserva({ ok: false }, formValido());
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toBe(
      "No se pudo completar la reserva. Probá de nuevo.",
    );
  });

  it("límite de intentos por IP: al superar el máximo responde 'demasiadas'", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: { message: "boom" },
    });
    for (let i = 0; i < 10; i++) {
      await crearReserva({ ok: false }, formValido());
    }
    const bloqueado = await crearReserva({ ok: false }, formValido());
    expect(bloqueado.motivo).toBe("demasiadas");
    expect(mockRpc).toHaveBeenCalledTimes(10);
  });
});

describe("obtenerDisponibilidad", () => {
  it("devuelve solo hora + libre y sanea la respuesta", async () => {
    mockRpc.mockResolvedValue({
      data: {
        ok: true,
        horarios: [
          { hora: "09:00", libre: true },
          { hora: "09:30", libre: false },
          { raro: 1 },
        ],
      },
      error: null,
    });

    const resultado = await obtenerDisponibilidad({
      slug: "pelu",
      servicio_id: SERVICIO_ID,
      fecha: "2026-12-30",
      profesional_id: undefined,
    });

    expect(resultado).toEqual({
      ok: true,
      horarios: [
        { hora: "09:00", libre: true },
        { hora: "09:30", libre: false },
      ],
    });
    expect(mockRpc).toHaveBeenCalledWith("disponibilidad_reservas", {
      p_slug: "pelu",
      p_servicio_id: SERVICIO_ID,
      p_fecha: "2026-12-30",
      p_profesional_id: null,
    });
  });

  it("mapea un motivo de rechazo (reservas apagadas)", async () => {
    mockRpc.mockResolvedValue({
      data: { ok: false, motivo: "apagada" },
      error: null,
    });
    const resultado = await obtenerDisponibilidad({
      slug: "pelu",
      servicio_id: SERVICIO_ID,
      fecha: "2026-12-30",
    });
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toBe(
      "Este negocio todavía no recibe reservas online.",
    );
  });
});

describe("cancelarReservaPublica ('Tu turno')", () => {
  it("cancela con token válido y revalida", async () => {
    mockRpc.mockResolvedValue({ data: { ok: true }, error: null });
    const resultado = await cancelarReservaPublica(
      { ok: false },
      fd({ slug: "pelu", token: TOKEN }),
    );
    expect(resultado).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenCalledWith("cancelar_reserva_online", {
      p_token: TOKEN,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/pelu/turno/${TOKEN}`);
  });

  it("muy tarde (< 3 h) → mensaje específico", async () => {
    mockRpc.mockResolvedValue({
      data: { ok: false, motivo: "muy_tarde" },
      error: null,
    });
    const resultado = await cancelarReservaPublica(
      { ok: false },
      fd({ slug: "pelu", token: TOKEN }),
    );
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toContain("3 horas");
  });

  it("token con formato inválido no llama al RPC", async () => {
    const resultado = await cancelarReservaPublica(
      { ok: false },
      fd({ slug: "pelu", token: "no-es-uuid" }),
    );
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toBe("Este link de turno ya no está disponible.");
    expect(mockRpc).not.toHaveBeenCalled();
  });
});

describe("marcarReservasVistas (privada)", () => {
  it("guarda un ISO en reservas_vistas_hasta y revalida", async () => {
    const resultado = await marcarReservasVistas("pelu");
    expect(resultado).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("pelu");
    const [, patch] = mockGuardarConfigNegocio.mock.calls[0];
    expect(patch.reservas_vistas_hasta).toMatch(
      /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/,
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelu");
  });
});

describe("permitirIntentoReserva (ventana deslizante)", () => {
  it("permite 10 intentos por 10 minutos y vuelve a permitir pasado el tiempo", () => {
    const base = 1_000_000;
    for (let i = 0; i < 10; i++) {
      expect(permitirIntentoReserva("k", base + i)).toBe(true);
    }
    expect(permitirIntentoReserva("k", base + 11)).toBe(false);
    expect(permitirIntentoReserva("k", base + 10 * 60 * 1000 + 1)).toBe(true);
  });
});
