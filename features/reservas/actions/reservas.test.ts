// features/reservas/actions/reservas.test.ts
//
// Tests de las Server Actions públicas de reservas online (Ronda 10 + Ronda
// 11): validación, honeypot, límite de intentos por IP (RPC persistente
// `rate_limite_consumir`), llamadas a los RPC (crear_reserva_online /
// disponibilidad_reservas / cancelar_reserva_online) con el cliente
// service-role y mapeo de motivos a mensajes. Sin DB ni red.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockRpcReserva,
  mockRpcLimite,
  mockCreateClient,
  mockHeaders,
  mockRequireNegocio,
  mockGuardarConfigNegocio,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockRpcReserva: vi.fn(),
  mockRpcLimite: vi.fn(),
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
import { MENSAJE_DEMASIADOS_INTENTOS, huellaIp } from "./rate-limit";
import {
  MENSAJE_TURNSTILE,
  reiniciarAvisoTurnstileParaTests,
} from "@/lib/server/turnstile";

const SERVICIO_ID = "11111111-1111-4111-8111-111111111111";
const PROFESIONAL_ID = "22222222-2222-4222-8222-222222222222";
const TOKEN = "33333333-3333-4333-8333-333333333333";
const IP = "203.0.113.7";
const HUELLA_IP = huellaIp(IP);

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
  // Turnstile desactivado por defecto en los tests (se activa por test).
  vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "");
  vi.stubEnv("TURNSTILE_SECRET_KEY", "");
  vi.spyOn(console, "warn").mockImplementation(() => {});
  // Un solo cliente service-role que enruta por nombre de RPC.
  mockCreateClient.mockReturnValue({
    rpc: (nombre: string, args?: Record<string, unknown>) =>
      nombre === "rate_limite_consumir"
        ? mockRpcLimite(args)
        : mockRpcReserva(nombre, args),
  });
  mockRpcLimite.mockResolvedValue({ data: true, error: null });
  mockRpcReserva.mockResolvedValue({ data: null, error: null });
  mockHeaders.mockResolvedValue({
    get: (nombre: string) => (nombre === "x-real-ip" ? "203.0.113.7" : null),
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
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("crearReserva (público, RPC service-role)", () => {
  it("crea la reserva con nombre y teléfono normalizados y devuelve el token", async () => {
    mockRpcReserva.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });

    const resultado = await crearReserva({ ok: false }, formValido());

    expect(resultado).toEqual({ ok: true, token: TOKEN });
    expect(mockRpcLimite).toHaveBeenCalledWith({
      p_clave: `reserva:crear:pelu:${HUELLA_IP}`,
      p_ventana_seg: 600,
      p_max: 10,
    });
    expect(mockRpcReserva).toHaveBeenCalledWith("crear_reserva_online", {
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
    mockRpcReserva.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });
    await crearReserva(
      { ok: false },
      formValido({ profesional_id: PROFESIONAL_ID }),
    );
    expect(mockRpcReserva.mock.calls[0][1].p_profesional_id).toBe(
      PROFESIONAL_ID,
    );
  });

  it("traduce 'ocupado' al mensaje pedido", async () => {
    mockRpcReserva.mockResolvedValue({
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
    mockRpcReserva.mockResolvedValue({
      data: { ok: false, motivo: "demasiadas" },
      error: null,
    });
    expect((await crearReserva({ ok: false }, formValido())).error).toBe(
      "Probá de nuevo en un rato.",
    );

    mockRpcReserva.mockResolvedValue({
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
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("rechaza nombre demasiado corto sin llamar al RPC", async () => {
    const resultado = await crearReserva(
      { ok: false },
      formValido({ cliente_nombre: "A" }),
    );
    expect(resultado.ok).toBe(false);
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("honeypot lleno = bot: no llama al RPC", async () => {
    const resultado = await crearReserva(
      { ok: false },
      formValido({ website: "http://spam" }),
    );
    expect(resultado.ok).toBe(false);
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("error del RPC → mensaje genérico", async () => {
    mockRpcReserva.mockResolvedValue({
      data: null,
      error: { message: "boom" },
    });
    const resultado = await crearReserva({ ok: false }, formValido());
    expect(resultado.ok).toBe(false);
    expect(resultado.error).toBe(
      "No se pudo completar la reserva. Probá de nuevo.",
    );
  });

  it("límite por IP superado: mensaje único y no llama al RPC de reserva", async () => {
    mockRpcLimite.mockResolvedValue({ data: false, error: null });

    const resultado = await crearReserva({ ok: false }, formValido());

    expect(resultado).toEqual({
      ok: false,
      motivo: "demasiadas",
      error: MENSAJE_DEMASIADOS_INTENTOS,
    });
    expect(MENSAJE_DEMASIADOS_INTENTOS).toBe(
      "Hiciste muchos intentos seguidos. Esperá unos minutos y volvé a probar.",
    );
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("falla del RPC de límite: rechaza (fail-closed) con mensaje amable", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mockRpcLimite.mockResolvedValue({
      data: null,
      error: { message: "rpc caido" },
    });

    const resultado = await crearReserva({ ok: false }, formValido());

    expect(resultado).toEqual({
      ok: false,
      error: "No se pudo completar la reserva. Probá de nuevo.",
    });
    expect(mockRpcReserva).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalled();
  });

  it("sin IP válida usa la clave 'desconocida' con tope más estricto", async () => {
    mockHeaders.mockResolvedValue({
      get: (nombre: string) =>
        nombre === "x-forwarded-for" ? "9.9.9.9" : null,
    });
    mockRpcReserva.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });

    await crearReserva({ ok: false }, formValido());

    // x-forwarded-for no se confía: la IP queda desconocida y el tope baja a 3.
    expect(mockRpcLimite).toHaveBeenCalledWith({
      p_clave: "reserva:crear:pelu:desconocida",
      p_ventana_seg: 600,
      p_max: 3,
    });
  });
});

describe("crearReserva — teléfono bloqueado (Ronda 12)", () => {
  it("traduce 'bloqueado' al mensaje genérico sin revelar el bloqueo", async () => {
    mockRpcReserva.mockResolvedValue({
      data: { ok: false, motivo: "bloqueado" },
      error: null,
    });
    const resultado = await crearReserva({ ok: false }, formValido());
    expect(resultado).toEqual({
      ok: false,
      motivo: "bloqueado",
      error: "No pudimos tomar esa reserva. Escribile al negocio por WhatsApp.",
    });
  });
});

describe("crearReserva — Turnstile (Ronda 12)", () => {
  function activarTurnstile() {
    vi.stubEnv("NEXT_PUBLIC_TURNSTILE_SITE_KEY", "site-key-test");
    vi.stubEnv("TURNSTILE_SECRET_KEY", "secret-key-test");
  }

  function respuestaSiteverify(cuerpo: unknown, ok = true) {
    return {
      ok,
      status: ok ? 200 : 500,
      json: async () => cuerpo,
    } as unknown as Response;
  }

  it("modo desactivado (sin claves): no llama a Cloudflare y crea la reserva", async () => {
    reiniciarAvisoTurnstileParaTests();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    mockRpcReserva.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });

    const resultado = await crearReserva(
      { ok: false },
      formValido({ turnstile_token: "lo-que-sea" }),
    );

    expect(resultado).toEqual({ ok: true, token: TOKEN });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(console.warn).toHaveBeenCalledWith(
      expect.stringContaining("Modo desactivado"),
    );
  });

  it("activo + verificación exitosa: envía token y remoteip a siteverify", async () => {
    activarTurnstile();
    const fetchMock = vi
      .fn()
      .mockResolvedValue(respuestaSiteverify({ success: true }));
    vi.stubGlobal("fetch", fetchMock);
    mockRpcReserva.mockResolvedValue({
      data: { ok: true, acceso_token: TOKEN },
      error: null,
    });

    const resultado = await crearReserva(
      { ok: false },
      formValido({ turnstile_token: "token-ok" }),
    );

    expect(resultado).toEqual({ ok: true, token: TOKEN });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(
      "https://challenges.cloudflare.com/turnstile/v0/siteverify",
    );
    expect(init.method).toBe("POST");
    const cuerpo = JSON.parse(String(init.body)) as Record<string, string>;
    expect(cuerpo).toEqual({
      secret: "secret-key-test",
      response: "token-ok",
      remoteip: IP,
    });
    expect(mockRpcReserva).toHaveBeenCalled();
  });

  it("activo + verificación rechazada: mensaje único y no reserva", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    activarTurnstile();
    const fetchMock = vi.fn().mockResolvedValue(
      respuestaSiteverify({
        success: false,
        "error-codes": ["invalid-input-response"],
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const resultado = await crearReserva(
      { ok: false },
      formValido({ turnstile_token: "token-malo" }),
    );

    expect(resultado).toEqual({
      ok: false,
      motivo: "verificacion",
      error: MENSAJE_TURNSTILE,
    });
    expect(MENSAJE_TURNSTILE).toBe(
      "No pudimos verificar que sos una persona. Recargá la página y probá de nuevo.",
    );
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("activo + token ausente: rechaza sin llamar a Cloudflare ni al RPC", async () => {
    activarTurnstile();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const resultado = await crearReserva({ ok: false }, formValido());

    expect(resultado).toEqual({
      ok: false,
      motivo: "verificacion",
      error: MENSAJE_TURNSTILE,
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("activo + error de red en siteverify: rechaza con el mensaje único", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    activarTurnstile();
    const fetchMock = vi.fn().mockRejectedValue(new Error("sin red"));
    vi.stubGlobal("fetch", fetchMock);

    const resultado = await crearReserva(
      { ok: false },
      formValido({ turnstile_token: "token-ok" }),
    );

    expect(resultado).toEqual({
      ok: false,
      motivo: "verificacion",
      error: MENSAJE_TURNSTILE,
    });
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });
});

describe("obtenerDisponibilidad", () => {
  it("devuelve solo hora + libre y sanea la respuesta", async () => {
    mockRpcReserva.mockResolvedValue({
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
    expect(mockRpcLimite).toHaveBeenCalledWith({
      p_clave: `reserva:disponibilidad:pelu:${HUELLA_IP}`,
      p_ventana_seg: 60,
      p_max: 60,
    });
    expect(mockRpcReserva).toHaveBeenCalledWith("disponibilidad_reservas", {
      p_slug: "pelu",
      p_servicio_id: SERVICIO_ID,
      p_fecha: "2026-12-30",
      p_profesional_id: null,
    });
  });

  it("mapea un motivo de rechazo (reservas apagadas)", async () => {
    mockRpcReserva.mockResolvedValue({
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

  it("límite por IP superado: mensaje único y no consulta disponibilidad", async () => {
    mockRpcLimite.mockResolvedValue({ data: false, error: null });
    const resultado = await obtenerDisponibilidad({
      slug: "pelu",
      servicio_id: SERVICIO_ID,
      fecha: "2026-12-30",
    });
    expect(resultado).toEqual({
      ok: false,
      motivo: "demasiadas",
      error: MENSAJE_DEMASIADOS_INTENTOS,
    });
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("falla del RPC de límite: deja pasar (fail-open) y registra el error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRpcLimite.mockResolvedValue({
      data: null,
      error: { message: "rpc caido" },
    });
    mockRpcReserva.mockResolvedValue({
      data: { ok: true, horarios: [{ hora: "09:00", libre: true }] },
      error: null,
    });

    const resultado = await obtenerDisponibilidad({
      slug: "pelu",
      servicio_id: SERVICIO_ID,
      fecha: "2026-12-30",
    });

    expect(resultado).toEqual({
      ok: true,
      horarios: [{ hora: "09:00", libre: true }],
    });
    expect(spy).toHaveBeenCalled();
  });
});

describe("cancelarReservaPublica ('Tu turno')", () => {
  it("cancela con token válido y revalida", async () => {
    mockRpcReserva.mockResolvedValue({ data: { ok: true }, error: null });
    const resultado = await cancelarReservaPublica(
      { ok: false },
      fd({ slug: "pelu", token: TOKEN }),
    );
    expect(resultado).toEqual({ ok: true });
    expect(mockRpcLimite).toHaveBeenCalledWith({
      p_clave: `reserva:cancelar:${HUELLA_IP}`,
      p_ventana_seg: 600,
      p_max: 10,
    });
    expect(mockRpcReserva).toHaveBeenCalledWith("cancelar_reserva_online", {
      p_token: TOKEN,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith(`/pelu/turno/${TOKEN}`);
  });

  it("muy tarde (< 3 h) → mensaje específico", async () => {
    mockRpcReserva.mockResolvedValue({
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
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("límite por IP superado: mensaje único y no llama al RPC", async () => {
    mockRpcLimite.mockResolvedValue({ data: false, error: null });
    const resultado = await cancelarReservaPublica(
      { ok: false },
      fd({ slug: "pelu", token: TOKEN }),
    );
    expect(resultado).toEqual({
      ok: false,
      motivo: "demasiadas",
      error: MENSAJE_DEMASIADOS_INTENTOS,
    });
    expect(mockRpcReserva).not.toHaveBeenCalled();
  });

  it("falla del RPC de límite: deja pasar (fail-open) y registra el error", async () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    mockRpcLimite.mockResolvedValue({
      data: null,
      error: { message: "rpc caido" },
    });
    mockRpcReserva.mockResolvedValue({ data: { ok: true }, error: null });

    const resultado = await cancelarReservaPublica(
      { ok: false },
      fd({ slug: "pelu", token: TOKEN }),
    );

    expect(resultado).toEqual({ ok: true });
    expect(mockRpcReserva).toHaveBeenCalledWith("cancelar_reserva_online", {
      p_token: TOKEN,
    });
    expect(spy).toHaveBeenCalled();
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
