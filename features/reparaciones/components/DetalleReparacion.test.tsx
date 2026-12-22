// features/reparaciones/components/DetalleReparacion.test.tsx
//
// Test de la integración reparación → turno (#180): el botón "Agendar
// retiro/entrega" abre el modal de turno con cliente, teléfono, servicio y
// notas prellenados desde el equipo. Se renderiza el componente real con las
// Server Actions y el router mockeados (mismo patrón que
// NegocioShell.test.tsx) y el modal de turno REAL, para verificar el prefill
// de punta a punta sin tocar la base.

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ back: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
}));
vi.mock("@/features/reparaciones/actions/reparaciones", () => ({
  agregarRepuesto: vi.fn(),
  asignarTecnico: vi.fn(),
  cobrarYEntregar: vi.fn(),
  eliminarRepuesto: vi.fn(),
  entregarEquipo: vi.fn(),
  guardarPresupuesto: vi.fn(),
  registrarCobroReparacion: vi.fn(),
  cambiarEstado: vi.fn(),
}));
// El modal de turno importa ambas acciones (#190): se mockean las dos para
// que useActionState reciba funciones aunque el test solo use el alta.
vi.mock("@/features/turnos/actions/turnos", () => ({
  actualizarTurno: vi.fn(),
  crearTurno: vi.fn(),
}));
// Fase 2: el bloque de fotos importa Server Actions de fotos y el uploader
// (que a su vez importa la action de subida, server-only). Se mockean para que
// el test del detalle no arrastre la frontera server.
vi.mock("@/features/reparaciones/actions/fotos", () => ({
  agregarFotoEquipo: vi.fn(),
  eliminarFotoEquipo: vi.fn(),
}));
vi.mock("@/features/media/components/SubirArchivo", () => ({
  SubirArchivo: () => null,
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));

import { toast } from "@/lib/ui/toast";

import { DetalleReparacion } from "./DetalleReparacion";
import {
  cambiarEstado,
  cobrarYEntregar,
  entregarEquipo,
  registrarCobroReparacion,
} from "@/features/reparaciones/actions/reparaciones";
import type { EquipoConCliente } from "@/features/reparaciones/data/reparaciones";
import type { Cobro } from "@/features/cobros/data/cobros";

function cobro(parcial: Partial<Cobro> & Pick<Cobro, "monto">): Cobro {
  return {
    id: "cobro-1",
    negocio_id: "negocio-1",
    cliente_id: "cliente-1",
    turno_id: null,
    equipo_id: "equipo-1",
    concepto: null,
    medio_pago: "efectivo",
    fecha: "2026-09-25",
    created_at: "2026-09-25T12:00:00Z",
    ...parcial,
  };
}

const EQUIPO: EquipoConCliente = {
  id: "equipo-1",
  negocio_id: "negocio-1",
  cliente_id: "cliente-1",
  servicio_id: null,
  numero_orden: "0042",
  acceso_token: "token-abc",
  categoria: "Notebook",
  marca: "Lenovo",
  modelo: "IdeaPad 3",
  numero_serie: null,
  problema_reportado: "No enciende",
  accesorios: null,
  fecha_ingreso: "2026-09-20T10:00:00Z",
  fecha_estimada_entrega: null,
  estado: "en_reparacion",
  tecnico_asignado: null,
  tecnico_id: null,
  presupuesto: null,
  presupuesto_aceptado: null,
  precio_final: null,
  fecha_entrega: null,
  observaciones_internas: null,
  created_at: "2026-09-20T10:00:00Z",
  clientes: { nombre: "Ana Pérez", telefono: "5491112345678" },
};

// Link que arma el componente con el origin de jsdom (http://localhost:3000).
const LINK_SEGUIMIENTO = `${window.location.origin}/taller-test/seguimiento/0042?token=token-abc`;

function renderDetalle(
  equipo: EquipoConCliente = EQUIPO,
  cobros: Cobro[] = [],
) {
  return render(
    <DetalleReparacion
      slug="taller-test"
      rubro="servicio_tecnico"
      equipo={equipo}
      historial={[]}
      repuestos={[]}
      cobros={cobros}
      servicios={[]}
      profesionales={[]}
      fotos={[]}
    />,
  );
}

describe("DetalleReparacion (fechas visibles)", () => {
  it("muestra la entrega estimada como dd/mm/yyyy y nunca ISO", () => {
    renderDetalle({ ...EQUIPO, fecha_estimada_entrega: "2026-12-10" });

    expect(screen.getByText("10/12/2026")).toBeInTheDocument();
    expect(screen.queryByText("2026-12-10")).not.toBeInTheDocument();
  });
});

describe("DetalleReparacion (#180: agendar turno desde la reparación)", () => {
  it("el botón abre el modal con los valores prellenados del equipo", async () => {
    const user = userEvent.setup();
    render(
      <DetalleReparacion
        slug="taller-test"
        rubro="servicio_tecnico"
        equipo={EQUIPO}
        historial={[]}
        repuestos={[]}
        cobros={[]}
        servicios={[]}
        profesionales={[]}
        fotos={[]}
      />,
    );

    expect(screen.queryByText("📅 Nuevo Turno")).not.toBeInTheDocument();

    await user.click(
      screen.getByRole("button", { name: /Agendar retiro\/entrega/ }),
    );

    expect(screen.getByText("📅 Nuevo Turno")).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Nombre del cliente")).toHaveValue(
      "Ana Pérez",
    );
    expect(screen.getByPlaceholderText(/Teléfono/)).toHaveValue(
      "5491112345678",
    );
    expect(screen.getByLabelText("Servicio del turno")).toHaveValue(
      "Retiro/Entrega Notebook Lenovo IdeaPad 3",
    );
    expect(screen.getByPlaceholderText("Notas (opcional)")).toHaveValue(
      "Reparación 0042",
    );
  });
});

