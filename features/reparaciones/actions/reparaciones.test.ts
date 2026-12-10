// features/reparaciones/actions/reparaciones.test.ts
//
// Tests de la regla de entrega: un equipo solo pasa a `entregado` si el saldo
// (presupuesto − Σ cobros con su equipo_id) es 0 o si el dueño confirmó
// explícitamente "Entregar con deuda". La validación vive en la Server Action,
// así que ningún camino de la UI puede saltearla. Sin DB real: se mockea el
// query builder fluido (lib/testing/supabase-query-mock).

import { describe, expect, it, vi, beforeEach, afterEach } from "vitest";

const { mockFrom, mockRequireMembership, mockRevalidatePath, mockRpc } =
  vi.hoisted(() => ({
    mockFrom: vi.fn(),
    mockRequireMembership: vi.fn(),
    mockRevalidatePath: vi.fn(),
    mockRpc: vi.fn(),
  }));

vi.mock("@/lib/supabase/server", () => ({
  createClient: vi.fn().mockResolvedValue({ from: mockFrom, rpc: mockRpc }),
}));

vi.mock("@/lib/auth/dal", () => ({
  requireMembership: mockRequireMembership,
}));

vi.mock("next/cache", () => ({
  revalidatePath: mockRevalidatePath,
}));

import {
  prepararMockSupabase,
  type SupabaseMock,
} from "@/lib/testing/supabase-query-mock";
import {
  asignarTecnico,
  cambiarEstado,
  cobrarYEntregar,
  crearReparacion,
  entregarEquipo,
  guardarPresupuesto,
  registrarCobroReparacion,
} from "./reparaciones";

const NEGOCIO = {
  id: "negocio-1",
  nombre: "Taller Test",
  slug: "taller-test",
  rubro: "servicio_tecnico",
  created_at: "2026-01-01T00:00:00Z",
};

const EQUIPO = {
  id: "equipo-1",
  negocio_id: "negocio-1",
  cliente_id: "cliente-1",
  numero_orden: "0001",
  categoria: "Notebook",
  marca: "Samsung",
  modelo: "Galaxy Book",
  numero_serie: null,
  problema_reportado: "No enciende",
  accesorios: null,
  fecha_ingreso: "2026-09-20T12:00:00Z",
  fecha_estimada_entrega: null,
  estado: "listo_para_retirar",
  tecnico_asignado: null,
  presupuesto: 47000,
  presupuesto_aceptado: null,
  precio_final: null,
  fecha_entrega: null,
  observaciones_internas: null,
  created_at: "2026-09-20T12:00:00Z",
  clientes: { nombre: "Ana", telefono: "5491100000000" },
};

/** FormData con las entradas dadas (helper del patrón del repo). */
function fd(entries: Record<string, string>): FormData {
  const form = new FormData();
  for (const [key, value] of Object.entries(entries)) form.set(key, value);
  return form;
}

let db: SupabaseMock;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ now: new Date("2026-09-25T12:00:00.000Z") });
  db = prepararMockSupabase(mockFrom);
  mockRequireMembership.mockResolvedValue(undefined);
  mockRpc.mockResolvedValue({ data: "0001", error: null });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Encola negocio + equipo (lectura) + cobros del equipo. */
function encolarLectura(
  equipo: Record<string, unknown>,
  cobros: Array<{ monto: number }>,
) {
  db.encolar("negocios", { data: NEGOCIO, error: null });
  db.encolar("equipos", { data: equipo, error: null });
  db.encolar("cobros", { data: cobros, error: null });
}

