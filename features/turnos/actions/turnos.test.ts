// features/turnos/actions/turnos.test.ts
//
// Tests de las Server Actions de turnos: #179 (aviso optativo — el waUrl de
// confirmación solo se arma si hay teléfono Y el checkbox `avisar` vino
// marcado) y #190 (ABM de la agenda — editar, cancelar, no vino y eliminar,
// siempre scopeados al negocio). Sin DB real, sin red: se mockean
// lib/supabase/server (query builder fluido, ver
// lib/testing/supabase-query-mock), lib/server/negocio y next/cache, igual que
// features/cobros/actions/cobros.test.ts.

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const {
  mockFrom,
  mockRequireNegocio,
  mockRevalidatePath,
  mockGetSessionUser,
  mockIsOwner,
} = vi.hoisted(() => ({
  mockFrom: vi.fn(),
  mockRequireNegocio: vi.fn(),
  mockRevalidatePath: vi.fn(),
  mockGetSessionUser: vi.fn(),
  mockIsOwner: vi.fn(),
}));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom }),
}));

vi.mock("@/lib/server/negocio", () => ({
  requireNegocio: mockRequireNegocio,
}));

vi.mock("@/lib/auth/dal", () => ({
  getSessionUser: mockGetSessionUser,
  isOwner: mockIsOwner,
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
  actualizarTurno,
  cancelarTurno,
  crearTurno,
  eliminarTurno,
  marcarNoAsistio,
} from "./turnos";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Taller Test",
  slug: "taller-test",
  rubro: "servicio_tecnico",
  created_at: "2026-01-01T00:00:00Z",
};

/** FormData con las entradas dadas (helper del patrón del repo). */
function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

/** Datos base del turno; cada test agrega/omite teléfono y avisar. */
const TURNO_BASE = {
  slug: "taller-test",
  cliente_nombre: "Retiro de máquinas",
  servicio: "Retiro a domicilio",
  fecha: "2026-09-28",
  hora: "09:00",
};

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  // "Hoy" fijo en Argentina (2026-09-25): las fechas de los tests son futuras
  // salvo los casos que prueban explícitamente turnos pasados.
  vi.useFakeTimers({ now: new Date("2026-09-25T12:00:00.000Z") });
  db = prepararMockSupabase(mockFrom);
  mockRequireNegocio.mockResolvedValue(NEGOCIO);
  mockGetSessionUser.mockResolvedValue({ id: "user-1" });
  mockIsOwner.mockResolvedValue(true);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/** Cola del alta: lectura de turnos ocupados (vacía) + insert. */
function encolarAltaTurno() {
  db.encolar("turnos", { data: [], error: null });
  db.encolar("profesionales", { data: [], error: null });
  db.encolar("turnos", { data: null, error: null });
}

/** Cola de la edición: turno actual + ocupados (vacío) + update. */
function encolarEdicionTurno(
  actual: { fecha: string; hora: string } = {
    fecha: TURNO_BASE.fecha,
    hora: TURNO_BASE.hora,
  },
) {
  db.encolar("turnos", { data: actual, error: null });
  db.encolar("turnos", { data: [], error: null });
  db.encolar("profesionales", { data: [], error: null });
  db.encolar("turnos", { data: null, error: null });
}

describe("crearTurno (#179 · aviso optativo)", () => {
  it("con teléfono y avisar=on: devuelve el waUrl con el teléfono normalizado", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        telefono: "11 5555-1234",
        avisar: "on",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toContain(
      "https://api.whatsapp.com/send/?phone=541155551234&text=",
    );
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({
        negocio_id: "negocio-1",
        telefono: "11 5555-1234",
        estado: "confirmado",
      }),
    ]);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/taller-test");
  });

  it("con teléfono pero sin avisar: guarda el turno sin waUrl", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        telefono: "11 5555-1234",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toBeUndefined();
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalled();
  });

  it("sin teléfono: no devuelve waUrl aunque avisar venga marcado", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        avisar: "on",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toBeUndefined();
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalled();
  });
});

