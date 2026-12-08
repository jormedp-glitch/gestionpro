// features/turnos/components/NuevoTurnoModal.test.tsx
//
// Test del modal de alta de turno (rubro profesor): expone el campo `lugar`
// y la recurrencia semanal (`repetir`). Se renderiza el componente real con
// las Server Actions mockeadas (mismo patrón que TurnosAgenda.test.tsx): no
// hay DB ni red, solo se verifica el form que se envía.

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

const { mockCrearTurno, mockActualizarTurno } = vi.hoisted(() => ({
  mockCrearTurno: vi.fn(),
  mockActualizarTurno: vi.fn(),
}));

vi.mock("@/features/turnos/actions/turnos", () => ({
  crearTurno: mockCrearTurno,
  actualizarTurno: mockActualizarTurno,
}));

import { NuevoTurnoModal } from "./NuevoTurnoModal";
import type { Turno } from "@/features/turnos/data/turnos";

const HOY = "2026-09-28";

/** Turno existente (modo edición del modal). */
const TURNO: Turno = {
  id: "turno-1",
  negocio_id: "negocio-1",
  cliente_id: null,
  cliente_nombre: "Ana",
  created_at: null,
  duracion: 30,
  estado: "confirmado",
  fecha: HOY,
  hora: "10:00",
  lugar: "Sala 3",
  notas: null,
  servicio: "Clase",
  servicio_id: null,
  precio: null,
  telefono: null,
};

function renderModal(
  props: Partial<React.ComponentProps<typeof NuevoTurnoModal>> = {},
) {
  return render(
    <NuevoTurnoModal
      slug="taller-test"
      rubro="profesor"
      fechaInicial={HOY}
      onClose={() => {}}
      onToast={() => {}}
      {...props}
    />,
  );
}