describe("entregarEquipo · regla de saldo", () => {
  it("no entrega con saldo pendiente sin confirmar 'Entregar con deuda'", async () => {
    encolarLectura(EQUIPO, [{ monto: 20000 }]);

    const result = await entregarEquipo(
      { ok: false },
      fd({ slug: "taller-test", equipo_id: "equipo-1" }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("saldo pendiente");
    // No se tocó el estado ni el historial.
    expect(db.consultas("equipos")).toHaveLength(1);
    expect(db.consultas("reparaciones_historial")).toHaveLength(0);
  });

  it("entrega con saldo 0 sin pedir confirmación", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", { data: EQUIPO, error: null });
    db.encolar("cobros", {
      data: [{ monto: 47000 }],
      error: null,
    });
    db.encolar("equipos", { data: null, error: null }); // update
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await entregarEquipo(
      { ok: false },
      fd({ slug: "taller-test", equipo_id: "equipo-1" }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("equipos")[1].update).toHaveBeenCalledWith(
      expect.objectContaining({ estado: "entregado" }),
    );
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      "/taller-test/reparaciones/equipo-1",
    );
  });

  it("con confirmación explícita entrega y deja la deuda registrada en el historial", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", { data: EQUIPO, error: null });
    db.encolar("cobros", { data: [{ monto: 20000 }], error: null });
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await entregarEquipo(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        con_deuda: "1",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(
      db.consultas("reparaciones_historial")[0].insert,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        estado_nuevo: "entregado",
        comentario: "Equipo entregado con deuda de $27000",
      }),
    );
  });

  it("un presupuesto vacío no bloquea la entrega", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", {
      data: { ...EQUIPO, presupuesto: null },
      error: null,
    });
    db.encolar("cobros", { data: [], error: null });
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await entregarEquipo(
      { ok: false },
      fd({ slug: "taller-test", equipo_id: "equipo-1" }),
    );

    expect(result).toEqual({ ok: true });
  });
});

describe("registrarCobroReparacion · señas y saldo", () => {
  it("registra una seña parcial con el concepto y el equipo", async () => {
    encolarLectura(EQUIPO, []);
    db.encolar("cobros", { data: null, error: null }); // insert

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "20000",
        medio_pago: "transferencia",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      cliente_id: "cliente-1",
      equipo_id: "equipo-1",
      monto: 20000,
      concepto: "Reparación N° 0001",
      medio_pago: "transferencia",
      fecha: "2026-09-25",
    });
  });

  it("registra el saldo completo restante", async () => {
    encolarLectura(EQUIPO, [{ monto: 20000 }]);
    db.encolar("cobros", { data: null, error: null });

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "27000",
        medio_pago: "efectivo",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith(
      expect.objectContaining({ monto: 27000 }),
    );
  });

  it("rechaza un monto mayor al saldo pendiente", async () => {
    encolarLectura(EQUIPO, [{ monto: 20000 }]);

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "30000",
        medio_pago: "efectivo",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("saldo pendiente");
    expect(db.consultas("cobros")).toHaveLength(1); // solo el select
  });

  it("rechaza cobrar cuando no hay saldo", async () => {
    encolarLectura(EQUIPO, [{ monto: 47000 }]);

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "1000",
        medio_pago: "efectivo",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("No hay saldo");
  });

  it("permite cobrar el saldo de un equipo ya entregado", async () => {
    encolarLectura({ ...EQUIPO, estado: "entregado" }, [{ monto: 20000 }]);
    db.encolar("cobros", { data: null, error: null });

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "27000",
        medio_pago: "efectivo",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith(
      expect.objectContaining({ monto: 27000 }),
    );
  });
});

describe("guardarPresupuesto · estados terminales", () => {
  const ERROR =
    "No se puede modificar el presupuesto de un equipo entregado o sin reparación.";

  it("rechaza modificar el presupuesto de un equipo entregado sin escribir nada", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", {
      data: { ...EQUIPO, estado: "entregado" },
      error: null,
    });

    const result = await guardarPresupuesto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "15000",
        modo: "guardar",
      }),
    );

    expect(result).toEqual({ ok: false, error: ERROR });
    // Solo la lectura del equipo: no hubo update ni historial.
    expect(db.consultas("equipos")).toHaveLength(1);
    expect(db.consultas("reparaciones_historial")).toHaveLength(0);
  });

  it("rechaza modificar el presupuesto de un equipo sin reparación sin escribir nada", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", {
      data: { ...EQUIPO, estado: "sin_reparacion" },
      error: null,
    });

    const result = await guardarPresupuesto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "15000",
        modo: "guardar",
      }),
    );

    expect(result).toEqual({ ok: false, error: ERROR });
    expect(db.consultas("equipos")).toHaveLength(1);
    expect(db.consultas("reparaciones_historial")).toHaveLength(0);
  });

  it("recibido sí permite guardar el presupuesto", async () => {
    encolarLectura({ ...EQUIPO, estado: "recibido", presupuesto: null }, []);
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await guardarPresupuesto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "15000",
        modo: "guardar",
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("equipos")[1].update).toHaveBeenCalledWith({
      presupuesto: 15000,
    });
  });
});

