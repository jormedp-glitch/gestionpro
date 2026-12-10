// features/gestion/components/GestionProfesor.test.tsx
//
// Módulo de profesor: alumnos con cuota/vence/estado, cobro en el contexto del
// alumno y sección interna de entrenamientos (sin pestaña Cobros).

import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/cobros/actions/cobros", () => ({
  registrarCobro: vi.fn(),
  registrarPagoAlumno: vi.fn(),
}));
vi.mock("@/features/gym/actions/alumnos", () => ({
  agregarAlumno: vi.fn(),
  actualizarAlumno: vi.fn(),
  eliminarAlumno: vi.fn(),
  regenerarCodigoAcceso: vi.fn(),
}));
vi.mock("@/features/gym/actions/congelamiento", () => ({
  congelarCuota: vi.fn(),
  descongelarCuota: vi.fn(),
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));
vi.mock("@/features/gym/components/RutinasGym", () => ({
  RutinasGym: () => <div data-testid="rutinas" />,
}));
vi.mock("@/features/gym/components/BibliotecaEjercicios", () => ({
  BibliotecaEjercicios: () => <div data-testid="biblioteca" />,
}));

import { GestionProfesor } from "./GestionProfesor";
import { registrarCobro } from "@/features/cobros/actions/cobros";
import {
  actualizarAlumno,
  eliminarAlumno,
} from "@/features/gym/actions/alumnos";
import { toast } from "@/lib/ui/toast";
import type {
  GymAlumno,
  GymAsignacion,
  GymRutina,
} from "@/features/gym/data/gym";

const HOY = "2026-09-25";

const ALUMNOS: GymAlumno[] = [
  {
    cliente_id: "c1",
    negocio_id: "negocio-1",
    objetivo: null,
    notas: null,
    altura_cm: null,
    fecha_nac: null,
    portal_token: "token-1",
    codigo_acceso: null,
    profesional_id: null,
    grupo: null,
    mensaje_video_url: null,
    congelado_desde: null,
    created_at: "2026-01-01T00:00:00Z",
    cliente: {
      nombre: "Ana",
      telefono: "11 5555-0000",
      email: null,
      plan: "Mensual",
      cuota: 15000,
      vence: "2026-10-10",
      estado: "activo",
      frecuencia_unidad: "mes",
      frecuencia_intervalo: 1,
    },
  },
  {
    cliente_id: "c2",
    negocio_id: "negocio-1",
    objetivo: null,
    notas: null,
    altura_cm: null,
    fecha_nac: null,
    portal_token: "token-2",
    codigo_acceso: null,
    profesional_id: null,
    grupo: null,
    mensaje_video_url: null,
    congelado_desde: null,
    created_at: "2026-01-02T00:00:00Z",
    cliente: {
      nombre: "Beto",
      telefono: null,
      email: null,
      plan: null,
      cuota: 10000,
      vence: "2026-09-01",
      estado: "activo",
      frecuencia_unidad: "mes",
      frecuencia_intervalo: 1,
    },
  },
];

const RUTINA: GymRutina = {
  id: "r1",
  negocio_id: "negocio-1",
  nombre: "Inicial QA",
  descripcion: null,
  sesiones_total: 4,
  activo: true,
  created_at: "2026-01-01T00:00:00Z",
};

const ASIGNACION: GymAsignacion = {
  id: "a1",
  negocio_id: "negocio-1",
  cliente_id: "c1",
  rutina_id: "r1",
  sesion_actual: 2,
  fecha_inicio: "2026-09-01",
  activa: true,
  rutina: RUTINA,
};

function renderModulo(
  alumnos: GymAlumno[] = ALUMNOS,
  asignaciones: GymAsignacion[] = [],
) {
  return render(
    <GestionProfesor
      slug="profe-test"
      alumnos={alumnos}
      asignaciones={asignaciones}
      rutinas={[]}
      ejercicios={[]}
      cobros={[]}
      hoy={HOY}
    />,
  );
}

/** Botón "Cobrar" de la tarjeta del alumno indicado. */
function cobrarDe(nombre: string) {
  const card = screen.getByText(nombre).closest(".rounded-xl");
  if (!card) throw new Error(`No se encontró la tarjeta de ${nombre}`);
  return within(card as HTMLElement).getByRole("button", { name: /Cobrar/ });
}

describe("GestionProfesor", () => {
  it("lista alumnos con cuota, vence y estado derivado", () => {
    renderModulo();

    expect(screen.getByText("Ana")).toBeInTheDocument();
    expect(screen.getByText("Beto")).toBeInTheDocument();
    expect(screen.getByText(/10\/10\/2026/)).toBeInTheDocument();
    expect(screen.getByText(/01\/09\/2026/)).toBeInTheDocument();
    expect(screen.getAllByText("Al día").length).toBeGreaterThan(0);
    expect(screen.getByText("Vencido")).toBeInTheDocument();
    expect(screen.getByText("$15.000")).toBeInTheDocument();
    expect(screen.getAllByText("Cada mes")).toHaveLength(2);
  });

  it("cobra en el contexto del alumno con monto y concepto prellenados", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(cobrarDe("Ana"));

    expect(screen.getByText("💵 Registrar cobro")).toBeInTheDocument();
    // Cero tipeo: cuota + plan del alumno viajan como valores iniciales.
    expect(screen.getByRole("textbox", { name: "Monto" })).toHaveValue("15000");
    expect(screen.getByRole("textbox", { name: "Concepto" })).toHaveValue(
      "Cuota Mensual",
    );
  });

  it("avisa antes de cobrar de nuevo a un alumno al día", async () => {
    const user = userEvent.setup();
    vi.mocked(registrarCobro).mockImplementation(async () => ({ ok: true }));
    renderModulo();

    await user.click(cobrarDe("Ana"));
    await user.click(screen.getByRole("button", { name: "Guardar" }));

    expect(
      screen.getByText(/Este alumno ya pagó y vence el 10\/10\/2026/),
    ).toBeInTheDocument();
    expect(registrarCobro).not.toHaveBeenCalled();

    // Cancelar no envía nada.
    await user.click(screen.getAllByRole("button", { name: "Cancelar" })[0]);
    expect(screen.queryByText(/Este alumno ya pagó/)).not.toBeInTheDocument();

    // "Cobrar igual" sí envía.
    await user.click(screen.getByRole("button", { name: "Guardar" }));
    await user.click(screen.getByRole("button", { name: "Cobrar igual" }));
    await waitFor(() => expect(registrarCobro).toHaveBeenCalled());
  });

  it("mientras el aviso 'ya pagó' está visible no existe el botón Guardar", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(cobrarDe("Ana"));
    await user.click(screen.getByRole("button", { name: "Guardar" }));

    expect(
      screen.getByText(/ya pagó y vence el 10\/10\/2026/),
    ).toBeInTheDocument();
    // El pie del modal se oculta: solo quedan los botones del aviso.
    expect(
      screen.queryByRole("button", { name: "Guardar" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Cobrar igual" }),
    ).toBeInTheDocument();
  });

  it("abre el alta de alumno desde el header", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(screen.getByRole("button", { name: "+ Agregar" }));

    expect(screen.getByText("+ Nuevo Alumno")).toBeInTheDocument();
  });

  it("el alta de alumno pide plan, cuota, frecuencia y vencimiento", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(screen.getByRole("button", { name: "+ Agregar" }));

    expect(
      screen.getByPlaceholderText("Plan (ej: Mensual)"),
    ).toBeInTheDocument();
    expect(screen.getByPlaceholderText("Cuota mensual $")).toBeInTheDocument();
    expect(screen.getByLabelText("Unidad de frecuencia")).toHaveValue("mes");
    expect(screen.getByLabelText("Cantidad de frecuencia")).toHaveValue(1);
    expect(screen.getByLabelText("Vencimiento inicial")).not.toHaveValue("");
  });

  it("enlaza a la ficha del alumno para asignar rutina", () => {
    renderModulo();

    const links = screen.getAllByRole("link", { name: /Asignar rutina/ });
    expect(links).toHaveLength(2);
    const hrefs = links.map((l) => l.getAttribute("href"));
    expect(hrefs).toEqual(
      expect.arrayContaining([
        "/profe-test/gym/alumnos/c1",
        "/profe-test/gym/alumnos/c2",
      ]),
    );
  });

  it("muestra la rutina asignada y la sesión actual", () => {
    renderModulo(ALUMNOS, [ASIGNACION]);

    expect(screen.getByText("Inicial QA")).toBeInTheDocument();
    expect(screen.getByText(/Sesión 2\/4/)).toBeInTheDocument();
    expect(
      screen.getAllByRole("link", { name: /Cambiar rutina/ }),
    ).toHaveLength(1);
    expect(
      screen.getAllByRole("link", { name: /Asignar rutina/ }),
    ).toHaveLength(1);
  });

  it("ofrece el alta de alumno desde el estado vacío", async () => {
    const user = userEvent.setup();
    renderModulo([]);

    expect(screen.getByText("Sin alumnos todavía")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "+ Agregar alumno" }));

    expect(screen.getByText("+ Nuevo Alumno")).toBeInTheDocument();
  });

  it("la sección Entrenamientos reusa rutinas y biblioteca", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(screen.getByRole("button", { name: "Entrenamientos" }));

    expect(screen.getByTestId("rutinas")).toBeInTheDocument();
    expect(screen.getByTestId("biblioteca")).toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  });

  it("edita cuota y teléfono del alumno desde la tarjeta", async () => {
    const user = userEvent.setup();
    let enviado: FormData | null = null;
    vi.mocked(actualizarAlumno).mockImplementation(
      async (_prev: unknown, formData: FormData) => {
        enviado = formData;
        return { ok: true };
      },
    );
    renderModulo();

    await user.click(
      screen.getAllByRole("button", { name: "Editar alumno" })[0],
    );
    expect(screen.getByText("Editar Alumno")).toBeInTheDocument();

    const cuota = screen.getByPlaceholderText("Cuota mensual $");
    await user.clear(cuota);
    await user.type(cuota, "18000");
    const telefono = screen.getByPlaceholderText("Teléfono (WhatsApp)");
    await user.clear(telefono);
    await user.type(telefono, "11 4444-0000");

    await user.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(actualizarAlumno).toHaveBeenCalled());
    const datos = enviado as FormData | null;
    expect(datos?.get("cuota")).toBe("18000");
    expect(datos?.get("telefono")).toBe("11 4444-0000");
  });

  it("elimina un alumno con confirmación", async () => {
    const user = userEvent.setup();
    const confirmSpy = vi.spyOn(window, "confirm").mockReturnValue(true);
    vi.mocked(eliminarAlumno).mockImplementation(async () => ({ ok: true }));
    renderModulo();

    await user.click(
      screen.getAllByRole("button", { name: "Eliminar alumno" })[0],
    );

    await waitFor(() => expect(eliminarAlumno).toHaveBeenCalled());
    expect(confirmSpy).toHaveBeenCalled();
    confirmSpy.mockRestore();
  });

  it("muestra contadores por estado y filtra vencidos", async () => {
    const user = userEvent.setup();
    renderModulo();

    expect(
      within(screen.getByRole("button", { name: /Al día/ })).getByText("1"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("button", { name: /Vencidos/ })).getByText("1"),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Vencidos/ }));

    expect(screen.getByText("Beto")).toBeInTheDocument();
    expect(screen.queryByText("Ana")).not.toBeInTheDocument();
  });

  it("un alumno sin vencimiento usa badge gris, no suma Al día y va al final", () => {
    const sinVence: GymAlumno = {
      ...ALUMNOS[0],
      cliente_id: "c-sin",
      cliente: { ...ALUMNOS[0].cliente!, nombre: "Sin Vence", vence: null },
    };
    renderModulo([ALUMNOS[0], sinVence]);

    // Solo Ana (al día) suma en el contador; el sin vencimiento no.
    expect(
      within(screen.getByRole("button", { name: /Al día/ })).getByText("1"),
    ).toBeInTheDocument();
    // Badge gris "Sin vencimiento" visible (badge + texto de la fila).
    expect(
      screen.getAllByText("Sin vencimiento").length,
    ).toBeGreaterThanOrEqual(1);
    // Orden: el alumno al día aparece antes que el sin vencimiento.
    const ana = screen.getByText("Ana");
    const sin = screen.getByText("Sin Vence");
    expect(
      ana.compareDocumentPosition(sin) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("ordena vencidos primero y al día después", () => {
    renderModulo();

    const beto = screen.getByText("Beto");
    const ana = screen.getByText("Ana");
    expect(
      beto.compareDocumentPosition(ana) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("recordar cuota sin teléfono avisa por toast", async () => {
    const user = userEvent.setup();
    renderModulo();

    await user.click(
      screen.getByRole("button", {
        name: "Recordar cuota de Beto por WhatsApp",
      }),
    );

    expect(toast).toHaveBeenCalledWith("El alumno no tiene teléfono cargado.", {
      duration: 3000,
    });
  });

  it("recordar cuota abre WhatsApp con el mensaje listo", async () => {
    const user = userEvent.setup();
    const openSpy = vi.spyOn(window, "open").mockReturnValue(null);
    renderModulo([
      {
        ...ALUMNOS[0],
        cliente_id: "c3",
        cliente: {
          nombre: "Caro",
          telefono: "11 9999-0000",
          email: null,
          plan: "Mensual",
          cuota: 15000,
          vence: "2026-09-30",
          estado: "activo",
          frecuencia_unidad: "mes",
          frecuencia_intervalo: 1,
        },
      },
    ]);

    await user.click(
      screen.getByRole("button", {
        name: "Recordar cuota de Caro por WhatsApp",
      }),
    );

    expect(openSpy).toHaveBeenCalled();
    const url = decodeURIComponent(String(openSpy.mock.calls[0][0]));
    expect(url).toContain("venció el 30/09/2026");
    openSpy.mockRestore();
  });
});