describe("NuevoTurnoModal (lugar + recurrencia semanal)", () => {
  it("renderiza el input de lugar y el de repetición", () => {
    renderModal();

    expect(screen.getByPlaceholderText(/Lugar \(opcional/)).toBeInTheDocument();
    expect(
      screen.getByLabelText("Repetir cada semana por cuántas semanas"),
    ).toBeInTheDocument();
    // El texto de ayuda aclara qué hace la repetición (match por regex: el
    // texto incluye el tope dinámico y el copy puede ajustarse).
    expect(screen.getByText(/Repetir cada semana/)).toBeInTheDocument();
    expect(screen.getByText(/1 = un solo turno/)).toBeInTheDocument();
  });

  it("profesor: arranca con 4 semanas y el día de la fecha inicial", () => {
    renderModal();

    expect(
      screen.getByLabelText("Repetir cada semana por cuántas semanas"),
    ).toHaveValue(4);
    expect(document.querySelector('input[name="dias"]')).toHaveValue("1");
  });

  it("profesor: permite elegir varios días y hasta fin de mes", async () => {
    const user = userEvent.setup();
    renderModal();

    await user.click(screen.getByRole("button", { name: "Miércoles" }));
    expect(document.querySelector('input[name="dias"]')).toHaveValue("1,3");

    await user.click(screen.getByLabelText("Hasta fin de mes"));
    expect(document.querySelector('input[name="hasta_fin_mes"]')).toHaveValue(
      "1",
    );
  });

  it("al enviar, el FormData incluye lugar y repetir", async () => {
    const user = userEvent.setup();
    let enviado: FormData | null = null;
    mockCrearTurno.mockImplementation(
      async (_prev: unknown, formData: FormData) => {
        enviado = formData;
        return { ok: true };
      },
    );

    renderModal();

    await user.type(screen.getByPlaceholderText(/Lugar \(opcional/), "Sala 2");
    await user.clear(
      screen.getByLabelText("Repetir cada semana por cuántas semanas"),
    );
    await user.type(
      screen.getByLabelText("Repetir cada semana por cuántas semanas"),
      "4",
    );
    await user.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(mockCrearTurno).toHaveBeenCalled());
    const datos = enviado as FormData | null;
    expect(datos).not.toBeNull();
    expect(datos?.get("lugar")).toBe("Sala 2");
    expect(datos?.get("repetir")).toBe("4");
  });

  it("permite buscar/seleccionar cliente, servicio y franja libre", async () => {
    const user = userEvent.setup();
    renderModal({
      clientes: [
        { id: "c1", nombre: "Ana", telefono: "11 5555-1111" },
        { id: "c2", nombre: "Bruno", telefono: null },
      ],
      servicios: [
        {
          id: "s1",
          negocio_id: "negocio-1",
          nombre: "Corte",
          precio: 12000,
          duracion_min: 30,
          activo: true,
          orden: 1,
          created_at: "",
        },
      ],
      turnosExistentes: [],
    });

    await user.type(screen.getByLabelText("Buscar cliente"), "Ana");
    await user.click(screen.getByRole("button", { name: /Ana/ }));

    expect(document.querySelector('input[name="cliente_id"]')).toHaveValue(
      "c1",
    );
    expect(document.querySelector('input[name="cliente_nombre"]')).toHaveValue(
      "Ana",
    );
    expect(document.querySelector('input[name="telefono"]')).toHaveValue(
      "11 5555-1111",
    );

    await user.click(screen.getByRole("button", { name: /Corte/ }));

    expect(document.querySelector('input[name="servicio_id"]')).toHaveValue(
      "s1",
    );
    expect(document.querySelector('input[name="precio"]')).toHaveValue("12000");

    await user.click(screen.getByRole("button", { name: "09:00" }));
    expect(document.querySelector('input[name="hora"]')).toHaveValue("09:00");
  });

  it("permite crear un cliente nuevo sin salir del formulario", async () => {
    const user = userEvent.setup();
    renderModal({
      clientes: [{ id: "c1", nombre: "Ana", telefono: "11 5555-1111" }],
    });

    await user.click(screen.getByRole("button", { name: "+ Cliente nuevo" }));
    await user.type(screen.getByLabelText("Nombre del cliente"), "Nuevo");

    expect(document.querySelector('input[name="cliente_id"]')).toHaveValue("");
    expect(document.querySelector('input[name="crear_cliente"]')).toHaveValue(
      "1",
    );
    expect(document.querySelector('input[name="cliente_nombre"]')).toHaveValue(
      "Nuevo",
    );
  });

  it("taller: elige tipo tarea y muestra el título libre", async () => {
    const user = userEvent.setup();
    renderModal({ rubro: "servicio_tecnico" });

    await user.click(screen.getByRole("button", { name: "Visita" }));

    expect(document.querySelector('input[name="tipo"]')).toHaveValue("visita");
    expect(screen.getByLabelText("Título de la tarea")).toBeInTheDocument();
  });

  it("en modo edición el input de repetición no se muestra", () => {
    renderModal({ turno: TURNO });

    expect(
      screen.queryByLabelText("Repetir cada semana por cuántas semanas"),
    ).not.toBeInTheDocument();
    // El lugar del turno se prellena para poder editarlo.
    expect(screen.getByPlaceholderText(/Lugar \(opcional/)).toHaveValue(
      "Sala 3",
    );
  });
});

describe("NuevoTurnoModal (franjas ocupadas)", () => {
  it("bloquea 14:00 cuando hay turnos con hora HH:MM:SS superpuestos", () => {
    renderModal({
      rubro: "peluqueria",
      turnosExistentes: [
        {
          id: "t1",
          fecha: HOY,
          hora: "14:00:00",
          duracion: 15,
          estado: "confirmado",
        },
        {
          id: "t2",
          fecha: HOY,
          hora: "14:00:00",
          duracion: 20,
          estado: "confirmado",
        },
      ],
    });

    const catorce = screen.getByRole("button", { name: "14:00" });
    expect(catorce).toBeDisabled();
    expect(catorce).toHaveClass("line-through");
    // Una franja lejos del turno sigue disponible.
    expect(screen.getByRole("button", { name: "16:00" })).toBeEnabled();
  });

  it("no bloquea una franja cuando el turno está cancelado", () => {
    renderModal({
      rubro: "peluqueria",
      turnosExistentes: [
        {
          id: "t1",
          fecha: HOY,
          hora: "15:00:00",
          duracion: 30,
          estado: "cancelado",
        },
      ],
    });

    expect(screen.getByRole("button", { name: "15:00" })).toBeEnabled();
  });

  it("bloquea franjas que se solapan por duración, no solo la hora exacta", () => {
    renderModal({
      rubro: "peluqueria",
      turnosExistentes: [
        {
          id: "t1",
          fecha: HOY,
          hora: "14:00:00",
          duracion: 60,
          estado: "confirmado",
        },
      ],
    });

    // Un turno nuevo de 60 min a las 13:30 se superpone con 14:00-15:00.
    expect(screen.getByRole("button", { name: "13:30" })).toBeDisabled();
    // 15:00 arranca justo al terminar el existente: queda libre.
    expect(screen.getByRole("button", { name: "15:00" })).toBeEnabled();
  });
});
