// features/portal/contrato.test.ts
//
// Validaciones puras del portal (R15): formato del token (la capacidad del
// portal), esquemas zod de las Server Actions y rechazo de formularios
// incompletos o mal formados.

import { describe, expect, it } from "vitest";
import {
  completadoPortalSchema,
  esTokenUuid,
  fraseCuotaPortal,
  resumenCuotaPortal,
  tokenPortalSchema,
} from "./contrato";

const TOKEN = "3f2504e0-4f89-41d3-9a0c-0305e82c3301";
const ACTIVIDAD = "9b1deb4d-3b7d-4bad-9bdd-2b0d7b3dcb6d";

describe("esTokenUuid", () => {
  it.each([TOKEN, TOKEN.toUpperCase(), "00000000-0000-4000-8000-000000000000"])(
    "acepta %s",
    (valor) => {
      expect(esTokenUuid(valor)).toBe(true);
    },
  );

  it.each([
    "",
    "no-es-un-token",
    "3f2504e0-4f89-41d3-9a0c-0305e82c330",
    `${TOKEN}x`,
    ` ${TOKEN}`,
    `${TOKEN}' or '1'='1`,
  ])("rechaza %s", (valor) => {
    expect(esTokenUuid(valor)).toBe(false);
  });
});

describe("completadoPortalSchema", () => {
  const valido = {
    slug: "taller-x",
    token: TOKEN,
    rutina_ejercicio_id: ACTIVIDAD,
    fecha: "2026-09-24",
  };

  it("acepta el formulario completo", () => {
    const parsed = completadoPortalSchema.safeParse(valido);
    expect(parsed.success).toBe(true);
  });

  it.each([
    ["token no uuid", { ...valido, token: "abc" }],
    ["actividad no uuid", { ...valido, rutina_ejercicio_id: "abc" }],
    ["fecha con otro formato", { ...valido, fecha: "24/09/2026" }],
    ["fecha sin ceros a la izquierda", { ...valido, fecha: "2026-9-4" }],
    ["sin fecha", { ...valido, fecha: undefined }],
    ["sin slug", { ...valido, slug: "" }],
  ])("rechaza %s", (_caso, entrada) => {
    expect(completadoPortalSchema.safeParse(entrada).success).toBe(false);
  });
});

describe("resumenCuotaPortal", () => {
  const HOY = "2026-10-01";

  it("sin datos de cuenta devuelve null (no inventa nada)", () => {
    expect(resumenCuotaPortal(null, HOY)).toBeNull();
    expect(resumenCuotaPortal(undefined, HOY)).toBeNull();
    expect(resumenCuotaPortal({ cuota: 15000, vence: null }, HOY)).toBeNull();
  });

  it("vence futuro: al día y 'Tu cuota vence el DD/MM' con la cuota", () => {
    expect(
      resumenCuotaPortal({ cuota: 15000, vence: "2026-10-10" }, HOY),
    ).toEqual({
      vencida: false,
      diasVencida: 0,
      etiqueta: "Tu cuota vence el",
      fecha: "10/10/2026",
      cuota: 15000,
    });
  });

  it("vence pasado: vencida con la cantidad de días de atraso", () => {
    expect(
      resumenCuotaPortal({ cuota: 12000, vence: "2026-09-30" }, HOY),
    ).toEqual({
      vencida: true,
      diasVencida: 1,
      etiqueta: "Tu cuota vence el",
      fecha: "30/09/2026",
      cuota: 12000,
    });
  });

  it("vence hoy no está vencida todavía", () => {
    const resumen = resumenCuotaPortal({ cuota: 0, vence: HOY }, HOY);
    expect(resumen?.vencida).toBe(false);
    expect(resumen?.diasVencida).toBe(0);
  });
});

describe("tokenPortalSchema", () => {
  it("acepta slug + token uuid", () => {
    expect(
      tokenPortalSchema.safeParse({ slug: "taller-x", token: TOKEN }).success,
    ).toBe(true);
  });

  it("rechaza un token que no es uuid", () => {
    expect(
      tokenPortalSchema.safeParse({ slug: "taller-x", token: "1234" }).success,
    ).toBe(false);
  });
});

describe("fraseCuotaPortal", () => {
  const HOY = "2026-10-01";

  it("sin vencimiento no muestra frase", () => {
    expect(fraseCuotaPortal(null, HOY)).toBeNull();
    expect(fraseCuotaPortal({ cuota: 1, vence: null }, HOY)).toBeNull();
  });

  it("al día (faltan más de 7 días)", () => {
    expect(fraseCuotaPortal({ cuota: 15000, vence: "2026-10-20" }, HOY)).toBe(
      "Estás al día. Tu cuota vence el 20/10/2026.",
    );
  });

  it("vence en 7 días o menos", () => {
    expect(fraseCuotaPortal({ cuota: 15000, vence: "2026-10-05" }, HOY)).toBe(
      "Tu cuota vence en 4 días (05/10/2026).",
    );
    expect(fraseCuotaPortal({ cuota: 15000, vence: "2026-10-01" }, HOY)).toBe(
      "Tu cuota vence hoy (01/10/2026).",
    );
  });

  it("vencida incluye alias si existe", () => {
    expect(
      fraseCuotaPortal(
        { cuota: 15000, vence: "2026-09-29" },
        HOY,
        "mi.negocio.mp",
      ),
    ).toBe(
      "Tu cuota venció hace 2 días. Podés pagar con este alias: mi.negocio.mp.",
    );
    expect(fraseCuotaPortal({ cuota: 15000, vence: "2026-09-30" }, HOY)).toBe(
      "Tu cuota venció hace 1 día.",
    );
  });
});
