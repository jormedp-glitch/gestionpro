// features/cobros/actions/cobros.test.ts
//
// Tests de la Server Action de cobros (spec R10/R11 · escenario 10: registrar
// un cobro recalcula el vencimiento del cliente con lib/domain/cuotas y lo
// deja en el historial). Sin DB real, sin red: se mockean lib/supabase/server
// (query builder fluido, ver lib/testing/supabase-query-mock) y
// lib/server/negocio; el tiempo se congela para que "hoy" sea determinista.
//
// R11: vence pasado o nulo → hoy + 1 mes; vence futuro → un mes más desde el
// vence (clamp de fin de mes). Si el update del cliente falla se borra el
// cobro recién insertado: cuota e historial no pueden quedar desincronizados.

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
import {
  registrarCobro,
  registrarCobroContexto,
  registrarPagoAlumno,
} from "./cobros";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Gym Test",
  slug: "gym-test",
  rubro: "gimnasio",
  created_at: "2026-01-01T00:00:00Z",
};

/** FormData con las entradas dadas (helper del patrón del repo). */
function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

let db: SupabaseMock;

describe("Profesor class payment", () => {
  const payment = {
    slug: "profe",
    cliente_id: "b3087001-8239-4d11-9440-6c9016a84297",
    pago_id: "bbdb8112-1179-4bdf-9b24-c8cf56917ccc",
    fecha: "2026-09-21",
    monto: "12500.50",
    medio_pago: "transferencia",
  };
  const submit = (fields = {}) =>
    registrarPagoAlumno({ ok: false }, fd({ ...payment, ...fields }));

  beforeEach(() => {
    mockRequireNegocio.mockResolvedValue({
      ...NEGOCIO,
      slug: "profe",
      rubro: "profesor",
    });
  });

  it("posts one dated ledger row without renewing the plan; retry cannot overwrite it", async () => {
    for (const error of [null, errorPostgrest("duplicate", "23505")]) {
      db.encolar("gym_alumnos", { data: { cliente_id: payment.cliente_id } });
      db.encolar("cobros", { error });
    }
    expect(await submit({ negocio_id: "ignored" })).toEqual({ ok: true });
    expect(await submit()).toMatchObject({
      ok: false,
      error: expect.stringContaining("historial"),
    });
    for (const query of db.consultas("cobros")) {
      expect(query.insert).toHaveBeenCalledWith({
        id: payment.pago_id,
        cliente_id: payment.cliente_id,
        negocio_id: NEGOCIO.id,
        fecha: payment.fecha,
        medio_pago: payment.medio_pago,
        monto: 12500.5,
        concepto: null,
      });
    }
    expect(db.consultas("clientes")).toHaveLength(0);
    expect(mockRevalidatePath).toHaveBeenCalledWith("/profe");
  });

  it("requires a student profile and its backing client in the authorized business", async () => {
    db.encolar("gym_alumnos", { data: null });
    expect(await submit()).toMatchObject({ ok: false });
    expect(mockRequireNegocio).toHaveBeenCalledWith("profe");
    const lookup = db.consultas("gym_alumnos")[0];
    expect(lookup.select).toHaveBeenCalledWith(
      expect.stringContaining("clientes!inner"),
    );
    expect(lookup.eq).toHaveBeenCalledWith("cliente_id", payment.cliente_id);
    for (const field of ["negocio_id", "clientes.negocio_id"])
      expect(lookup.eq).toHaveBeenCalledWith(field, NEGOCIO.id);
    expect(db.consultas("cobros")).toHaveLength(0);
  });

  it("does not query student or payment data for non-members or other business types", async () => {
    mockRequireNegocio.mockRejectedValueOnce(new Error("redirect"));
    await expect(submit()).rejects.toThrow("redirect");
    mockRequireNegocio.mockResolvedValueOnce(NEGOCIO);
    expect(await submit()).toMatchObject({ ok: false });
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it.each([
    { monto: "0" },
    { monto: "1.234" },
    { fecha: "2026-02-30" },
    { medio_pago: "invalid" },
    { cliente_id: "" },
    { pago_id: "" },
  ])("rejects invalid fields: %o", async (fields) => {
    expect(await submit(fields)).toMatchObject({ ok: false });
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-09-25T12:00:00.000Z") });
  db = prepararMockSupabase(mockFrom);
  mockRequireNegocio.mockResolvedValue(NEGOCIO);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("registrarCobro (R10/R11 · escenario 10)", () => {
  it("con vence vencido: inserta el cobro y pasa el vence a hoy + 1 mes", async () => {
    db.encolar("clientes", { data: { vence: "2026-08-01" }, error: null });
    db.encolar("cobros", { data: { id: "cobro-1" }, error: null });
    db.encolar("clientes", { data: null, error: null });

    const result = await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "15000",
        concepto: "Cuota septiembre",
        medio_pago: "transferencia",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[0].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      cliente_id: "cliente-1",
      monto: 15000,
      concepto: "Cuota septiembre",
      medio_pago: "transferencia",
      fecha: "2026-09-25",
    });

    const actualizar = db.consultas("clientes")[1];
    expect(actualizar.update).toHaveBeenCalledWith({
      vence: "2026-10-25",
      estado: "activo",
    });
    expect(actualizar.eq).toHaveBeenCalledWith("id", "cliente-1");
    expect(actualizar.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith("/gym-test");
  });

  it("con vence futuro: extiende un mes desde el vence actual", async () => {
    db.encolar("clientes", { data: { vence: "2026-10-10" }, error: null });
    db.encolar("cobros", { data: { id: "cobro-2" }, error: null });
    db.encolar("clientes", { data: null, error: null });

    await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "15000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(db.consultas("clientes")[1].update).toHaveBeenCalledWith({
      vence: "2026-11-10",
      estado: "activo",
    });
  });

  it("compensa borrando el cobro si falla el update del cliente", async () => {
    db.encolar("clientes", { data: { vence: "2026-08-01" }, error: null });
    db.encolar("cobros", { data: { id: "cobro-1" }, error: null });
    db.encolar("clientes", {
      data: null,
      error: errorPostgrest("boom update"),
    });
    db.encolar("cobros", { data: null, error: null });

    const result = await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "15000",
        medio_pago: "otro",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo registrar el cobro.",
    });
    const compensacion = db.consultas("cobros")[1];
    expect(compensacion.delete).toHaveBeenCalled();
    expect(compensacion.eq).toHaveBeenCalledWith("id", "cobro-1");
    expect(compensacion.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).not.toHaveBeenCalled();
  });

  it("rechaza un cliente de otro negocio sin insertar el cobro", async () => {
    db.encolar("clientes", { data: null, error: null });

    const result = await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-ajeno",
        monto: "15000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({
      ok: false,
      error: "No se pudo registrar el cobro.",
    });
    expect(db.consultas("cobros")).toHaveLength(0);
  });

  it("usa la frecuencia del cliente (semana) para calcular el vencimiento", async () => {
    db.encolar("clientes", {
      data: {
        vence: "2026-09-20",
        frecuencia_unidad: "semana",
        frecuencia_intervalo: 2,
      },
      error: null,
    });
    db.encolar("cobros", { data: { id: "cobro-f" }, error: null });
    db.encolar("clientes", { data: null, error: null });

    await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "15000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    // El vence ya pasó: la base es hoy (25/09) + 2 semanas.
    expect(db.consultas("clientes")[1].update).toHaveBeenCalledWith({
      vence: "2026-10-09",
      estado: "activo",
    });
  });

  it("validación zod: medio de pago, monto y fecha inválidos no tocan datos", async () => {
    const medioMalo = await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "15000",
        medio_pago: "bitcoin",
        fecha: "2026-09-25",
      }),
    );
    const montoCero = await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "0",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );
    const sinFecha = await registrarCobro(
      { ok: false },
      fd({
        slug: "gym-test",
        cliente_id: "cliente-1",
        monto: "15000",
        medio_pago: "efectivo",
        fecha: "",
      }),
    );

    expect(medioMalo).toEqual({ ok: false, error: "Datos inválidos." });
    expect(montoCero).toEqual({ ok: false, error: "Datos inválidos." });
    expect(sinFecha).toEqual({ ok: false, error: "Datos inválidos." });
    expect(mockRequireNegocio).not.toHaveBeenCalled();
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("registrarCobroContexto (turno / equipo, cliente opcional)", () => {
  const TURNO_ID = "b3087001-8239-4d11-9440-6c9016a84297";
  const EQUIPO_ID = "bbdb8112-1179-4bdf-9b24-c8cf56917ccc";
  const CLIENTE_ID = "c1a3f6a0-0b1e-4c7d-8e2f-123456789abc";

  /** Cola de un turno válido: turno confirmado + sin cobros + insert. */
  function encolarTurno() {
    db.encolar("turnos", {
      data: { estado: "confirmado" },
      error: null,
    });
    db.encolar("cobros", { data: [], error: null });
    db.encolar("cobros", { data: null, error: null });
  }

  /** Cola de un equipo válido: equipo con presupuesto + cobros + insert. */
  function encolarEquipo(presupuesto = 50000, cobros: unknown[] = []) {
    db.encolar("equipos", {
      data: { id: EQUIPO_ID, presupuesto },
      error: null,
    });
    db.encolar("cobros", { data: cobros, error: null });
  }

  it("cobra un turno sin cliente: cliente_id null y turno_id", async () => {
    encolarTurno();

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: TURNO_ID,
        monto: "12000",
        concepto: "Corte",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith({
      negocio_id: NEGOCIO.id,
      cliente_id: null,
      turno_id: TURNO_ID,
      equipo_id: null,
      monto: 12000,
      concepto: "Corte",
      medio_pago: "efectivo",
      fecha: "2026-09-25",
    });
    expect(mockRevalidatePath).toHaveBeenCalledWith("/pelo-test/gestion");
  });

  it("cobra un equipo con cliente sin tocar el plan/vence", async () => {
    encolarEquipo(50000);
    db.encolar("clientes", { data: { id: CLIENTE_ID }, error: null });
    db.encolar("cobros", { data: null, error: null }); // insert

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        cliente_id: CLIENTE_ID,
        monto: "35000",
        medio_pago: "transferencia",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith(
      expect.objectContaining({
        cliente_id: CLIENTE_ID,
        equipo_id: EQUIPO_ID,
        turno_id: null,
        monto: 35000,
      }),
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      "/taller-test/reparaciones",
    );
  });

  it("acepta tarjeta en un cobro de turno", async () => {
    encolarTurno();

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: TURNO_ID,
        monto: "12000",
        medio_pago: "tarjeta",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith(
      expect.objectContaining({ turno_id: TURNO_ID, medio_pago: "tarjeta" }),
    );
  });

  it("acepta tarjeta en un cobro de equipo", async () => {
    encolarEquipo(50000);
    db.encolar("cobros", { data: null, error: null });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        monto: "35000",
        medio_pago: "tarjeta",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith(
      expect.objectContaining({ equipo_id: EQUIPO_ID, medio_pago: "tarjeta" }),
    );
  });

  it("rechaza un turno cancelado", async () => {
    db.encolar("turnos", {
      data: { estado: "cancelado" },
      error: null,
    });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: TURNO_ID,
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No se puede cobrar un turno cancelado.");
    expect(db.consultas("cobros")).toHaveLength(0);
  });

  it("rechaza cobrar dos veces el mismo turno", async () => {
    db.encolar("turnos", { data: { estado: "confirmado" }, error: null });
    db.encolar("cobros", { data: [{ id: "cobro-1" }], error: null });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: TURNO_ID,
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("Este turno ya está cobrado.");
    expect(db.consultas("cobros")).toHaveLength(1); // solo el select
  });

  it("si el 23505 menciona uq_cobros_turno, avisa que el turno ya está cobrado", async () => {
    db.encolar("turnos", { data: { estado: "confirmado" }, error: null });
    db.encolar("cobros", { data: [], error: null }); // pre-check sin cobros
    db.encolar("cobros", {
      data: null,
      error: errorPostgrest(
        'duplicate key value violates unique constraint "uq_cobros_turno"',
        "23505",
      ),
    });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: TURNO_ID,
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: false, error: "Este turno ya está cobrado." });
  });

  it("un 23505 por otra restricción mantiene el mensaje genérico", async () => {
    db.encolar("turnos", { data: { estado: "confirmado" }, error: null });
    db.encolar("cobros", { data: [], error: null });
    db.encolar("cobros", {
      data: null,
      error: errorPostgrest(
        'duplicate key value violates unique constraint "cobros_pkey"',
        "23505",
      ),
    });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: TURNO_ID,
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result).toEqual({ ok: false, error: "Ese cobro ya se registró" });
  });

  it("rechaza un equipo de otro negocio", async () => {
    db.encolar("equipos", { data: null, error: null });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        monto: "35000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No se encontró el equipo.");
    expect(db.consultas("cobros")).toHaveLength(0);
  });

  it("rechaza un monto mayor al saldo del equipo", async () => {
    db.encolar("equipos", {
      data: { id: EQUIPO_ID, presupuesto: 10000 },
      error: null,
    });
    db.encolar("cobros", { data: [{ monto: 5000 }], error: null });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: EQUIPO_ID,
        monto: "8000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("El monto supera el saldo pendiente.");
    expect(db.consultas("cobros")).toHaveLength(1); // solo el select
  });

  it("rechaza un cliente de otro negocio", async () => {
    db.encolar("clientes", { data: null, error: null });

    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        cliente_id: CLIENTE_ID,
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toBe("No se encontró el cliente.");
    expect(db.consultas("cobros")).toHaveLength(0);
  });

  it("sin cliente/turno/equipo no inserta nada", async () => {
    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );

    expect(result.ok).toBe(false);
    expect(mockFrom).not.toHaveBeenCalled();
  });

  it("id con formato inválido no toca datos", async () => {
    const result = await registrarCobroContexto(
      { ok: false },
      fd({
        slug: "pelo-test",
        turno_id: "no-es-uuid",
        monto: "12000",
        medio_pago: "efectivo",
        fecha: "2026-09-25",
      }),
    );
    expect(result.ok).toBe(false);
    expect(mockFrom).not.toHaveBeenCalled();
  });
});

