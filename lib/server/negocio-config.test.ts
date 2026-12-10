// lib/server/negocio-config.test.ts
//
// FIX de seguridad: el token de las páginas públicas es la capacidad, pero por
// sí solo no alcanza. Estos tests prueban que los helpers server-only del
// seguimiento y del portal devuelven datos SOLO cuando el token existe Y el
// negocio dueño tiene el slug de la URL (y, en el taller, el número de orden).
// Sin DB real ni red: se mockean @supabase/supabase-js y server-only.

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const { mockFrom, mockCreateClient } = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockCreateClient: vi.fn(),
}));

vi.mock("server-only", () => ({}));
vi.mock("@supabase/supabase-js", () => ({ createClient: mockCreateClient }));

import {
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import {
  getConfigPublicaPorTokenPortal,
  getDatosSeguimientoPorToken,
  getPortalExtraPorToken,
} from "./negocio-config";

const TOKEN = "11111111-1111-4111-8111-111111111111";

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateClient.mockReturnValue({ from: mockFrom });
  db = prepararMockSupabase(mockFrom);
});

afterEach(() => {
  vi.restoreAllMocks();
});

function equipoFila(over: Record<string, unknown> = {}) {
  return {
    id: "eq-1",
    negocio_id: "neg-ciro",
    numero_orden: "0008",
    estado: "recibido",
    presupuesto: null,
    precio_final: null,
    tecnico_id: null,
    tecnico_asignado: null,
    ...over,
  };
}

const NEGOCIO_CIRO = {
  id: "neg-ciro",
  nombre: "Ciro White",
  slug: "cirowhite",
};

const NEGOCIO_PROFE = {
  id: "neg-prof",
  nombre: "QA Profesor",
  slug: "qa-profesor",
};

describe("getDatosSeguimientoPorToken — slug + orden", () => {
  it("token válido + slug y orden correctos → datos", async () => {
    db.encolar("equipos", { data: equipoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("cobros", { data: [], error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado).toEqual({
      configPublica: null,
      negocioNombre: "Ciro White",
      estado: "recibido",
      cobros: [],
      tecnicoNombre: null,
    });
  });

  it("técnico por FK → tecnicoNombre sale de profesionales (mismo negocio)", async () => {
    db.encolar("equipos", {
      data: equipoFila({ tecnico_id: "prof-1", tecnico_asignado: "Viejo" }),
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("profesionales", {
      data: { nombre: "Ciro Técnico" },
      error: null,
    });
    db.encolar("cobros", { data: [], error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado?.tecnicoNombre).toBe("Ciro Técnico");
    const consulta = db.consultas("profesionales")[0];
    expect(consulta.eq).toHaveBeenCalledWith("id", "prof-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "neg-ciro");
  });

  it("sin FK cae al legacy tecnico_asignado (sin consultar profesionales)", async () => {
    db.encolar("equipos", {
      data: equipoFila({ tecnico_asignado: "Luis" }),
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("cobros", { data: [], error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado?.tecnicoNombre).toBe("Luis");
    expect(db.consultas("profesionales")).toHaveLength(0);
  });

  it("token válido + slug de OTRO negocio → null (no filtra el equipo ajeno)", async () => {
    db.encolar("equipos", { data: equipoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "qa-profesor",
      "0008",
      TOKEN,
    );

    expect(resultado).toBeNull();
  });

  it("token inválido → null", async () => {
    db.encolar("equipos", { data: null, error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado).toBeNull();
  });

  it("orden de la URL distinto al del equipo → null", async () => {
    db.encolar("equipos", {
      data: equipoFila({ numero_orden: "9999" }),
      error: null,
    });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado).toBeNull();
  });
});

describe("getConfigPublicaPorTokenPortal — slug", () => {
  it("token válido + slug correcto → datos", async () => {
    db.encolar("gym_alumnos", {
      data: { negocio_id: "neg-prof" },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });

    const resultado = await getConfigPublicaPorTokenPortal(
      "qa-profesor",
      TOKEN,
    );

    expect(resultado).toEqual({
      negocioId: "neg-prof",
      nombre: "QA Profesor",
      configPublica: null,
    });
  });

  it("token válido + slug de OTRO negocio → null", async () => {
    db.encolar("gym_alumnos", {
      data: { negocio_id: "neg-prof" },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });

    const resultado = await getConfigPublicaPorTokenPortal("cirowhite", TOKEN);

    expect(resultado).toBeNull();
  });

  it("token inválido → null", async () => {
    db.encolar("gym_alumnos", { data: null, error: null });

    const resultado = await getConfigPublicaPorTokenPortal(
      "qa-profesor",
      TOKEN,
    );

    expect(resultado).toBeNull();
  });
});

describe("getPortalExtraPorToken — slug", () => {
  it("token válido + slug correcto → datos", async () => {
    db.encolar("gym_alumnos", {
      data: { negocio_id: "neg-prof", cliente_id: "cli-1" },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("clientes", {
      data: {
        vence: "2026-12-31",
        cuota: 1000,
        frecuencia_unidad: "mes",
        frecuencia_intervalo: 1,
      },
      error: null,
    });
    db.encolar("turnos", { data: null, error: null });

    const resultado = await getPortalExtraPorToken("qa-profesor", TOKEN);

    expect(resultado).toEqual({
      configPublica: null,
      negocioNombre: "QA Profesor",
      cuenta: {
        vence: "2026-12-31",
        cuota: 1000,
        frecuencia_unidad: "mes",
        frecuencia_intervalo: 1,
      },
      claseHoy: null,
      profesionalNombre: null,
    });
  });

  it("con profe asignado → profesionalNombre sale de profesionales (mismo negocio)", async () => {
    db.encolar("gym_alumnos", {
      data: {
        negocio_id: "neg-prof",
        cliente_id: "cli-1",
        profesional_id: "prof-1",
      },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("profesionales", {
      data: { nombre: "Profe Ana" },
      error: null,
    });
    db.encolar("clientes", {
      data: {
        vence: "2026-12-31",
        cuota: 1000,
        frecuencia_unidad: "mes",
        frecuencia_intervalo: 1,
      },
      error: null,
    });
    db.encolar("turnos", { data: null, error: null });

    const resultado = await getPortalExtraPorToken("qa-profesor", TOKEN);

    expect(resultado?.profesionalNombre).toBe("Profe Ana");
    const consulta = db.consultas("profesionales")[0];
    expect(consulta.eq).toHaveBeenCalledWith("id", "prof-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "neg-prof");
  });

  it("token válido + slug de OTRO negocio → null", async () => {
    db.encolar("gym_alumnos", {
      data: { negocio_id: "neg-prof", cliente_id: "cli-1" },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });

    const resultado = await getPortalExtraPorToken("cirowhite", TOKEN);

    expect(resultado).toBeNull();
  });

  it("token inválido → null", async () => {
    db.encolar("gym_alumnos", { data: null, error: null });

    const resultado = await getPortalExtraPorToken("qa-profesor", TOKEN);

    expect(resultado).toBeNull();
  });
});