describe("guardarPresupuesto · guardar vs enviar", () => {
  const RECIBIDO = {
    ...EQUIPO,
    estado: "recibido" as const,
    presupuesto: null,
  };

  it("en 'recibido' guarda el presupuesto SIN cambiar el estado ni abrir WhatsApp", async () => {
    encolarLectura(RECIBIDO, []);
    db.encolar("equipos", { data: null, error: null }); // update
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await guardarPresupuesto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "15000",
        modo: "guardar",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toBeUndefined();
    expect(db.consultas("equipos")[1].update).toHaveBeenCalledWith({
      presupuesto: 15000,
    });
    expect(
      db.consultas("reparaciones_historial")[0].insert,
    ).toHaveBeenCalledWith(
      expect.objectContaining({
        estado_nuevo: "recibido",
        comentario: "Presupuesto cargado: $15000",
      }),
    );
  });

  it("'enviar' desde 'recibido' (transición inválida) guarda y avisa", async () => {
    encolarLectura(RECIBIDO, []);
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await guardarPresupuesto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "15000",
        modo: "enviar",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toBeUndefined();
    expect(result.aviso).toMatch(/No se pudo enviar/);
    expect(db.consultas("equipos")[1].update).toHaveBeenCalledWith({
      presupuesto: 15000,
    });
  });

  it("'enviar' desde 'en_diagnostico' transiciona y arma el WhatsApp", async () => {
    encolarLectura(
      { ...EQUIPO, estado: "en_diagnostico", presupuesto: null },
      [],
    );
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await guardarPresupuesto(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "15000",
        modo: "enviar",
      }),
    );

    expect(result.ok).toBe(true);
    expect(result.waUrl).toContain("api.whatsapp.com");
    expect(db.consultas("equipos")[1].update).toHaveBeenCalledWith({
      presupuesto: 15000,
      estado: "presupuesto_enviado",
    });
    expect(
      db.consultas("reparaciones_historial")[0].insert,
    ).toHaveBeenCalledWith(
      expect.objectContaining({ estado_nuevo: "presupuesto_enviado" }),
    );
  });
});

describe("registrarCobroReparacion · cobrar revisión sin presupuesto", () => {
  const REVISION = {
    ...EQUIPO,
    estado: "recibido" as const,
    presupuesto: null,
  };

  it("cobra la revisión con monto libre y concepto 'Revisión N° orden'", async () => {
    encolarLectura(REVISION, []);
    db.encolar("cobros", { data: null, error: null }); // insert

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "8000",
        medio_pago: "efectivo",
        es_revision: "1",
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("cobros")[1].insert).toHaveBeenCalledWith(
      expect.objectContaining({
        equipo_id: "equipo-1",
        monto: 8000,
        concepto: "Revisión N° 0001",
      }),
    );
  });

  it("rechaza la revisión si el equipo ya tiene presupuesto", async () => {
    encolarLectura({ ...EQUIPO, estado: "recibido", presupuesto: 47000 }, []);

    const result = await registrarCobroReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        monto: "8000",
        medio_pago: "efectivo",
        es_revision: "1",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("revisión");
    expect(db.consultas("cobros")).toHaveLength(1); // solo el select
  });
});

describe("cobrarYEntregar · un solo cobro + entrega", () => {
  it("cobra el saldo restante UNA vez y marca entregado", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", { data: EQUIPO, error: null });
    db.encolar("cobros", { data: [{ monto: 20000 }], error: null });
    db.encolar("cobros", { data: { id: "cobro-nuevo" }, error: null });
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await cobrarYEntregar(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        medio_pago: "tarjeta",
      }),
    );

    expect(result).toEqual({ ok: true });
    const inserts = db
      .consultas("cobros")
      .filter((consulta) => consulta.insert.mock.calls.length > 0);
    expect(inserts).toHaveLength(1);
    expect(inserts[0].insert).toHaveBeenCalledWith({
      negocio_id: "negocio-1",
      cliente_id: "cliente-1",
      equipo_id: "equipo-1",
      monto: 27000,
      concepto: "Reparación N° 0001",
      medio_pago: "tarjeta",
      fecha: "2026-09-25",
    });
    expect(db.consultas("equipos")[1].update).toHaveBeenCalledWith(
      expect.objectContaining({ estado: "entregado" }),
    );
  });

  it("con saldo 0 entrega sin registrar ningún cobro", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", { data: EQUIPO, error: null });
    db.encolar("cobros", { data: [{ monto: 47000 }], error: null });
    db.encolar("equipos", { data: null, error: null });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await cobrarYEntregar(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        medio_pago: "efectivo",
      }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("cobros")).toHaveLength(1); // solo el select
    expect(db.consultas("equipos")[1].update).toHaveBeenCalled();
  });
});

