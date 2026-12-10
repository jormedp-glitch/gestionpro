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
  getTurnoPorToken,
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
    db.encolar("equipo_fotos", { data: [], error: null });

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
      tecnicoFotoUrl: null,
      fotos: [],
    });
  });

  it("fotos del equipo → solo url + tipo (sin teléfonos ni notas)", async () => {
    db.encolar("equipos", { data: equipoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("cobros", { data: [], error: null });
    db.encolar("equipo_fotos", {
      data: [
        { url: "https://cdn.test/ingreso.jpg", tipo: "ingreso" },
        { url: "https://cdn.test/reparado.jpg", tipo: "reparado" },
      ],
      error: null,
    });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado).not.toBeNull();
    expect(resultado?.fotos).toEqual([
      { url: "https://cdn.test/ingreso.jpg", tipo: "ingreso" },
      { url: "https://cdn.test/reparado.jpg", tipo: "reparado" },
    ]);
    // Solo campos seguros: nada de teléfono ni notas internas.
    expect(resultado).not.toHaveProperty("telefono");
    expect(resultado).not.toHaveProperty("observaciones_internas");
    expect(JSON.stringify(resultado)).not.toContain("telefono");
    expect(JSON.stringify(resultado)).not.toContain("observaciones");
    const consultaFotos = db.consultas("equipo_fotos")[0];
    expect(consultaFotos.eq).toHaveBeenCalledWith("negocio_id", "neg-ciro");
    expect(consultaFotos.eq).toHaveBeenCalledWith("equipo_id", "eq-1");
  });

  it("técnico por FK → tecnicoNombre sale de profesionales (mismo negocio)", async () => {
    db.encolar("equipos", {
      data: equipoFila({ tecnico_id: "prof-1", tecnico_asignado: "Viejo" }),
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("profesionales", {
      data: { nombre: "Ciro Técnico", foto_url: "https://cdn.test/tec.jpg" },
      error: null,
    });
    db.encolar("cobros", { data: [], error: null });
    db.encolar("equipo_fotos", { data: [], error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado?.tecnicoNombre).toBe("Ciro Técnico");
    expect(resultado?.tecnicoFotoUrl).toBe("https://cdn.test/tec.jpg");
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
    db.encolar("equipo_fotos", { data: [], error: null });

    const resultado = await getDatosSeguimientoPorToken(
      "cirowhite",
      "0008",
      TOKEN,
    );

    expect(resultado?.tecnicoNombre).toBe("Luis");
    expect(resultado?.tecnicoFotoUrl).toBeNull();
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
    // Best-effort del video-mensaje (segunda lectura de gym_alumnos).
    db.encolar("gym_alumnos", {
      data: { mensaje_video_url: null },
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
      profesionalFotoUrl: null,
      mensajeVideoUrl: null,
    });
  });

  it("con profe asignado → nombre y foto salen de profesionales (mismo negocio)", async () => {
    db.encolar("gym_alumnos", {
      data: {
        negocio_id: "neg-prof",
        cliente_id: "cli-1",
        profesional_id: "prof-1",
      },
      error: null,
    });
    db.encolar("gym_alumnos", {
      data: { mensaje_video_url: "https://cdn.test/mensaje.mp4" },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("profesionales", {
      data: { nombre: "Profe Ana", foto_url: "https://cdn.test/ana.jpg" },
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
    expect(resultado?.profesionalFotoUrl).toBe("https://cdn.test/ana.jpg");
    expect(resultado?.mensajeVideoUrl).toBe("https://cdn.test/mensaje.mp4");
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

describe("getTurnoPorToken — token + slug", () => {
  function turnoFila(over: Record<string, unknown> = {}) {
    return {
      negocio_id: "neg-ciro",
      servicio: "Corte de pelo",
      fecha: "2026-10-05",
      hora: "10:30",
      estado: "confirmado",
      profesional_id: null,
      ...over,
    };
  }

  it("token válido + slug correcto → datos seguros", async () => {
    db.encolar("turnos", {
      data: turnoFila({ profesional_id: "prof-1" }),
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("profesionales", {
      data: { nombre: "Ciro Técnico", foto_url: "https://cdn.test/tec.jpg" },
      error: null,
    });
    db.encolar("negocios", {
      data: {
        config: { whatsapp: "11 5555-1234", direccion: "San Martín 123" },
      },
      error: null,
    });

    const resultado = await getTurnoPorToken("cirowhite", TOKEN);

    expect(resultado).toEqual({
      negocioNombre: "Ciro White",
      profesionalNombre: "Ciro Técnico",
      profesionalFotoUrl: "https://cdn.test/tec.jpg",
      servicio: "Corte de pelo",
      fecha: "2026-10-05",
      hora: "10:30",
      direccion: "San Martín 123",
      whatsapp: "11 5555-1234",
    });
    // Solo campos seguros: nunca el teléfono del cliente ni notas.
    expect(resultado).not.toHaveProperty("telefono");
    expect(JSON.stringify(resultado)).not.toContain("telefono");
    expect(JSON.stringify(resultado)).not.toContain("observaciones");
  });

  it("token válido + slug de OTRO negocio → null", async () => {
    db.encolar("turnos", { data: turnoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });

    const resultado = await getTurnoPorToken("qa-profesor", TOKEN);

    expect(resultado).toBeNull();
  });

  it("token inválido → null", async () => {
    db.encolar("turnos", { data: null, error: null });

    const resultado = await getTurnoPorToken("cirowhite", TOKEN);

    expect(resultado).toBeNull();
  });

  it("turno cancelado → null (sin exponer datos)", async () => {
    db.encolar("turnos", {
      data: turnoFila({ estado: "cancelado" }),
      error: null,
    });

    const resultado = await getTurnoPorToken("cirowhite", TOKEN);

    expect(resultado).toBeNull();
  });
});
