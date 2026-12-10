// features/clases/actions/clases.test.ts
//
// Tests de las Server Actions de clases grupales (Fase 4). Sin DB real ni red:
// se mockean lib/supabase/server (ver lib/testing/supabase-query-mock) y
// lib/server/negocio; revalidatePath con next/cache. La inscripción pasa por la
// RPC `inscribir_clase`, cuyo status string se mapea a resultado.

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const { mockFrom, mockRpc, mockRequireNegocio, mockRevalidatePath } =
  vi.hoisted(() => ({
    mockFrom: vi.fn(),
    mockRpc: vi.fn(),
    mockRequireNegocio: vi.fn(),
    mockRevalidatePath: vi.fn(),
  }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom, rpc: mockRpc }),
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
import {
  actualizarClase,
  alternarActivoClase,
  crearClase,
  desinscribirAlumno,
  inscribirAlumno,
  marcarAsistencia,
} from "./clases";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Gym Test",
  slug: "gym-test",
  rubro: "gimnasio",
  created_at: "2026-01-01T00:00:00Z",
};

const CLASE = "11111111-1111-4111-8111-111111111111";
const ALUMNO = "22222222-2222-4222-8222-222222222222";

/** FormData con las entradas dadas (helper del patrón del repo). */
function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

function claseValida(overrides: Record<string, string> = {}): FormData {
  return fd({
    slug: "gym-test",
    nombre: "Spinning",
    dia_semana: "1",
    hora: "09:00",
    duracion_min: "60",
    cupo: "12",
    ...overrides,
  });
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

describe("crearClase", () => {
  it("inserta la clase scopeada al negocio y revalida /gestion", async () => {
    db.encolar("clases_grupales", { data: null, error: null });

    const result = await crearClase(
      { ok: false },
      claseValida({ grupo: "Mañana" }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRequireNegocio).toHaveBeenCalledWith("gym-test");
    expect(db.consultas("clases_grupales")[0].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      nombre: "Spinning",
      grupo: "Mañana",
      dia_semana: 1,
      hora: "09:00",
      duracion_min: 60,
      cupo: 12,
      profesional_id: null,
      activo: true,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test/gestion");
  });

  it("normaliza grupo vacío a null", async () => {
    db.encolar("clases_grupales", { data: null, error: null });

    await crearClase({ ok: false }, claseValida({ grupo: "" }));

    expect(db.consultas("clases_grupales")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({ grupo: null }),
    );
  });

  it("error de la DB → fallo sin revalidar", async () => {
    db.encolar("clases_grupales", {
      data: null,
      error: errorPostgrest("boom"),
    });

    const result = await crearClase({ ok: false }, claseValida());

    expect(result).toEqual({
      ok: false,
      error: "No se pudo agregar la clase.",
    });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("zod rechaza día, hora o cupo inválidos sin tocar datos", async () => {
    const dia = await crearClase(
      { ok: false },
      claseValida({ dia_semana: "7" }),
    );
    const hora = await crearClase(
      { ok: false },
      claseValida({ hora: "25:00" }),
    );
    const cupo = await crearClase({ ok: false }, claseValida({ cupo: "0" }));

    expect(dia).toEqual({ ok: false, error: "Día inválido" });
    expect(hora).toEqual({ ok: false, error: "Hora inválida" });
    expect(cupo).toEqual({ ok: false, error: "Cupo inválido" });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("actualizarClase / alternarActivoClase", () => {
  it("actualiza scopeada por id + negocio", async () => {
    db.encolar("clases_grupales", { data: null, error: null });

    const result = await actualizarClase(
      { ok: false },
      claseValida({ id: CLASE, nombre: "Funcional" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("clases_grupales")[0];
    expect(consulta.update).toHaveBeenCalledWith(
      expect.objectContaining({ nombre: "Funcional" }),
    );
    expect(consulta.eq).toHaveBeenCalledWith("id", CLASE);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("alterna activo scopeado al negocio", async () => {
    db.encolar("clases_grupales", { data: null, error: null });

    const result = await alternarActivoClase(
      { ok: false },
      fd({ slug: "gym-test", id: CLASE, activo: "false" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("clases_grupales")[0];
    expect(consulta.update).toHaveBeenCalledWith({ activo: false });
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });
});

describe("inscribirAlumno (RPC inscribir_clase)", () => {
  it("pasa los parámetros y mapea 'ok' a éxito", async () => {
    mockRpc.mockResolvedValue({ data: "ok", error: null });

    const result = await inscribirAlumno(
      { ok: false },
      fd({ slug: "gym-test", clase_id: CLASE, alumno_id: ALUMNO }),
    );

    expect(result).toEqual({ ok: true });
    expect(mockRpc).toHaveBeenCalledWith("inscribir_clase", {
      p_negocio_id: "negocio-1",
      p_clase_id: CLASE,
      p_alumno_id: ALUMNO,
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test/gestion");
  });

  it("mapea 'lleno' a clase llena", async () => {
    mockRpc.mockResolvedValue({ data: "lleno", error: null });

    const result = await inscribirAlumno(
      { ok: false },
      fd({ slug: "gym-test", clase_id: CLASE, alumno_id: ALUMNO }),
    );

    expect(result).toEqual({ ok: false, error: "La clase está llena." });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("mapea 'duplicado' a alumno ya inscripto", async () => {
    mockRpc.mockResolvedValue({ data: "duplicado", error: null });

    const result = await inscribirAlumno(
      { ok: false },
      fd({ slug: "gym-test", clase_id: CLASE, alumno_id: ALUMNO }),
    );

    expect(result).toEqual({
      ok: false,
      error: "Ese alumno ya está inscripto.",
    });
  });

  it("un status desconocido cae al mensaje genérico", async () => {
    mockRpc.mockResolvedValue({ data: null, error: null });

    const result = await inscribirAlumno(
      { ok: false },
      fd({ slug: "gym-test", clase_id: CLASE, alumno_id: ALUMNO }),
    );

    expect(result).toEqual({ ok: false, error: "No se pudo inscribir." });
  });

  it("error de la RPC → fallo sin revalidar", async () => {
    mockRpc.mockResolvedValue({
      data: null,
      error: errorPostgrest("boom rpc"),
    });

    const result = await inscribirAlumno(
      { ok: false },
      fd({ slug: "gym-test", clase_id: CLASE, alumno_id: ALUMNO }),
    );

    expect(result).toEqual({ ok: false, error: "No se pudo inscribir." });
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });
});

describe("desinscribirAlumno", () => {
  it("borra la inscripción scopeada por clase + alumno + negocio", async () => {
    db.encolar("clase_inscripciones", { data: null, error: null });

    const result = await desinscribirAlumno(
      { ok: false },
      fd({ slug: "gym-test", clase_id: CLASE, alumno_id: ALUMNO }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("clase_inscripciones")[0];
    expect(consulta.delete).toHaveBeenCalled();
    expect(consulta.eq).toHaveBeenCalledWith("clase_id", CLASE);
    expect(consulta.eq).toHaveBeenCalledWith("alumno_id", ALUMNO);
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });
});

describe("marcarAsistencia", () => {
  it("hace upsert con la clave única clase + alumno + fecha", async () => {
    db.encolar("clase_asistencias", { data: null, error: null });

    const result = await marcarAsistencia(
      { ok: false },
      fd({
        slug: "gym-test",
        clase_id: CLASE,
        alumno_id: ALUMNO,
        fecha: "2026-09-28",
        presente: "true",
      }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("clase_asistencias")[0];
    expect(consulta.upsert).toHaveBeenCalledWith(
      {
        negocio_id: "negocio-1",
        clase_id: CLASE,
        alumno_id: ALUMNO,
        fecha: "2026-09-28",
        presente: true,
      },
      { onConflict: "clase_id,alumno_id,fecha" },
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test/gestion");
  });

  it("zod rechaza una fecha mal formada", async () => {
    const result = await marcarAsistencia(
      { ok: false },
      fd({
        slug: "gym-test",
        clase_id: CLASE,
        alumno_id: ALUMNO,
        fecha: "28/09/2026",
        presente: "true",
      }),
    );

    expect(result).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockFrom).not.toHaveBeenCalled();
  });
});