describe("registrarCobro · idempotencia por cobro_id", () => {
  const COBRO_ID = "11111111-1111-4111-8111-111111111111";
  const DATOS = {
    slug: "gym-test",
    cliente_id: "cliente-1",
    monto: "15000",
    medio_pago: "efectivo",
    fecha: "2026-09-25",
    cobro_id: COBRO_ID,
  };
  const CLIENTE = {
    vence: "2026-09-01",
    frecuencia_unidad: "mes",
    frecuencia_intervalo: 1,
  };

  it("un segundo insert con el mismo id no mueve el vencimiento", async () => {
    db.encolar("clientes", { data: CLIENTE, error: null });
    db.encolar("cobros", { data: { id: COBRO_ID }, error: null });
    db.encolar("clientes", { data: null, error: null });

    const first = await registrarCobro({ ok: false }, fd(DATOS));
    expect(first).toEqual({ ok: true });

    db.encolar("clientes", { data: CLIENTE, error: null });
    db.encolar("cobros", {
      data: null,
      error: errorPostgrest("duplicate key value", "23505"),
    });

    const second = await registrarCobro({ ok: false }, fd(DATOS));
    expect(second).toEqual({ ok: false, error: "Ese cobro ya se registró" });

    const updates = db
      .consultas("clientes")
      .filter((c) => c.update.mock.calls.length > 0);
    expect(updates).toHaveLength(1);
  });
});