describe("DetalleReparacion (#185: reenviar/copiar link de seguimiento)", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("Enviar seguimiento abre WhatsApp con el link tokenizado", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    renderDetalle();

    await user.click(
      screen.getByRole("button", { name: /Enviar seguimiento/ }),
    );

    expect(openSpy).toHaveBeenCalledTimes(1);
    const [url, target] = openSpy.mock.calls[0];
    expect(target).toBe("_blank");
    expect(String(url)).toContain(
      "https://api.whatsapp.com/send/?phone=5491112345678",
    );
    expect(decodeURIComponent(String(url))).toContain(LINK_SEGUIMIENTO);
  });

  it("Copiar link copia el link tokenizado y avisa por toast", async () => {
    const user = userEvent.setup();
    // jsdom no implementa navigator.clipboard: se mockea DESPUÉS de setup()
    // porque user-event reinstala su propio stub al configurarse.
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    renderDetalle();

    await user.click(screen.getByRole("button", { name: /Copiar link/ }));

    expect(writeText).toHaveBeenCalledWith(LINK_SEGUIMIENTO);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Link copiado ✓", { duration: 3000 }),
    );
  });

  it("si el clipboard falla avisa que no se pudo copiar", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockRejectedValue(new Error("sin permisos"));
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });
    renderDetalle();

    await user.click(screen.getByRole("button", { name: /Copiar link/ }));

    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("No se pudo copiar el link", {
        duration: 3000,
      }),
    );
  });

  it("sin teléfono no hay Enviar seguimiento pero sí Copiar link", () => {
    renderDetalle({
      ...EQUIPO,
      clientes: { nombre: "Ana Pérez", telefono: "" },
    });

    expect(
      screen.queryByRole("button", { name: /Enviar seguimiento/ }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Copiar link/ }),
    ).toBeInTheDocument();
  });
});

