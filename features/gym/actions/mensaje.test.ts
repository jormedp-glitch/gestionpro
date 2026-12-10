// features/gym/actions/mensaje.test.ts
//
// Tests del Server Action del video-mensaje del profe. Sin DB real ni red: se
// mockean lib/supabase/server, lib/server/negocio y next/cache.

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
import { guardarMensajeVideo } from "./mensaje";

const NEGOCIO = {
  id: "neg-1",
  nombre: "Gym Test",
  slug: "gym-test",
  rubro: "gimnasio",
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

describe("guardarMensajeVideo", () => {
  it("guarda la URL scopeada al negocio y revalida gestión + ficha", async () => {
    db.encolar("gym_alumnos", { data: null, error: null });

    const result = await guardarMensajeVideo(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cli-1",
        mensaje_video_url: "https://cdn.test/mensaje.mp4",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("gym-test");
    const consulta = db.consultas("gym_alumnos")[0];
    expect(consulta.update).toHaveBeenCalledWith({
      mensaje_video_url: "https://cdn.test/mensaje.mp4",
    });
    expect(consulta.eq).toHaveBeenCalledWith("cliente_id", "cli-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "neg-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test/gestion");
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      "/gym-test/gym/alumnos/cli-1",
    );
  });

  it('con "" guarda null (borra el mensaje)', async () => {
    db.encolar("gym_alumnos", { data: null, error: null });

    const result = await guardarMensajeVideo(
      { ok: false },
      fd({ slug: "gym-test", cliente_id: "cli-1", mensaje_video_url: "  " }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("gym_alumnos")[0].update).toHaveBeenCalledWith({
      mensaje_video_url: null,
    });
  });

  it("rechaza una URL que no es http(s) sin tocar datos", async () => {
    const result = await guardarMensajeVideo(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cli-1",
        mensaje_video_url: "no-es-url",
      }),
    );

    expect(result.ok).toBe(false);
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("si el update falla devuelve error amable sin revalidar", async () => {
    db.encolar("gym_alumnos", { error: errorPostgrest("boom") });

    const result = await guardarMensajeVideo(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cli-1",
        mensaje_video_url: "https://cdn.test/mensaje.mp4",
      }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo guardar el mensaje.",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});
