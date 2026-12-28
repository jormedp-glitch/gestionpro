// lib/domain/media.test.ts
//
// Reglas puras de media: MIME permitidos, límites por categoría, extensión,
// ruta del objeto y lado reducido para comprimir imágenes.

import { describe, expect, it } from "vitest";
import {
  LIMITE_IMAGEN_MB,
  LIMITE_VIDEO_MB,
  LIMITE_VIDEO_SEG,
  calcularLadoReducido,
  esMimeImagen,
  esMimeVideo,
  extensionDesdeMime,
  rutaMedia,
  validarDuracionVideo,
  validarMedia,
} from "./media";

const MB = 1024 * 1024;

describe("esMimeImagen / esMimeVideo", () => {
  it("acepta los MIME permitidos de cada categoría", () => {
    expect(esMimeImagen("image/jpeg")).toBe(true);
    expect(esMimeImagen("image/png")).toBe(true);
    expect(esMimeImagen("image/webp")).toBe(true);
    expect(esMimeVideo("video/mp4")).toBe(true);
    expect(esMimeVideo("video/quicktime")).toBe(true);
  });

  it("rechaza MIME de otra categoría o no permitidos", () => {
    expect(esMimeImagen("video/mp4")).toBe(false);
    expect(esMimeVideo("image/png")).toBe(false);
    expect(esMimeImagen("application/pdf")).toBe(false);
    expect(esMimeVideo("video/webm")).toBe(false);
  });

  it("normaliza mayúsculas y espacios", () => {
    expect(esMimeImagen("  IMAGE/JPEG ")).toBe(true);
    expect(esMimeVideo("VIDEO/MP4")).toBe(true);
    expect(esMimeVideo("VIDEO/QUICKTIME")).toBe(true);
  });
});

describe("extensionDesdeMime", () => {
  it("mapea cada MIME permitido a su extensión", () => {
    expect(extensionDesdeMime("image/jpeg")).toBe("jpg");
    expect(extensionDesdeMime("image/png")).toBe("png");
    expect(extensionDesdeMime("image/webp")).toBe("webp");
    expect(extensionDesdeMime("video/mp4")).toBe("mp4");
    expect(extensionDesdeMime("video/quicktime")).toBe("mov");
  });

  it("devuelve null para MIME no soportado", () => {
    expect(extensionDesdeMime("application/pdf")).toBeNull();
    expect(extensionDesdeMime("video/webm")).toBeNull();
    expect(extensionDesdeMime("")).toBeNull();
  });
});

describe("validarMedia", () => {
  it("acepta imagen válida dentro del límite", () => {
    expect(validarMedia("imagen", "image/jpeg", 1 * MB)).toEqual({ ok: true });
  });

  it("rechaza imagen con MIME no permitido", () => {
    const result = validarMedia("imagen", "application/pdf", 1 * MB);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Formato de imagen");
  });

  it("respeta el límite exacto de 5 MB y rechaza 1 byte más", () => {
    expect(validarMedia("imagen", "image/png", LIMITE_IMAGEN_MB * MB)).toEqual({
      ok: true,
    });
    const pasado = validarMedia(
      "imagen",
      "image/png",
      LIMITE_IMAGEN_MB * MB + 1,
    );
    expect(pasado.ok).toBe(false);
    if (!pasado.ok)
      expect(pasado.error).toBe(
        "La foto pesa más de 5 MB. Probá con una más liviana.",
      );
  });

  it("acepta video válido y respeta el límite exacto de 20 MB", () => {
    expect(validarMedia("video", "video/mp4", LIMITE_VIDEO_MB * MB)).toEqual({
      ok: true,
    });
    const pasado = validarMedia("video", "video/mp4", LIMITE_VIDEO_MB * MB + 1);
    expect(pasado.ok).toBe(false);
    if (!pasado.ok)
      expect(pasado.error).toBe(
        "El video pesa más de 20 MB. Probá con uno más liviano.",
      );
  });

  it("rechaza video con MIME no permitido", () => {
    const result = validarMedia("video", "video/webm", 1 * MB);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toContain("Usá MP4 o MOV");
  });

  it("acepta video MOV de iPhone", () => {
    expect(validarMedia("video", "video/quicktime", 1 * MB)).toEqual({
      ok: true,
    });
  });

  it("rechaza archivos vacíos o con tamaño inválido", () => {
    expect(validarMedia("imagen", "image/jpeg", 0)).toEqual({
      ok: false,
      error: "El archivo está vacío o es inválido.",
    });
    expect(validarMedia("video", "video/mp4", Number.NaN).ok).toBe(false);
    expect(validarMedia("imagen", "image/jpeg", -10).ok).toBe(false);
  });

  it("acepta o rechaza la duración del video pasada a validarMedia", () => {
    expect(
      validarMedia("video", "video/mp4", 1 * MB, LIMITE_VIDEO_SEG),
    ).toEqual({ ok: true });
    const largo = validarMedia(
      "video",
      "video/mp4",
      1 * MB,
      LIMITE_VIDEO_SEG + 1,
    );
    expect(largo.ok).toBe(false);
    if (!largo.ok) expect(largo.error).toContain("60 segundos");
    expect(validarMedia("video", "video/mp4", 1 * MB, null)).toEqual({
      ok: true,
    });
  });
});

