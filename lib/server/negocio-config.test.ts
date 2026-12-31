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
  errorPostgrest,
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import {
  getConfigPublicaPorTokenPortal,
  getDatosSeguimientoPorToken,
  getPortalExtraPorToken,
  getTurnoPorToken,
  guardarConfigNegocio,
} from "./negocio-config";
import type { Horarios } from "@/lib/domain/horarios";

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
      congeladoDesde: null,
      clasesAlumno: [],
      diasAsistidos: [],
    });
  });

  it("con clases y asistencias → solo campos seguros de la clase y fechas", async () => {
    db.encolar("gym_alumnos", {
      data: {
        negocio_id: "neg-prof",
        cliente_id: "cli-1",
        profesional_id: null,
      },
      error: null,
    });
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
    db.encolar("clase_inscripciones", {
      data: [{ clase_id: "clase-1" }, { clase_id: "clase-2" }],
      error: null,
    });
    db.encolar("clases_grupales", {
      data: [
        {
          nombre: "Spinning",
          dia_semana: 1,
          hora: "18:00:00",
          profesional_id: "prof-1",
        },
        {
          nombre: "Yoga",
          dia_semana: 3,
          hora: "09:00:00",
          profesional_id: null,
        },
      ],
      error: null,
    });
    db.encolar("profesionales", {
      data: [{ id: "prof-1", nombre: "Profe Ana" }],
      error: null,
    });
    db.encolar("clase_asistencias", {
      data: [
        { fecha: "2026-09-28" },
        { fecha: "2026-09-30" },
        { fecha: "2026-09-28" },
      ],
      error: null,
    });

    const resultado = await getPortalExtraPorToken("qa-profesor", TOKEN);

    expect(resultado?.clasesAlumno).toEqual([
      {
        nombre: "Spinning",
        dia_semana: 1,
        hora: "18:00:00",
        profesionalNombre: "Profe Ana",
      },
      {
        nombre: "Yoga",
        dia_semana: 3,
        hora: "09:00:00",
        profesionalNombre: null,
      },
    ]);
    // Fechas únicas y ordenadas de más reciente a más vieja.
    expect(resultado?.diasAsistidos).toEqual(["2026-09-30", "2026-09-28"]);

    // Scopeadas al negocio y al alumno del token.
    const inscripciones = db.consultas("clase_inscripciones")[0];
    expect(inscripciones.eq).toHaveBeenCalledWith("negocio_id", "neg-prof");
    expect(inscripciones.eq).toHaveBeenCalledWith("alumno_id", "cli-1");
    const clases = db.consultas("clases_grupales")[0];
    expect(clases.eq).toHaveBeenCalledWith("negocio_id", "neg-prof");
    expect(clases.eq).toHaveBeenCalledWith("activo", true);
    const asistencias = db.consultas("clase_asistencias")[0];
    expect(asistencias.eq).toHaveBeenCalledWith("negocio_id", "neg-prof");
    expect(asistencias.eq).toHaveBeenCalledWith("alumno_id", "cli-1");
    expect(asistencias.eq).toHaveBeenCalledWith("presente", true);

    // Solo campos seguros: nunca teléfono ni notas.
    expect(resultado).not.toHaveProperty("telefono");
    expect(JSON.stringify(resultado)).not.toContain("telefono");
    expect(JSON.stringify(resultado)).not.toContain("notas");
  });

  it("clase de varios días → expone dias_semana (campo seguro)", async () => {
    db.encolar("gym_alumnos", {
      data: {
        negocio_id: "neg-prof",
        cliente_id: "cli-1",
        profesional_id: null,
      },
      error: null,
    });
    db.encolar("gym_alumnos", {
      data: { mensaje_video_url: null },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("clientes", { data: null, error: null });
    db.encolar("turnos", { data: null, error: null });
    db.encolar("clase_inscripciones", {
      data: [{ clase_id: "clase-1" }],
      error: null,
    });
    db.encolar("clases_grupales", {
      data: [
        {
          nombre: "Funcional",
          dia_semana: 1,
          dias_semana: [1, 3, 5],
          hora: "09:00:00",
          profesional_id: null,
        },
      ],
      error: null,
    });
    db.encolar("clase_asistencias", { data: [], error: null });

    const resultado = await getPortalExtraPorToken("qa-profesor", TOKEN);

    expect(resultado?.clasesAlumno).toEqual([
      {
        nombre: "Funcional",
        dia_semana: 1,
        dias_semana: [1, 3, 5],
        hora: "09:00:00",
        profesionalNombre: null,
      },
    ]);
  });

  it("sin columna dias_semana (SQL sin correr) degrada a dia_semana sin romper", async () => {
    db.encolar("gym_alumnos", {
      data: {
        negocio_id: "neg-prof",
        cliente_id: "cli-1",
        profesional_id: null,
      },
      error: null,
    });
    db.encolar("gym_alumnos", {
      data: { mensaje_video_url: null },
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_PROFE, error: null });
    db.encolar("negocios", { data: { config: null }, error: null });
    db.encolar("clientes", { data: null, error: null });
    db.encolar("turnos", { data: null, error: null });
    db.encolar("clase_inscripciones", {
      data: [{ clase_id: "clase-1" }],
      error: null,
    });
    db.encolar("clases_grupales", {
      data: null,
      error: errorPostgrest(
        "Could not find the 'dias_semana' column of 'clases_grupales' in the schema cache",
      ),
    });
    db.encolar("clases_grupales", {
      data: [
        {
          nombre: "Spinning",
          dia_semana: 1,
          hora: "18:00:00",
          profesional_id: null,
        },
      ],
      error: null,
    });
    db.encolar("clase_asistencias", { data: [], error: null });

    const resultado = await getPortalExtraPorToken("qa-profesor", TOKEN);

    expect(resultado?.clasesAlumno).toEqual([
      {
        nombre: "Spinning",
        dia_semana: 1,
        hora: "18:00:00",
        profesionalNombre: null,
      },
    ]);
    expect(db.consultas("clases_grupales")).toHaveLength(2);
  });

  it("congelado_desde → congeladoDesde (campo seguro)", async () => {
    db.encolar("gym_alumnos", {
      data: { negocio_id: "neg-prof", cliente_id: "cli-1" },
      error: null,
    });
    db.encolar("gym_alumnos", {
      data: { mensaje_video_url: null },
      error: null,
    });
    db.encolar("gym_alumnos", {
      data: { congelado_desde: "2026-09-01" },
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

    expect(resultado?.congeladoDesde).toBe("2026-09-01");
    // Scopeada por token (no por un id del cliente en la URL).
    const consulta = db.consultas("gym_alumnos")[2];
    expect(consulta.eq).toHaveBeenCalledWith("portal_token", TOKEN);
    expect(resultado).not.toHaveProperty("telefono");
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
      estado: "confirmado",
      direccion: "San Martín 123",
      whatsapp: "11 5555-1234",
      color: null,
      logoUrl: null,
    });
    // Solo campos seguros: nunca el teléfono del cliente ni notas.
    expect(resultado).not.toHaveProperty("telefono");
    expect(JSON.stringify(resultado)).not.toContain("telefono");
    expect(JSON.stringify(resultado)).not.toContain("observaciones");
  });

  it("expone el color del negocio (solo si es un hex válido)", async () => {
    db.encolar("turnos", { data: turnoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", {
      data: { config: { color: "#12AB34" } },
      error: null,
    });

    const conColor = await getTurnoPorToken("cirowhite", TOKEN);
    expect(conColor?.color).toBe("#12ab34");

    db.encolar("turnos", { data: turnoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", {
      data: { config: { color: "no-es-color" } },
      error: null,
    });

    const sinColorValido = await getTurnoPorToken("cirowhite", TOKEN);
    expect(sinColorValido?.color).toBeNull();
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

  it("turno cancelado → estado cancelado (Ronda 10)", async () => {
    db.encolar("turnos", {
      data: turnoFila({ estado: "cancelado" }),
      error: null,
    });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", { data: { config: {} }, error: null });

    const resultado = await getTurnoPorToken("cirowhite", TOKEN);

    expect(resultado).not.toBeNull();
    expect(resultado?.estado).toBe("cancelado");
    expect(resultado?.negocioNombre).toBe("Ciro White");
    // Sigue sin exponer datos privados del cliente.
    expect(JSON.stringify(resultado)).not.toContain("telefono");
  });

  it("con horarios configurados → los expone como campo seguro", async () => {
    const horarios: Horarios = {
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
    db.encolar("turnos", { data: turnoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", {
      data: { config: { whatsapp: "11 5555-1234", horarios } },
      error: null,
    });

    const resultado = await getTurnoPorToken("cirowhite", TOKEN);

    expect(resultado?.horarios).toEqual(horarios);
    expect(resultado?.whatsapp).toBe("11 5555-1234");
  });

  it("expone logoUrl válido y descarta una URL inválida", async () => {
    db.encolar("turnos", { data: turnoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", {
      data: { config: { logoUrl: "https://cdn.test/logo.png" } },
      error: null,
    });
    const conLogo = await getTurnoPorToken("cirowhite", TOKEN);
    expect(conLogo?.logoUrl).toBe("https://cdn.test/logo.png");

    db.encolar("turnos", { data: turnoFila(), error: null });
    db.encolar("negocios", { data: NEGOCIO_CIRO, error: null });
    db.encolar("negocios", {
      data: { config: { logoUrl: "javascript:alert(1)" } },
      error: null,
    });
    const conLogoInvalido = await getTurnoPorToken("cirowhite", TOKEN);
    expect(conLogoInvalido?.logoUrl).toBeNull();
  });
});

describe("guardarConfigNegocio · merge de config (no borra claves)", () => {
  const HORARIOS: Horarios = {
    dias: {
      "0": { abierto: false },
      "1": { abierto: true, desde: "09:00", hasta: "19:00" },
      "2": { abierto: true, desde: "09:00", hasta: "19:00" },
      "3": { abierto: true, desde: "09:00", hasta: "19:00" },
      "4": { abierto: true, desde: "09:00", hasta: "19:00" },
      "5": { abierto: true, desde: "09:00", hasta: "19:00" },
      "6": { abierto: false },
    },
  };

  it("guardar la config pública (sin horarios) preserva los horarios existentes", async () => {
    db.encolar("negocios", {
      data: { config: { whatsapp: "viejo", horarios: HORARIOS } },
      error: null,
    });
    db.encolar("negocios", { data: null, error: null }); // update

    const resultado = await guardarConfigNegocio("neg-1", {
      whatsapp: "11 5555-1234",
      alias: "",
      titular: "",
      logoUrl: "",
      color: "",
      direccion: "",
      portadaUrl: "",
    });

    expect(resultado).toEqual({ ok: true });
    const update = db.consultas("negocios")[1].update;
    expect(update).toHaveBeenCalledWith({
      config: expect.objectContaining({
        whatsapp: "11 5555-1234",
        horarios: HORARIOS,
      }),
    });
  });

  it("guardar SOLO horarios no borra WhatsApp, alias, titular, logo, portada, color ni dirección", async () => {
    const existente = {
      whatsapp: "11 5555-1234",
      alias: "gestionpro.mp",
      titular: "Ana Pérez",
      logoUrl: "https://cdn.test/logo.png",
      portadaUrl: "https://cdn.test/portada.jpg",
      color: "#a78bfa",
      direccion: "San Martín 123",
    };
    db.encolar("negocios", { data: { config: existente }, error: null });
    db.encolar("negocios", { data: null, error: null }); // update

    const resultado = await guardarConfigNegocio("neg-1", {
      horarios: HORARIOS,
    });

    expect(resultado).toEqual({ ok: true });
    const payload = db.consultas("negocios")[1].update.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(payload.config).toEqual({ ...existente, horarios: HORARIOS });
  });

  it("preserva claves desconocidas de config que este guardado no toca", async () => {
    db.encolar("negocios", {
      data: { config: { whatsapp: "11 5555-1234", otraClave: "valor" } },
      error: null,
    });
    db.encolar("negocios", { data: null, error: null });

    const resultado = await guardarConfigNegocio("neg-1", {
      horarios: HORARIOS,
    });

    expect(resultado.ok).toBe(true);
    const payload = db.consultas("negocios")[1].update.mock.calls[0][0] as {
      config: Record<string, unknown>;
    };
    expect(payload.config.otraClave).toBe("valor");
    expect(payload.config.whatsapp).toBe("11 5555-1234");
  });
});
