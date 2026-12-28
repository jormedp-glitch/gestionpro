// features/media/actions/subida.test.ts
//
// Tests del Server Action que prepara una subida. Sin red ni Storage real:
// se mockean lib/server/negocio (membresía) y lib/server/media (firma + URL
// pública). El Server Action es una función async; se llama directo.

import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockRequireNegocio, mockFirmar, mockUrlPublica } = vi.hoisted(() => ({
  mockRequireNegocio: vi.fn(),
  mockFirmar: vi.fn(),
  mockUrlPublica: vi.fn(),
}));

vi.mock("@/lib/server/negocio", () => ({
  requireNegocio: mockRequireNegocio,
}));

vi.mock("@/lib/server/media", () => ({
  firmarSubidaMedia: mockFirmar,
  urlPublicaMedia: mockUrlPublica,
}));

import { crearUrlSubida } from "./subida";

const NEGOCIO = {
  id: "2f1c6a54-9a4e-4c2b-8a11-111111111111",
  nombre: "Gimnasio Test",
  slug: "gym-test",
  rubro: "gimnasio",
  created_at: "2026-01-01T00:00:00Z",
};

function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequireNegocio.mockResolvedValue(NEGOCIO);
  mockFirmar.mockImplementation(async (path: string) => ({
    token: "token-firmado",
    path,
  }));
  mockUrlPublica.mockImplementation(
    (path: string) => `https://cdn.test/negocio-media/${path}`,
  );
});

describe("crearUrlSubida", () => {
  it("firma una imagen válida con path dentro del negocio", async () => {
    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "imagen",
        mime: "image/jpeg",
        bytes: String(1024 * 1024),
      }),
    );

    expect(mockRequireNegocio).toHaveBeenCalledWith("gym-test");
    expect(result.ok).toBe(true);
    if (!result.ok) return;

    expect(result.path).toMatch(
      new RegExp(`^${NEGOCIO.id}/[0-9a-f-]{36}\\.jpg$`),
    );
    expect(result.token).toBe("token-firmado");
    expect(result.urlPublica).toBe(
      `https://cdn.test/negocio-media/${result.path}`,
    );
    expect(mockFirmar).toHaveBeenCalledWith(result.path);
  });

  it("rechaza un MIME no permitido sin firmar", async () => {
    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "imagen",
        mime: "application/pdf",
        bytes: String(1024),
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Formato de imagen");
    expect(mockRequireNegocio).toHaveBeenCalledWith("gym-test");
    expect(mockFirmar).not.toHaveBeenCalled();
  });

  it("rechaza una categoría inválida sin firmar", async () => {
    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "audio",
        mime: "audio/mpeg",
        bytes: String(1024),
      }),
    );

    expect(result.ok).toBe(false);
    expect(mockFirmar).not.toHaveBeenCalled();
  });

  it("rechaza video WebM (solo se permite MP4) sin firmar", async () => {
    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "video",
        mime: "video/webm",
        bytes: String(1024),
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Usá MP4 o MOV");
    expect(mockFirmar).not.toHaveBeenCalled();
  });

  it("firma un video MOV (iPhone) válido", async () => {
    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "video",
        mime: "video/quicktime",
        bytes: String(2 * 1024 * 1024),
      }),
    );

    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.path).toMatch(
      new RegExp(`^${NEGOCIO.id}/[0-9a-f-]{36}\\.mov$`),
    );
  });

  it("rechaza video de más de 20 MB sin firmar", async () => {
    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "video",
        mime: "video/mp4",
        bytes: String(20 * 1024 * 1024 + 1),
      }),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("20 MB");
    expect(mockFirmar).not.toHaveBeenCalled();
  });

  it("sin slug no pide membresía ni firma", async () => {
    const result = await crearUrlSubida(
      null,
      fd({ slug: "  ", categoria: "imagen", mime: "image/png", bytes: "100" }),
    );

    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFirmar).not.toHaveBeenCalled();
  });

  it("si la firma falla devuelve error amable", async () => {
    mockFirmar.mockResolvedValue(null);

    const result = await crearUrlSubida(
      null,
      fd({
        slug: "gym-test",
        categoria: "video",
        mime: "video/mp4",
        bytes: String(2 * 1024 * 1024),
      }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo preparar la subida. Probá de nuevo.",
    });
  });
});
