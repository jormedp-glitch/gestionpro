// features/config/actions/config.test.ts
//
// Tests de las Server Actions de configuración: guardarConfig y
// guardarHorarios MERGEAN sobre `negocios.config` sin borrar las demás claves
// (WhatsApp, alias, titular, logo, portada, color, dirección, horarios).
// Sin DB real ni red: se mockean @supabase/supabase-js (service-role),
// server-only, los guards y next/cache.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockFrom,
  mockCreateClient,
  mockRequireNegocio,
  mockRequireOwner,
  mockRevalidatePath,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockCreateClient: vi.fn(),
  mockRequireNegocio: vi.fn(),
  mockRequireOwner: vi.fn(),
  mockRevalidatePath: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mockCreateClient }));
vi.mock("@/lib/server/negocio", () => ({
  requireNegocio: mockRequireNegocio,
}));
vi.mock("@/lib/auth/dal", () => ({ requireOwner: mockRequireOwner }));
vi.mock("next/cache", () => ({ revalidatePath: mockRevalidatePath }));

import {
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import type { Horarios } from "@/lib/domain/horarios";
import {
  guardarConfig,
  guardarHorarios,
  guardarReservasOnline,
} from "./config";

const HORARIOS: Horarios = {
  dias: {
    "0": { abierto: false },
    "1": { abierto: true, desde: "09:00", hasta: "19:00" },
    "2": { abierto: true, desde: "09:00", hasta: "19:00" },
    "3": { abierto: true, desde: "09:00", hasta: "19:00" },
    "4": { abierto: true, desde: "09:00", hasta: "19:00" },
    "5": { abierto: true, desde: "09:00", hasta: "19:00" },
    "6": { abierto: true, desde: "09:00", hasta: "13:00" },
  },
};

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateClient.mockReturnValue({ from: mockFrom });
  db = prepararMockSupabase(mockFrom);
  mockRequireNegocio.mockResolvedValue({
    id: "neg-1",
    nombre: "Pelusa",
    slug: "pelusa",
    rubro: "peluqueria",
    created_at: "2026-01-01T00:00:00Z",
  });
  mockRequireOwner.mockResolvedValue({ id: "user-1" });
});

afterEach(() => {
  vi.restoreAllMocks();
});

function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

describe("guardarConfig · merge con horarios", () => {
  it("guardar la config pública no borra los horarios existentes", async () => {
    db.encolar("negocios", {
      data: { config: { whatsapp: "viejo", horarios: HORARIOS } },
      error: null,
    });
    db.encolar("negocios", { data: null, error: null }); // update

    const result = await guardarConfig(
      { ok: false },
      fd({
        slug: "pelusa",
        whatsapp: "11 5555-1234",
        alias: "pelusa.mp",
        titular: "Ana Pérez",
        logoUrl: "https://cdn.test/logo.png",
        color: "#A78BFA",
        direccion: "San Martín 123",
        portadaUrl: "https://cdn.test/portada.jpg",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireOwner).toHaveBeenCalledWith("neg-1");
    const payload = db.consultas("negocios")[1].update.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(payload.config.whatsapp).toBe("11 5555-1234");
    expect(payload.config.horarios).toEqual(HORARIOS);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelusa/configuracion");
  });
});

describe("guardarHorarios · merge con el resto de la config", () => {
  it("guarda los horarios sin borrar WhatsApp, alias, titular, logo, portada, color ni dirección", async () => {
    const existente = {
      whatsapp: "11 5555-1234",
      alias: "pelusa.mp",
      titular: "Ana Pérez",
      logoUrl: "https://cdn.test/logo.png",
      color: "#a78bfa",
      direccion: "San Martín 123",
      portadaUrl: "https://cdn.test/portada.jpg",
    };
    db.encolar("negocios", { data: { config: existente }, error: null });
    db.encolar("negocios", { data: null, error: null }); // update

    const result = await guardarHorarios(
      { ok: false },
      fd({ slug: "pelusa", horarios: JSON.stringify(HORARIOS) }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireOwner).toHaveBeenCalledWith("neg-1");
    const payload = db.consultas("negocios")[1].update.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(payload.config).toEqual({ ...existente, horarios: HORARIOS });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelusa/configuracion");
  });

  it("rechaza horarios inválidos (desde >= hasta) sin tocar la base", async () => {
    const invalidos = {
      dias: {
        ...HORARIOS.dias,
        "1": { abierto: true, desde: "19:00", hasta: "09:00" },
      },
    };

    const result = await guardarHorarios(
      { ok: false },
      fd({ slug: "pelusa", horarios: JSON.stringify(invalidos) }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(db.consultas("negocios")).toHaveLength(0);
  });
});

describe("guardarReservasOnline — interruptor con booleano real", () => {
  function actualizaciones() {
    return db
      .consultas("negocios")
      .filter((consulta) => consulta.update.mock.calls.length > 0);
  }

  it("enciende con horarios y al menos un servicio activo → guarda true booleano", async () => {
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS } },
      error: null,
    });
    db.encolar("servicios", { data: [{ id: "s1" }], error: null });
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS } },
      error: null,
    });
    db.encolar("negocios", { data: null, error: null }); // update

    const result = await guardarReservasOnline(
      { ok: false },
      fd({ slug: "pelusa", activar: "1" }),
    );

    expect(result).toEqual({ ok: true });
    const updates = actualizaciones();
    expect(updates).toHaveLength(1);
    const payload = updates[0].update.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(payload.config.reservas_online).toBe(true);
    expect(typeof payload.config.reservas_online).toBe("boolean");
    expect(payload.config.horarios).toEqual(HORARIOS);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelusa/configuracion");
  });

  it("no enciende sin horarios configurados y explica el motivo", async () => {
    db.encolar("negocios", { data: { config: {} }, error: null });
    db.encolar("servicios", { data: [{ id: "s1" }], error: null });

    const result = await guardarReservasOnline(
      { ok: false },
      fd({ slug: "pelusa", activar: "1" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/horarios/i);
    expect(actualizaciones()).toHaveLength(0);
  });

  it("no enciende sin servicios activos y explica el motivo", async () => {
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS } },
      error: null,
    });
    db.encolar("servicios", { data: [], error: null });

    const result = await guardarReservasOnline(
      { ok: false },
      fd({ slug: "pelusa", activar: "1" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/servicio/i);
    expect(actualizaciones()).toHaveLength(0);
  });

  it("taller no puede encender (rubro no habilitado)", async () => {
    mockRequireNegocio.mockResolvedValueOnce({
      id: "neg-1",
      nombre: "Taller",
      slug: "pelusa",
      rubro: "servicio_tecnico",
    });
    const result = await guardarReservasOnline(
      { ok: false },
      fd({ slug: "pelusa", activar: "1" }),
    );
    expect(result.ok).toBe(false);
    expect(result.error).toMatch(/peluquería y profe/i);
    expect(db.consultas("negocios")).toHaveLength(0);
  });

  it("apagar guarda false booleano sin pedir horarios ni servicios", async () => {
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS, reservas_online: true } },
      error: null,
    });
    db.encolar("negocios", { data: null, error: null }); // update

    const result = await guardarReservasOnline(
      { ok: false },
      fd({ slug: "pelusa", activar: "0" }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("servicios")).toHaveLength(0);
    const updates = actualizaciones();
    const payload = updates[0].update.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(payload.config.reservas_online).toBe(false);
    expect(payload.config.horarios).toEqual(HORARIOS);
  });
});