describe("DetalleReparacion (presupuesto y estado de cobro)", () => {
  const CON_PRESUPUESTO = { ...EQUIPO, presupuesto: 47000 };

  it("sin cobros muestra 'Pendiente $X'", () => {
    renderDetalle(CON_PRESUPUESTO);

    expect(screen.getByText("Pendiente $47.000")).toBeInTheDocument();
  });

  it("con una seña muestra 'Seña $A · saldo $B'", () => {
    renderDetalle(CON_PRESUPUESTO, [cobro({ monto: 20000 })]);

    expect(
      screen.getByText("Seña $20.000 · saldo $27.000"),
    ).toBeInTheDocument();
  });

  it("cobrado muestra el medio de pago y la fecha del último cobro", () => {
    renderDetalle(CON_PRESUPUESTO, [
      cobro({
        id: "cobro-nuevo",
        monto: 47000,
        medio_pago: "transferencia",
        fecha: "2026-09-25",
      }),
    ]);

    expect(screen.getByText("Cobrado")).toBeInTheDocument();
    expect(
      screen.getByText(/Transferencia · 25\/09\/2026/),
    ).toBeInTheDocument();
  });

  it("sin presupuesto no muestra deuda", () => {
    renderDetalle({ ...EQUIPO, presupuesto: null });

    expect(screen.getByText("Sin presupuesto cargado")).toBeInTheDocument();
  });
});

describe("DetalleReparacion (botón Cobrar)", () => {
  it("abre el cobro con el saldo y permite registrar una seña", async () => {
    const user = userEvent.setup();
    let enviado: FormData | null = null;
    vi.mocked(registrarCobroReparacion).mockImplementation(
      async (_prev: unknown, formData: FormData) => {
        enviado = formData;
        return { ok: true };
      },
    );

    renderDetalle({ ...EQUIPO, presupuesto: 47000 });

    await user.click(screen.getByRole("button", { name: /💵 Cobrar/ }));

    const monto = screen.getByLabelText("Monto a cobrar");
    expect(monto).toHaveValue(47000);

    await user.clear(monto);
    await user.type(monto, "20000");
    await user.selectOptions(
      screen.getByLabelText("Medio de pago"),
      "transferencia",
    );

    await user.click(screen.getByRole("button", { name: "Cobrar" }));

    await waitFor(() => expect(registrarCobroReparacion).toHaveBeenCalled());
    const datos = enviado as FormData | null;
    expect(datos).not.toBeNull();
    expect(datos?.get("equipo_id")).toBe("equipo-1");
    expect(datos?.get("monto")).toBe("20000");
    expect(datos?.get("medio_pago")).toBe("transferencia");
  });

  it("no muestra Cobrar cuando el saldo es 0", () => {
    renderDetalle({ ...EQUIPO, presupuesto: 47000 }, [cobro({ monto: 47000 })]);

    expect(
      screen.queryByRole("button", { name: /💵 Cobrar/ }),
    ).not.toBeInTheDocument();
  });

  it("un equipo entregado con saldo muestra 'Cobrar saldo'", () => {
    renderDetalle({ ...EQUIPO, estado: "entregado", presupuesto: 47000 }, [
      cobro({ monto: 20000 }),
    ]);

    expect(
      screen.getByRole("button", { name: /Cobrar saldo/ }),
    ).toBeInTheDocument();
  });
});