describe("validarDuracionVideo", () => {
  it("acepta videos de hasta 60 segundos inclusive", () => {
    expect(validarDuracionVideo(1)).toEqual({ ok: true });
    expect(validarDuracionVideo(LIMITE_VIDEO_SEG)).toEqual({ ok: true });
  });

  it("rechaza videos de más de 60 segundos con mensaje claro", () => {
    const result = validarDuracionVideo(LIMITE_VIDEO_SEG + 0.1);
    expect(result).toEqual({
      ok: false,
      error:
        "El video dura más de 60 segundos. Recortalo o elegí uno más corto.",
    });
  });

  it("no bloquea cuando la duración no se puede leer", () => {
    expect(validarDuracionVideo(null)).toEqual({ ok: true });
    expect(validarDuracionVideo(undefined)).toEqual({ ok: true });
    expect(validarDuracionVideo(Number.NaN)).toEqual({ ok: true });
    expect(validarDuracionVideo(Number.POSITIVE_INFINITY)).toEqual({
      ok: true,
    });
    expect(validarDuracionVideo(0)).toEqual({ ok: true });
    expect(validarDuracionVideo(-5)).toEqual({ ok: true });
  });
});

describe("calcularLadoReducido", () => {
  it("reduce paisaje manteniendo proporción (lado mayor = 1280)", () => {
    expect(calcularLadoReducido(2560, 1440)).toEqual({
      ancho: 1280,
      alto: 720,
    });
  });

  it("reduce retrato manteniendo proporción", () => {
    expect(calcularLadoReducido(1440, 2560)).toEqual({
      ancho: 720,
      alto: 1280,
    });
  });

  it("no agranda imágenes chicas", () => {
    expect(calcularLadoReducido(800, 600)).toEqual({ ancho: 800, alto: 600 });
  });

  it("respeta un maxLado custom", () => {
    expect(calcularLadoReducido(2000, 1000, 500)).toEqual({
      ancho: 500,
      alto: 250,
    });
  });

  it("devuelve 0/0 con lados no positivos o maxLado inválido", () => {
    expect(calcularLadoReducido(0, 100)).toEqual({ ancho: 0, alto: 0 });
    expect(calcularLadoReducido(100, -5)).toEqual({ ancho: 0, alto: 0 });
    expect(calcularLadoReducido(100, 100, 0)).toEqual({ ancho: 0, alto: 0 });
  });
});

describe("rutaMedia", () => {
  it("arma {negocio_id}/{id}.{ext}", () => {
    expect(rutaMedia("negocio-1", "abc-123", "jpg")).toBe(
      "negocio-1/abc-123.jpg",
    );
  });
});