describe("crearTurno (Fase 2 · link público)", () => {
  it("cada fecha lleva un acceso_token único y el mensaje trae el link de la primera", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-09-28",
        dias: "1,3",
        repetir: "2",
        telefono: "11 5555-1234",
        avisar: "on",
      }),
    );

    expect(result.ok).toBe(true);
    const filas = db.consultas("turnos")[1].insert.mock.calls[0][0] as Array<{
      acceso_token: string;
    }>;
    expect(filas).toHaveLength(4);
    const tokens = filas.map((fila) => fila.acceso_token);
    expect(new Set(tokens).size).toBe(4);
    for (const token of tokens) expect(token).toMatch(/^[0-9a-f-]{36}$/);

    const mensaje = decodeURIComponent(result.waUrl ?? "");
    expect(mensaje).toContain(`/taller-test/turno/${filas[0].acceso_token}`);
    // El link es el de la PRIMERA fecha, no el de las siguientes.
    expect(mensaje).not.toContain(`/turno/${filas[3].acceso_token}`);
  });

  it("usa NEXT_PUBLIC_APP_URL para armar el link absoluto del mensaje", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "https://app.ejemplo.com/");
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        telefono: "11 5555-1234",
        avisar: "on",
      }),
    );

    expect(result.ok).toBe(true);
    const filas = db.consultas("turnos")[1].insert.mock.calls[0][0] as Array<{
      acceso_token: string;
    }>;
    const mensaje = decodeURIComponent(result.waUrl ?? "");
    expect(mensaje).toContain(
      `https://app.ejemplo.com/taller-test/turno/${filas[0].acceso_token}`,
    );
  });

  it("sin NEXT_PUBLIC_APP_URL el mensaje sale igual (sin link) y no rompe", async () => {
    vi.stubEnv("NEXT_PUBLIC_APP_URL", "");
    // En una Server Action real no hay `window` (node); sin env no hay origen.
    vi.stubGlobal("window", undefined);
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        telefono: "11 5555-1234",
        avisar: "on",
      }),
    );

    expect(result.ok).toBe(true);
    const mensaje = decodeURIComponent(result.waUrl ?? "");
    expect(mensaje).toContain("Tu turno en *Taller Test*");
    expect(mensaje).not.toContain("/turno/");
    expect(mensaje).not.toContain("Podés ver tu turno");
  });

  it("incluye el nombre del profesional en el mensaje de confirmación", async () => {
    const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
    db.encolar("turnos", { data: [], error: null });
    db.encolar("profesionales", {
      data: [{ id: P1, nombre: "Ana" }],
      error: null,
    });
    db.encolar("turnos", { data: null, error: null });

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        telefono: "11 5555-1234",
        avisar: "on",
        profesional_id: P1,
      }),
    );

    expect(result.ok).toBe(true);
    expect(decodeURIComponent(result.waUrl ?? "")).toContain("Te atiende Ana.");
  });
});

describe("crearTurno (cliente_id + cliente nuevo)", () => {
  it("con cliente_id usa el id existente y no inserta un cliente", async () => {
    encolarAltaTurno();
    const clienteId = "11111111-1111-4111-8111-111111111111";

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, cliente_id: clienteId }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("clientes")).toHaveLength(0);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ cliente_id: clienteId }),
    ]);
  });

  it("con crear_cliente=1 crea el cliente y lo vincula al turno", async () => {
    const clienteId = "22222222-2222-4222-8222-222222222222";
    db.encolar("clientes", { data: { id: clienteId }, error: null });
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        cliente_nombre: "Ana Nueva",
        telefono: "11 5555-1234",
        crear_cliente: "1",
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("clientes")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({
        negocio_id: "negocio-1",
        nombre: "Ana Nueva",
        telefono: "11 5555-1234",
        estado: "activo",
      }),
    );
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({
        cliente_id: clienteId,
        cliente_nombre: "Ana Nueva",
      }),
    ]);
  });
});