describe("cambiarEstado · no es un bypass de la entrega", () => {
  it("rechaza cambiar a 'entregado' desde el desplegable genérico", async () => {
    const result = await cambiarEstado(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        nuevo_estado: "entregado",
      }),
    );

    expect(result.ok).toBe(false);
    expect(result.error).toContain("flujo de entrega");
    // Ni siquiera se llegó a leer el equipo / actualizar.
    expect(db.consultas("equipos")).toHaveLength(0);
    expect(db.consultas("negocios")).toHaveLength(0);
  });
});

describe("crearReparacion · técnico (Ronda 5)", () => {
  const TEC_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  it("inserta tecnico_id y espeja el nombre en tecnico_asignado (scopeado)", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("profesionales", {
      data: { nombre: "Ciro Técnico" },
      error: null,
    });
    db.encolar("equipos", {
      data: { id: "equipo-1", acceso_token: "tok" },
      error: null,
    });
    db.encolar("reparaciones_historial", { data: null, error: null });

    const result = await crearReparacion(
      { ok: false },
      fd({
        slug: "taller-test",
        categoria: "Notebook",
        problema_reportado: "No enciende",
        tecnico_id: TEC_ID,
      }),
    );

    expect(result.ok).toBe(true);
    expect(db.consultas("profesionales")[0].eq).toHaveBeenCalledWith(
      "id",
      TEC_ID,
    );
    expect(db.consultas("profesionales")[0].eq).toHaveBeenCalledWith(
      "negocio_id",
      "negocio-1",
    );
    expect(db.consultas("equipos")[0].insert).toHaveBeenCalledWith(
      expect.objectContaining({
        negocio_id: "negocio-1",
        tecnico_id: TEC_ID,
        tecnico_asignado: "Ciro Técnico",
      }),
    );
  });
});

describe("asignarTecnico · Ronda 5", () => {
  const TEC_ID = "cccccccc-cccc-4ccc-8ccc-cccccccccccc";

  it("actualiza tecnico_id + nombre, scopeado al negocio", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("profesionales", { data: { nombre: "Ciro" }, error: null });
    db.encolar("equipos", { data: null, error: null });

    const result = await asignarTecnico(
      { ok: false },
      fd({
        slug: "taller-test",
        equipo_id: "equipo-1",
        tecnico_id: TEC_ID,
      }),
    );

    expect(result).toEqual({ ok: true });
    const consulta = db.consultas("equipos")[0];
    expect(consulta.update).toHaveBeenCalledWith({
      tecnico_id: TEC_ID,
      tecnico_asignado: "Ciro",
    });
    expect(consulta.eq).toHaveBeenCalledWith("id", "equipo-1");
    expect(consulta.eq).toHaveBeenCalledWith("negocio_id", "negocio-1");
    expect(mockRevalidatePath).toHaveBeenCalledWith(
      "/taller-test/reparaciones/equipo-1",
    );
  });

  it("sin tecnico_id limpia la asignación sin consultar profesionales", async () => {
    db.encolar("negocios", { data: NEGOCIO, error: null });
    db.encolar("equipos", { data: null, error: null });

    const result = await asignarTecnico(
      { ok: false },
      fd({ slug: "taller-test", equipo_id: "equipo-1", tecnico_id: "" }),
    );

    expect(result).toEqual({ ok: true });
    expect(db.consultas("profesionales")).toHaveLength(0);
    expect(db.consultas("equipos")[0].update).toHaveBeenCalledWith({
      tecnico_id: null,
      tecnico_asignado: null,
    });
  });
});