describe("DetalleReparacion (punto 10: presupuesto en recibido)", () => {
  const RECIBIDO = {
    ...EQUIPO,
    estado: "recibido" as const,
    presupuesto: null,
  };

  it("en recibido ofrece '+ Cargar presupuesto' con Guardar y Guardar y enviar", async () => {
    const user = userEvent.setup();
    renderDetalle(RECIBIDO);

    await user.click(
      screen.getByRole("button", { name: /\+ Cargar presupuesto/ }),
    );

    expect(
      screen.getByRole("button", { name: "Guardar presupuesto" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar y enviar por WA" }),
    ).toBeInTheDocument();
  });
});

describe("DetalleReparacion (punto 11: cobrar revisión)", () => {
  const RECIBIDO = {
    ...EQUIPO,
    estado: "recibido" as const,
    presupuesto: null,
  };

  it("sin presupuesto en recibido cobra la revisión con monto libre", async () => {
    const user = userEvent.setup();
    let enviado: FormData | null = null;
    vi.mocked(registrarCobroReparacion).mockImplementation(
      async (_prev: unknown, formData: FormData) => {
        enviado = formData;
        return { ok: true };
      },
    );
    renderDetalle(RECIBIDO);

    await user.click(
      screen.getByRole("button", { name: /💵 Cobrar revisión/ }),
    );

    const monto = screen.getByLabelText("Monto a cobrar");
    await user.type(monto, "8000");
    await user.click(screen.getByRole("button", { name: "Cobrar revisión" }));

    await waitFor(() => expect(registrarCobroReparacion).toHaveBeenCalled());
    const datos = enviado as FormData | null;
    expect(datos?.get("es_revision")).toBe("1");
    expect(datos?.get("monto")).toBe("8000");
    expect(datos?.get("equipo_id")).toBe("equipo-1");
  });
});

describe("DetalleReparacion (flujo de entrega)", () => {
  const LISTO = {
    ...EQUIPO,
    estado: "listo_para_retirar" as const,
    presupuesto: 47000,
  };

  it("con saldo abre el cartel con Cobrar y entregar / Entregar con deuda / Cancelar", async () => {
    const user = userEvent.setup();
    renderDetalle(LISTO);

    await user.click(screen.getByRole("button", { name: /📦 Entregar/ }));

    expect(
      screen.getByRole("button", { name: /Cobrar y entregar/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Entregar con deuda/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cancelar" }),
    ).toBeInTheDocument();
  });

  it("'Entregar con deuda' pide una confirmación explícita", async () => {
    const user = userEvent.setup();
    renderDetalle(LISTO);

    await user.click(screen.getByRole("button", { name: /📦 Entregar/ }));
    await user.click(
      screen.getByRole("button", { name: /Entregar con deuda/ }),
    );

    expect(screen.getByText(/dejando una deuda de/)).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Sí, entregar con deuda/ }),
    ).toBeInTheDocument();
  });

  it("'Cobrar y entregar' abre el cobro del saldo y llama a la action combinada", async () => {
    const user = userEvent.setup();
    let enviado: FormData | null = null;
    vi.mocked(cobrarYEntregar).mockImplementation(
      async (_prev: unknown, formData: FormData) => {
        enviado = formData;
        return { ok: true };
      },
    );

    renderDetalle(LISTO);

    await user.click(screen.getByRole("button", { name: /📦 Entregar/ }));
    await user.click(screen.getByRole("button", { name: /Cobrar y entregar/ }));

    expect(
      screen.getByRole("heading", { name: /Cobrar y entregar/ }),
    ).toBeInTheDocument();
    expect(screen.getByLabelText("Monto a cobrar")).toHaveValue(47000);

    await user.click(screen.getByRole("button", { name: "Cobrar y entregar" }));

    await waitFor(() => expect(cobrarYEntregar).toHaveBeenCalled());
    const datos = enviado as FormData | null;
    expect(datos?.get("equipo_id")).toBe("equipo-1");
    expect(datos?.get("medio_pago")).toBe("efectivo");
  });

  it("con saldo 0 entrega directo, sin cartel de deuda", async () => {
    const user = userEvent.setup();
    vi.mocked(entregarEquipo).mockImplementation(async () => ({ ok: true }));

    renderDetalle(LISTO, [cobro({ monto: 47000 })]);

    await user.click(screen.getByRole("button", { name: /📦 Entregar/ }));

    await waitFor(() => expect(entregarEquipo).toHaveBeenCalled());
    expect(
      screen.queryByText(/¿Cómo querés continuar?/),
    ).not.toBeInTheDocument();
  });

  it("el desplegable 'Entregado' usa el flujo de entrega y no cambiarEstado", async () => {
    const user = userEvent.setup();
    vi.mocked(cambiarEstado).mockClear();

    renderDetalle(LISTO);

    await user.click(screen.getByRole("button", { name: "Cambiar" }));
    await user.click(screen.getByRole("combobox", { name: "Nuevo estado" }));
    await user.click(screen.getByRole("option", { name: "Entregado" }));
    await user.click(
      screen.getByRole("button", { name: "Continuar con la entrega" }),
    );

    // Abre el mismo cartel que el botón Entregar, con la regla de saldo.
    expect(screen.getByText(/¿Cómo querés continuar?/)).toBeInTheDocument();
    expect(cambiarEstado).not.toHaveBeenCalled();
  });
});