describe("crearTurno (taller: tareas y visitas)", () => {
  it("una tarea/visita no exige cliente y guarda el tipo y el título", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        cliente_nombre: "",
        telefono: "",
        servicio: "Visita a domicilio",
        tipo: "visita",
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({
        tipo: "visita",
        cliente_id: null,
        cliente_nombre: "",
        servicio: "Visita a domicilio",
      }),
    ]);
  });

  it("un turno normal sin cliente falla y no inserta", async () => {
    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, cliente_nombre: "" }),
    );

    expect(result.ok).toBe(false);
    expect(db.consultas("turnos")).toHaveLength(0);
  });
});

describe("crearTurno (serie semanal por días)", () => {
  it("con dias L/X/V y 2 semanas genera las 6 fechas con serie_id compartido", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-09-28",
        dias: "1,3,5",
        repetir: "2",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.creados).toBe(6);
    const filas = db.consultas("turnos")[1].insert.mock.calls[0][0] as Array<{
      fecha: string;
      serie_id?: string;
    }>;
    expect(filas.map((f) => f.fecha)).toEqual([
      "2026-09-28",
      "2026-09-30",
      "2026-10-02",
      "2026-10-05",
      "2026-10-07",
      "2026-10-09",
    ]);
    expect(filas[0].serie_id).toEqual(expect.any(String));
    expect(new Set(filas.map((f) => f.serie_id)).size).toBe(1);
  });

  it("si la DB no tiene serie_id, reintenta sin esa columna", async () => {
    db.encolar("turnos", { data: [], error: null }); // ocupados
    db.encolar("profesionales", { data: [], error: null });
    db.encolar(
      "turnos",
      {
        data: null,
        error: errorPostgrest(
          "Could not find the 'serie_id' column of 'turnos' in the schema cache",
          "PGRST204",
        ),
      },
      { data: null, error: null },
    );

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-09-28",
        dias: "1,3",
        repetir: "2",
      }),
    );

    expect(result.ok).toBe(true);
    const consultas = db.consultas("turnos");
    expect(consultas).toHaveLength(3);
    const primera = consultas[1].insert.mock.calls[0][0] as Array<
      Record<string, unknown>
    >;
    const segunda = consultas[2].insert.mock.calls[0][0] as Array<
      Record<string, unknown>
    >;
    expect(primera[0]).toHaveProperty("serie_id");
    expect(segunda[0]).not.toHaveProperty("serie_id");
  });

  it("con hasta_fin_mes genera solo las fechas del mes", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-10-01",
        dias: "4",
        hasta_fin_mes: "1",
      }),
    );

    expect(result.ok).toBe(true);
    const filas = db.consultas("turnos")[1].insert.mock.calls[0][0] as Array<{
      fecha: string;
    }>;
    expect(filas.map((f) => f.fecha)).toEqual([
      "2026-10-01",
      "2026-10-08",
      "2026-10-15",
      "2026-10-22",
      "2026-10-29",
    ]);
  });
});