describe("registrarCobro · cuota congelada (Fase 4)", () => {
  const DATOS = {
    slug: "gym-test",
    cliente_id: "cliente-1",
    monto: "15000",
    medio_pago: "efectivo",
    fecha: "2026-09-25",
  };
  const CLIENTE = {
    vence: "2026-08-01",
    frecuencia_unidad: "mes",
    frecuencia_intervalo: 1,
  };

  it("bloquea el cobro de una cuota congelada", async () => {
    db.encolar("clientes", { data: CLIENTE, error: null });
    db.encolar("gym_alumnos", {
      data: { congelado_desde: "2026-09-01" },
      error: null,
    });

    const result = await registrarCobro({ ok: false }, fd(DATOS));

    expect(result).toEqual({ ok: false, error: "Descongelá primero." });
    expect(db.consultas("cobros")).toHaveLength(0);
    expect(mockRevalidatePath).not.toHaveBeenCalled();
    // La verificación queda scopeada al negocio.
    const guard = db.consultas("gym_alumnos")[0];
    expect(guard.eq).toHaveBeenCalledWith("cliente_id", "cliente-1");
    expect(guard.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
  });

  it("permite el cobro cuando la cuota no está congelada", async () => {
    db.encolar("clientes", { data: CLIENTE, error: null });
    db.encolar("gym_alumnos", {
      data: { congelado_desde: null },
      error: null,
    });
    db.encolar("cobros", { data: { id: "cobro-1" }, error: null });
    db.encolar("clientes", { data: null, error: null });

    const result = await registrarCobro({ ok: false }, fd(DATOS));

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[0].insert).toHaveBeenCalled();
  });

  it("si la columna todavía no existe (error) no bloquea el cobro", async () => {
    db.encolar("clientes", { data: CLIENTE, error: null });
    db.encolar("gym_alumnos", {
      data: null,
      error: errorPostgrest("column congelado_desde does not exist", "42703"),
    });
    db.encolar("cobros", { data: { id: "cobro-1" }, error: null });
    db.encolar("clientes", { data: null, error: null });

    const result = await registrarCobro({ ok: false }, fd(DATOS));

    expect(result).toEqual({ ok: true });
  });
});
