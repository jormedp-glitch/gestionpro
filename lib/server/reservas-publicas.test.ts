// lib/server/reservas-publicas.test.ts
//
// Tests de la lectura pública de /[slug]/reservar (Ronda 10): apagada por
// defecto, rubro habilitado, interruptor booleano real (nunca texto), catálogo
// de servicios/profesionales activos y fecha tope de 30 días.

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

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
import { diasEntreFechas } from "@/lib/domain/agenda";
import { getPaginaReservas } from "./reservas-publicas";

let db: SupabaseMock;

const NEGOCIO_PELU = {
  id: "neg-1",
  nombre: "Pelu Test",
  slug: "pelu",
  rubro: "peluqueria",
  config: {
    reservas_online: true,
    color: "#12AB34",
    direccion: "Calle 1",
    whatsapp: "11 5555-1234",
  },
};

beforeEach(() => {
  vi.clearAllMocks();
  mockCreateClient.mockReturnValue({ from: mockFrom });
  db = prepararMockSupabase(mockFrom);
});

afterEach(() => {
  vi.restoreAllMocks();
});

describe("getPaginaReservas", () => {
  it("apagada por defecto (sin reservas_online) → null", async () => {
    db.encolar("negocios", {
      data: { ...NEGOCIO_PELU, config: {} },
      error: null,
    });
    expect(await getPaginaReservas("pelu")).toBeNull();
  });

  it("un string 'true' NO enciende el interruptor (booleano real)", async () => {
    db.encolar("negocios", {
      data: {
        ...NEGOCIO_PELU,
        config: { reservas_online: "true" },
      },
      error: null,
    });
    expect(await getPaginaReservas("pelu")).toBeNull();
  });

  it("rubro sin reservas (taller) → null", async () => {
    db.encolar("negocios", {
      data: { ...NEGOCIO_PELU, rubro: "servicio_tecnico" },
      error: null,
    });
    expect(await getPaginaReservas("pelu")).toBeNull();
  });

  it("peluquería activa: expone servicios, profesionales y ventana de 30 días", async () => {
    db.encolar("negocios", { data: NEGOCIO_PELU, error: null });
    db.encolar("servicios", {
      data: [
        {
          id: "s1",
          nombre: "Corte",
          duracion_min: 30,
          precio: 5000,
          puesto_tipo: "silla",
        },
        {
          id: "s2",
          nombre: "Peinado",
          duracion_min: null,
          precio: 0,
          puesto_tipo: "otro-raro",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", {
      data: [{ id: "p1", nombre: "Ana", foto_url: null }],
      error: null,
    });

    const pagina = await getPaginaReservas("pelu");

    expect(pagina).not.toBeNull();
    expect(pagina?.negocioNombre).toBe("Pelu Test");
    expect(pagina?.color).toBe("#12ab34");
    expect(pagina?.logoUrl).toBeNull();
    expect(pagina?.direccion).toBe("Calle 1");
    expect(pagina?.whatsapp).toBe("11 5555-1234");
    expect(pagina?.config.pideProfesional).toBe(true);
    expect(pagina?.horarios).toBeNull();
    expect(pagina?.servicios).toEqual([
      {
        id: "s1",
        nombre: "Corte",
        duracion_min: 30,
        precio: 5000,
        puesto_tipo: "silla",
      },
      {
        id: "s2",
        nombre: "Peinado",
        duracion_min: null,
        precio: 0,
        puesto_tipo: null,
      },
    ]);
    expect(pagina?.profesionales).toEqual([
      { id: "p1", nombre: "Ana", foto_url: null },
    ]);
    expect(diasEntreFechas(pagina!.fechaMin, pagina!.fechaMax)).toBe(30);
    // Nunca expone datos que no sean públicos.
    expect(JSON.stringify(pagina)).not.toContain('telefono"');
  });

  it("profe activo: no pide profesional y no consulta profesionales", async () => {
    db.encolar("negocios", {
      data: {
        ...NEGOCIO_PELU,
        rubro: "profesor",
        config: { reservas_online: true },
      },
      error: null,
    });
    db.encolar("servicios", {
      data: [
        {
          id: "s1",
          nombre: "Sesión 1 a 1",
          duracion_min: 60,
          precio: 0,
          puesto_tipo: null,
        },
      ],
      error: null,
    });

    const pagina = await getPaginaReservas("profe");

    expect(pagina).not.toBeNull();
    expect(pagina?.config.etiquetaServicio).toBe("Tipo de sesión");
    expect(pagina?.config.pideProfesional).toBe(false);
    expect(pagina?.config.bloqueos.clases).toBe(true);
    expect(pagina?.profesionales).toEqual([]);
    expect(db.consultas("profesionales")).toHaveLength(0);
  });

  it("expone logoUrl válido (http/https) y descarta una URL inválida", async () => {
    const servicios = [
      {
        id: "s1",
        nombre: "Corte",
        duracion_min: 30,
        precio: 5000,
        puesto_tipo: "silla",
      },
    ];
    // Logo válido.
    db.encolar("negocios", {
      data: {
        ...NEGOCIO_PELU,
        config: {
          ...NEGOCIO_PELU.config,
          logoUrl: "https://cdn.test/logo.png",
        },
      },
      error: null,
    });
    db.encolar("servicios", { data: servicios, error: null });
    db.encolar("profesionales", { data: [], error: null });
    const conLogo = await getPaginaReservas("pelu");
    expect(conLogo?.logoUrl).toBe("https://cdn.test/logo.png");

    // URL inválida → null.
    db.encolar("negocios", {
      data: {
        ...NEGOCIO_PELU,
        config: {
          ...NEGOCIO_PELU.config,
          logoUrl: "javascript:alert(1)",
        },
      },
      error: null,
    });
    db.encolar("servicios", { data: servicios, error: null });
    db.encolar("profesionales", { data: [], error: null });
    const conLogoInvalido = await getPaginaReservas("pelu");
    expect(conLogoInvalido?.logoUrl).toBeNull();
  });

  it("activa pero sin servicios activos (query OK, 0 filas) → null", async () => {
    db.encolar("negocios", { data: NEGOCIO_PELU, error: null });
    db.encolar("servicios", { data: [], error: null });
    db.encolar("profesionales", { data: [], error: null });
    expect(await getPaginaReservas("pelu")).toBeNull();
  });

  it("error de permisos al leer servicios: LANZA (no dice 'no recibe reservas')", async () => {
    db.encolar("negocios", { data: NEGOCIO_PELU, error: null });
    db.encolar("servicios", {
      data: null,
      error: errorPostgrest("permission denied for table servicios", "42501"),
    });
    db.encolar("profesionales", { data: [], error: null });

    await expect(getPaginaReservas("pelu")).rejects.toThrow(/servicios/i);
  });

  it("error al leer profesionales: LANZA en vez de ocultar la página", async () => {
    db.encolar("negocios", { data: NEGOCIO_PELU, error: null });
    db.encolar("servicios", {
      data: [
        {
          id: "s1",
          nombre: "Corte",
          duracion_min: 30,
          precio: 5000,
          puesto_tipo: "silla",
        },
      ],
      error: null,
    });
    db.encolar("profesionales", {
      data: null,
      error: errorPostgrest(
        "permission denied for table profesionales",
        "42501",
      ),
    });

    await expect(getPaginaReservas("pelu")).rejects.toThrow(/profesionales/i);
  });
});