describe("crearTurno (recurrencia semanal + lugar)", () => {
  it("con repetir=4 inserta UNA vez un array de 4 filas con las fechas de la serie", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-09-28",
        lugar: "Sala 2",
        repetir: "4",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.creados).toBe(4);

    const consultas = db.consultas("turnos");
    expect(consultas).toHaveLength(2); // select ocupados + insert
    expect(consultas[1].insert).toHaveBeenCalledTimes(1);
    expect(consultas[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({
        negocio_id: "negocio-1",
        cliente_nombre: "Retiro de máquinas",
        telefono: "",
        servicio: "Retiro a domicilio",
        fecha: "2026-09-28",
        hora: "09:00",
        duracion: 60,
        estado: "confirmado",
        notas: "",
        lugar: "Sala 2",
      }),
      expect.objectContaining({
        fecha: "2026-10-05",
        estado: "confirmado",
        lugar: "Sala 2",
      }),
      expect.objectContaining({ fecha: "2026-10-12", lugar: "Sala 2" }),
      expect.objectContaining({ fecha: "2026-10-19", lugar: "Sala 2" }),
    ]);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/taller-test");
  });

  it("sin repetir: inserta una sola fila (sin regresión del alta simple)", async () => {
    encolarAltaTurno();

    const result = await crearTurno({ ok: false }, fd(TURNO_BASE));

    expect(result.ok).toBe(true);
    expect(result.creados).toBe(1);
    const consultas = db.consultas("turnos");
    expect(consultas[1].insert).toHaveBeenCalledTimes(1);
    expect(consultas[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({
        fecha: "2026-09-28",
        estado: "confirmado",
        lugar: null,
      }),
    ]);
  });

  it("con repetir vacío: inserta una sola fila (el campo vacío no es 0)", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, repetir: "" }),
    );

    expect(result.ok).toBe(true);
    expect(result.creados).toBe(1);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ fecha: "2026-09-28" }),
    ]);
  });

  it("con repetir=61 (más que el máximo) falla y NO inserta nada", async () => {
    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, repetir: "61" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBeTruthy();
    expect(db.consultas("turnos")).toHaveLength(0);
  });

  it("con teléfono y avisar: el waUrl se arma con la PRIMERA fecha de la serie", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-09-28",
        telefono: "11 5555-1234",
        avisar: "on",
        repetir: "3",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toContain(
      "https://api.whatsapp.com/send/?phone=541155551234&text=",
    );
    // 28/09/2026 es la primera fecha; la serie sigue 05/10 y 12/10.
    expect(decodeURIComponent(result.waUrl ?? "")).toContain("28/09/2026");
    expect(decodeURIComponent(result.waUrl ?? "")).not.toContain("12/10/2026");
  });

  it("actualizarTurno ignora `repetir`: no crea turnos nuevos", async () => {
    encolarEdicionTurno();

    const result = await actualizarTurno(
      { ok: false },
      fd({ ...TURNO_BASE, turno_id: "turno-1", repetir: "8", lugar: "Sala 1" }),
    );

    expect(result.ok).toBe(true);
    expect(result.creados).toBeUndefined();
    const consultas = db.consultas("turnos");
    expect(consultas.some((c) => c.insert.mock.calls.length > 0)).toBe(false);
    expect(consultas[2].update).toHaveBeenCalledWith(
      expect.objectContaining({ lugar: "Sala 1" }),
    );
  });
});

describe("actualizarTurno (#190 · edición)", () => {
  it("actualiza el turno scopeado al negocio y devuelve waUrl con avisar=on", async () => {
    encolarEdicionTurno();
    // El aviso con teléfono consulta el acceso_token del turno para el link.
    db.encolar("turnos", { data: { acceso_token: "tok-turno" }, error: null });

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        telefono: "11 5555-1234",
        avisar: "on",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toContain(
      "https://api.whatsapp.com/send/?phone=541155551234&text=",
    );
    // El mensaje incluye el link público del turno con su token.
    expect(decodeURIComponent(result.waUrl ?? "")).toContain(
      "/taller-test/turno/tok-turno",
    );

    const consulta = db.consultas("turnos")[2];
    expect(consulta.update).toHaveBeenCalledWith(
      expect.objectContaining({
        cliente_nombre: "Retiro de máquinas",
        telefono: "11 5555-1234",
        servicio: "Retiro a domicilio",
        fecha: "2026-09-28",
        hora: "09:00",
      }),
    );
    expect(consulta.eq).toHaveBeenCalledWith("id", "turno-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/taller-test");
  });

  it("sin avisar: guarda los cambios sin waUrl", async () => {
    encolarEdicionTurno();

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        telefono: "11 5555-1234",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toBeUndefined();
    expect(db.consultas("turnos")[2].update).toHaveBeenCalled();
  });
});

describe("validación de fecha/hora y solapamientos", () => {
  it("crearTurno rechaza una fecha pasada", async () => {
    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, fecha: "2026-09-01" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("pasada");
    expect(db.consultas("turnos")).toHaveLength(0);
  });

  it("crearTurno rechaza una hora ya pasada de hoy", async () => {
    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, fecha: "2026-09-25", hora: "08:00" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("pasada");
  });

  it("crearTurno rechaza un solapamiento considerando duración", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: "2026-09-28",
          hora: "09:30",
          duracion: 60,
          estado: "confirmado",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: [], error: null });

    const result = await crearTurno({ ok: false }, fd(TURNO_BASE));

    expect(result.ok).toBe(false);
    expect(result.error).toContain("28/09/2026");
    expect(db.consultas("turnos")).toHaveLength(1); // solo la lectura
  });

  it("en una serie, el error indica la fecha que choca", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: "2026-10-02",
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: [], error: null });

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        fecha: "2026-09-28",
        dias: "1,3,5",
        repetir: "2",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("02/10/2026");
  });

  it("actualizarTurno permite conservar su propia fecha/hora pasada", async () => {
    encolarEdicionTurno({ fecha: "2026-09-01", hora: "10:00" });

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        fecha: "2026-09-01",
        hora: "10:00",
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[2].update).toHaveBeenCalled();
  });

  it("actualizarTurno rechaza mover el turno a una fecha pasada", async () => {
    db.encolar("turnos", {
      data: { fecha: "2026-09-28", hora: "09:00" },
      error: null,
    });

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        fecha: "2026-09-01",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("pasada");
    expect(db.consultas("turnos")).toHaveLength(1); // solo el turno actual
  });

  it("actualizarTurno rechaza solaparse con otro turno (excluye el propio)", async () => {
    db.encolar("turnos", {
      data: { fecha: "2026-09-28", hora: "09:00" },
      error: null,
    });
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: "2026-09-28",
          hora: "10:30",
          duracion: 60,
          estado: "confirmado",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: [], error: null });

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        hora: "10:00",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("ya está ocupado");
    expect(db.consultas("turnos")[1].neq).toHaveBeenCalledWith("id", "turno-1");
  });
});

describe("crearTurno · profesionales (Ronda 5)", () => {
  const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const P2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const PROFESIONALES = [
    { id: P1, nombre: "Ana" },
    { id: P2, nombre: "Beto" },
  ];

  it("con profesional_id elegido inserta ese id y scopea turnos/profesionales", async () => {
    db.encolar("turnos", { data: [], error: null });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });
    db.encolar("turnos", { data: null, error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, profesional_id: P1 }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[0].eq).toHaveBeenCalledWith(
      "negocio_id",
      "negocio-1",
    );
    expect(db.consultas("profesionales")[0].eq).toHaveBeenCalledWith(
      "negocio_id",
      "negocio-1",
    );
    expect(db.consultas("profesionales")[0].eq).toHaveBeenCalledWith(
      "activo",
      true,
    );
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ profesional_id: P1 }),
    ]);
  });

  it("Cualquiera asigna el primer profesional libre", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: P1,
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });
    db.encolar("turnos", { data: null, error: null });

    const result = await crearTurno({ ok: false }, fd(TURNO_BASE));

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ profesional_id: P2 }),
    ]);
  });

  it("si el profesional elegido ya tiene turno en ese horario → error sin insertar", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:30",
          duracion: 60,
          estado: "confirmado",
          profesional_id: P1,
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, profesional_id: P1 }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe(
      "Ese profesional ya tiene un turno en ese horario.",
    );
    expect(db.consultas("turnos")).toHaveLength(1); // solo la lectura
  });

  it("un turno legacy sin asignar bloquea a todos (Cualquiera sin disponibilidad)", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:30",
          duracion: 60,
          estado: "confirmado",
          profesional_id: null,
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });

    const result = await crearTurno({ ok: false }, fd(TURNO_BASE));

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No hay disponibilidad para ese horario.");
  });
});

describe("cancelarTurno y marcarNoAsistio (#190 · estados)", () => {
  it("cancelarTurno pasa el estado a cancelado, scopeado al negocio", async () => {
    db.encolar("turnos", { data: null, error: null });

    const result = await cancelarTurno(
      { ok: false },
      fd({ slug: "taller-test", turno_id: "turno-1" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("turnos")[0];
    expect(consulta.update).toHaveBeenCalledWith({ estado: "cancelado" });
    expect(consulta.eq).toHaveBeenCalledWith("id", "turno-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/taller-test");
  });

  it("cancelarTurno con alcance=serie cancela solo los turnos vigentes de hoy en adelante", async () => {
    db.encolar("turnos", {
      data: [
        { id: "pasado", fecha: "2026-09-01", estado: "confirmado" },
        { id: "completado", fecha: "2026-10-02", estado: "completado" },
        { id: "no-asistio", fecha: "2026-10-09", estado: "no_asistio" },
        { id: "futuro", fecha: "2026-10-16", estado: "confirmado" },
        { id: "futuro2", fecha: "2026-10-23", estado: "confirmado" },
      ],
      error: null,
    });
    db.encolar("turnos", { data: null, error: null }); // update
    const serieId = "33333333-3333-4333-8333-333333333333";

    const result = await cancelarTurno(
      { ok: false },
      fd({
        slug: "taller-test",
        turno_id: "turno-1",
        alcance: "serie",
        serie_id: serieId,
      }),
    );

    expect(result).toEqual({ ok: true });
    const select = db.consultas("turnos")[0];
    expect(select.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(select.eq).toHaveBeenCalledWith("serie_id", serieId);

    const update = db.consultas("turnos")[1];
    expect(update.update).toHaveBeenCalledWith({ estado: "cancelado" });
    expect(update.in).toHaveBeenCalledWith("id", ["futuro", "futuro2"]);
    expect(update.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("si no hay turnos vigentes en la serie no actualiza nada", async () => {
    db.encolar("turnos", {
      data: [
        { id: "pasado", fecha: "2026-09-01", estado: "confirmado" },
        { id: "completado", fecha: "2026-10-02", estado: "completado" },
      ],
      error: null,
    });
    const serieId = "33333333-3333-4333-8333-333333333333";

    const result = await cancelarTurno(
      { ok: false },
      fd({
        slug: "taller-test",
        turno_id: "turno-1",
        alcance: "serie",
        serie_id: serieId,
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("turnos")).toHaveLength(1); // solo el select
  });

  it("marcarNoAsistio pasa el estado a no_asistio, scopeado al negocio", async () => {
    db.encolar("turnos", { data: null, error: null });

    const result = await marcarNoAsistio(
      { ok: false },
      fd({ slug: "taller-test", turno_id: "turno-1" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("turnos")[0];
    expect(consulta.update).toHaveBeenCalledWith({ estado: "no_asistio" });
    expect(consulta.eq).toHaveBeenCalledWith("id", "turno-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });
});

describe("eliminarTurno (#190 · baja)", () => {
  it("borra el turno scopeado al negocio y revalida la ruta", async () => {
    db.encolar("turnos", { data: null, error: null });

    const result = await eliminarTurno(
      { ok: false },
      fd({ slug: "taller-test", turno_id: "turno-1" }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("turnos")[0];
    expect(consulta.delete).toHaveBeenCalled();
    expect(consulta.eq).toHaveBeenCalledWith("id", "turno-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/taller-test");
  });
});

describe("turnos · horarios de atención (Ronda 9)", () => {
  const HORARIOS = {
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

  it("con horarios configurados rechaza un turno fuera de la franja", async () => {
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS } },
      error: null,
    });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, hora: "07:00" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("Fuera del horario de atención (lun 9:00-19:00)");
    expect(db.consultas("turnos")).toHaveLength(0);
  });

  it("sin horarios configurados no valida (acepta el mismo horario)", async () => {
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, hora: "07:00" }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalled();
  });

  it("con horarios configurados acepta un turno dentro de la franja", async () => {
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS } },
      error: null,
    });
    encolarAltaTurno();

    const result = await crearTurno({ ok: false }, fd(TURNO_BASE));

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalled();
  });

  it("con horarios configurados rechaza un turno que cruza el corte", async () => {
    const conCorte = {
      dias: {
        ...HORARIOS.dias,
        "1": {
          abierto: true,
          desde: "09:00",
          hasta: "19:00",
          corte: { desde: "13:00", hasta: "15:00" },
        },
      },
    };
    db.encolar("negocios", {
      data: { config: { horarios: conCorte } },
      error: null,
    });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, hora: "12:30", duracion: "60" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("Fuera del horario de atención (lun 9:00-19:00)");
  });

  it("el dueño puede forzar fuera de horario y el turno se guarda", async () => {
    mockIsOwner.mockResolvedValue(true);
    encolarAltaTurno();

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, hora: "07:00", forzar: "true" }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ hora: "07:00" }),
    ]);
  });

  it("un editor que manda forzar=true es rechazado por el servidor", async () => {
    mockIsOwner.mockResolvedValue(false);

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, hora: "07:00", forzar: "true" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("Solo el dueño");
    expect(db.consultas("turnos")).toHaveLength(0);
  });

  it("actualizarTurno valida el horario si se mueve el turno fuera de la franja", async () => {
    db.encolar("negocios", {
      data: { config: { horarios: HORARIOS } },
      error: null,
    });
    db.encolar("turnos", {
      data: { fecha: TURNO_BASE.fecha, hora: "09:00", duracion: 60 },
      error: null,
    });

    const result = await actualizarTurno(
      { ok: false },
      fd({ ...TURNO_BASE, turno_id: "turno-1", hora: "20:00" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("Fuera del horario de atención (lun 9:00-19:00)");
  });

  it("actualizarTurno permite conservar un turno existente fuera del horario nuevo", async () => {
    encolarEdicionTurno({ fecha: TURNO_BASE.fecha, hora: "07:00" });

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        hora: "07:00",
        duracion: "60",
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[2].update).toHaveBeenCalled();
  });
});

describe("turnos · puestos (Ronda 7)", () => {
  const SERVICIO_ID = "11111111-1111-4111-8111-111111111111";
  const P1 = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
  const P2 = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
  const PROFESIONALES = [
    { id: P1, nombre: "Ana" },
    { id: P2, nombre: "Beto" },
  ];
  const SILLA_1 = { id: "silla-1", tipo: "silla" };
  const SILLA_2 = { id: "silla-2", tipo: "silla" };
  const LAVATORIO = { id: "lav-1", tipo: "lavatorio" };

  it("con 0 puestos se comporta como siempre y guarda puesto_id null", async () => {
    db.encolar("turnos", { data: [], error: null });
    db.encolar("profesionales", { data: [], error: null });
    db.encolar("servicios", {
      data: { puesto_tipo: "silla" },
      error: null,
    });
    db.encolar("puestos", { data: [], error: null });
    db.encolar("turnos", { data: null, error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, servicio_id: SERVICIO_ID }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("puestos")[0].eq).toHaveBeenCalledWith(
      "negocio_id",
      "negocio-1",
    );
    expect(db.consultas("puestos")[0].eq).toHaveBeenCalledWith("activo", true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ puesto_id: null }),
    ]);
  });

  it("servicio sin puesto tipo no consulta puestos y guarda null", async () => {
    db.encolar("turnos", { data: [], error: null });
    db.encolar("profesionales", { data: [], error: null });
    db.encolar("servicios", { data: { puesto_tipo: null }, error: null });
    db.encolar("turnos", { data: null, error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, servicio_id: SERVICIO_ID }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("puestos")).toHaveLength(0);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ puesto_id: null }),
    ]);
  });

  it("persona libre pero todas las sillas ocupadas → error sin insertar", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: P1,
          puesto_id: "silla-1",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });
    db.encolar("servicios", { data: { puesto_tipo: "silla" }, error: null });
    db.encolar("puestos", { data: [SILLA_1], error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, servicio_id: SERVICIO_ID }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No hay silla disponible en ese horario.");
    expect(db.consultas("turnos")).toHaveLength(1);
  });

  it("persona libre pero sin puesto del tipo requerido → error", async () => {
    db.encolar("turnos", { data: [], error: null });
    db.encolar("profesionales", { data: [], error: null });
    db.encolar("servicios", { data: { puesto_tipo: "silla" }, error: null });
    db.encolar("puestos", { data: [LAVATORIO], error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, servicio_id: SERVICIO_ID }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No hay silla disponible en ese horario.");
  });

  it("puesto libre pero todas las personas ocupadas → error de persona", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: P1,
          puesto_id: null,
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });
    db.encolar("servicios", { data: { puesto_tipo: "silla" }, error: null });
    db.encolar("puestos", { data: [SILLA_1], error: null });

    const result = await crearTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        servicio_id: SERVICIO_ID,
        profesional_id: P1,
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe(
      "Ese profesional ya tiene un turno en ese horario.",
    );
    expect(db.consultas("turnos")).toHaveLength(1);
  });

  it("asigna la primera silla libre (server-side)", async () => {
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: P1,
          puesto_id: "silla-1",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });
    db.encolar("servicios", { data: { puesto_tipo: "silla" }, error: null });
    db.encolar("puestos", { data: [SILLA_1, SILLA_2], error: null });
    db.encolar("turnos", { data: null, error: null });

    const result = await crearTurno(
      { ok: false },
      fd({ ...TURNO_BASE, servicio_id: SERVICIO_ID }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("turnos")[1].insert).toHaveBeenCalledWith([
      expect.objectContaining({ puesto_id: "silla-2", profesional_id: P2 }),
    ]);
  });

  it("la edición reasigna una silla libre y la incluye en el update", async () => {
    db.encolar("turnos", {
      data: { fecha: TURNO_BASE.fecha, hora: TURNO_BASE.hora },
      error: null,
    });
    db.encolar("turnos", { data: [], error: null });
    db.encolar("profesionales", { data: [], error: null });
    db.encolar("servicios", { data: { puesto_tipo: "silla" }, error: null });
    db.encolar("puestos", { data: [SILLA_1], error: null });
    db.encolar("turnos", { data: null, error: null });

    const result = await actualizarTurno(
      { ok: false },
      fd({ ...TURNO_BASE, turno_id: "turno-1", servicio_id: SERVICIO_ID }),
    );

    expect(result.ok).toBe(true);
    const update = db.consultas("turnos")[2];
    expect(update.update).toHaveBeenCalledWith(
      expect.objectContaining({ puesto_id: "silla-1" }),
    );
    expect(update.eq).toHaveBeenCalledWith("id", "turno-1");
    expect(update.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("la edición falla si no hay silla libre para la nueva fecha/hora", async () => {
    db.encolar("turnos", {
      data: { fecha: TURNO_BASE.fecha, hora: TURNO_BASE.hora },
      error: null,
    });
    db.encolar("turnos", {
      data: [
        {
          id: "otro",
          fecha: TURNO_BASE.fecha,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: P1,
          puesto_id: "silla-1",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", { data: PROFESIONALES, error: null });
    db.encolar("servicios", { data: { puesto_tipo: "silla" }, error: null });
    db.encolar("puestos", { data: [SILLA_1], error: null });

    const result = await actualizarTurno(
      { ok: false },
      fd({
        ...TURNO_BASE,
        turno_id: "turno-1",
        servicio_id: SERVICIO_ID,
        profesional_id: P2,
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No hay silla disponible en ese horario.");
  });
});
