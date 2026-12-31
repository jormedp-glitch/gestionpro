// features/turnos/components/NuevoTurnoModal.test.tsx
//
// Test del modal de alta de turno (rubro profesor): expone el campo `lugar`
// y la recurrencia semanal (`repetir`). Se renderiza el componente real con
// las Server Actions mockeadas (mismo patrón que TurnosAgenda.test.tsx): no
// hay DB ni red, solo se verifica el form que se envía.

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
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
import type { Horarios } from "@/lib/domain/horarios";

const HOY = "2026-09-28";

/** Turno existente (modo edición del modal). */
const TURNO: Turno = {
  id: "turno-1",
  negocio_id: "negocio-1",
  acceso_token: "token-fixture",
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
      // Determinismo: hoy y una hora temprana (antes de la primera franja) para
      // que, salvo que el test lo pida, ninguna hora quede deshabilitada por
      // haber pasado.
      hoy={HOY}
      ahora="07:00"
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
          puesto_tipo: null,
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

describe("NuevoTurnoModal (motivo corto al no poder cargar el horario)", () => {
  const ANA = {
    id: "p1",
    negocio_id: "negocio-1",
    nombre: "Ana",
    activo: true,
    foto_url: null,
    created_at: "",
  };
  const BETO = {
    id: "p2",
    negocio_id: "negocio-1",
    nombre: "Beto",
    activo: true,
    foto_url: null,
    created_at: "",
  };
  const JUAN = { ...ANA, id: "p1", nombre: "Juan" };

  function servicioConPuesto(
    puesto_tipo: "silla" | "lavatorio",
    nombre: string,
  ) {
    return {
      id: "s1",
      negocio_id: "negocio-1",
      nombre,
      precio: 1000,
      duracion_min: 60,
      activo: true,
      orden: 1,
      created_at: "",
      puesto_tipo,
    };
  }

  function puesto(id: string, tipo: "silla" | "lavatorio", nombre: string) {
    return {
      id,
      negocio_id: "negocio-1",
      nombre,
      tipo,
      activo: true,
      created_at: "",
    };
  }

  it("muestra 'No hay silla libre' cuando el servicio exige silla y está ocupada", async () => {
    const user = userEvent.setup();
    renderModal({
      rubro: "peluqueria",
      servicios: [servicioConPuesto("silla", "Tinte")],
      profesionales: [ANA, BETO],
      puestos: [puesto("silla-1", "silla", "Silla 1")],
      turnosExistentes: [
        {
          id: "t1",
          fecha: HOY,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: "p1",
          puesto_id: "silla-1",
        },
      ],
    });

    // Sin servicio todavía, 09:00 está libre (Beto libre): se elige la hora.
    await user.click(screen.getByRole("button", { name: "09:00" }));
    // Ahora el servicio exige silla y la única silla está ocupada.
    await user.click(screen.getByRole("button", { name: /Tinte/ }));

    expect(screen.getByText("No hay silla libre")).toBeInTheDocument();
  });

  it("muestra 'No hay lavatorio libre' cuando el servicio exige lavatorio y está ocupado", async () => {
    const user = userEvent.setup();
    renderModal({
      rubro: "peluqueria",
      servicios: [servicioConPuesto("lavatorio", "Lavado")],
      profesionales: [ANA, BETO],
      puestos: [puesto("lav-1", "lavatorio", "Lavatorio 1")],
      turnosExistentes: [
        {
          id: "t1",
          fecha: HOY,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: "p1",
          puesto_id: "lav-1",
        },
      ],
    });

    await user.click(screen.getByRole("button", { name: "09:00" }));
    await user.click(screen.getByRole("button", { name: /Lavado/ }));

    expect(screen.getByText("No hay lavatorio libre")).toBeInTheDocument();
  });

  it("muestra 'Juan está ocupado' cuando el profesional elegido tiene un turno", async () => {
    const user = userEvent.setup();
    renderModal({
      rubro: "peluqueria",
      profesionales: [JUAN, BETO],
      turnosExistentes: [
        {
          id: "t1",
          fecha: HOY,
          hora: "09:00",
          duracion: 60,
          estado: "confirmado",
          profesional_id: "p1",
          puesto_id: null,
        },
      ],
    });

    // Con "Cualquiera", 09:00 está disponible (Beto libre): se elige la hora.
    await user.click(screen.getByRole("button", { name: "09:00" }));
    // Al elegir a Juan (ocupado), el motivo nombra al profesional.
    await user.selectOptions(
      screen.getByLabelText("Profesional asignado"),
      "p1",
    );

    expect(screen.getByText("Juan está ocupado")).toBeInTheDocument();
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

describe("NuevoTurnoModal (horas pasadas y fechas)", () => {
  it("en el alta de hoy deshabilita las franjas anteriores a la hora actual", () => {
    renderModal({ rubro: "peluqueria", ahora: "14:00" });

    expect(screen.getByRole("button", { name: "13:30" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "14:00" })).toBeDisabled();
    expect(screen.getByRole("button", { name: "14:30" })).toBeEnabled();
  });

  it("no deshabilita horas pasadas cuando la fecha elegida no es hoy", () => {
    renderModal({
      rubro: "peluqueria",
      fechaInicial: "2026-10-05",
      ahora: "14:00",
    });

    expect(screen.getByRole("button", { name: "09:00" })).toBeEnabled();
  });

  it("en el alta no arranca en una fecha anterior a hoy y la limita con min", () => {
    renderModal({ rubro: "peluqueria", fechaInicial: "2026-09-01" });

    const fecha = screen.getByLabelText("Fecha del turno");
    expect(fecha).toHaveValue(HOY);
    expect(fecha).toHaveAttribute("min", HOY);
  });

  it("al editar mantiene habilitada su propia hora aunque ya haya pasado", () => {
    renderModal({
      rubro: "peluqueria",
      turno: { ...TURNO, hora: "10:00:00" },
      ahora: "14:00",
    });

    expect(screen.getByRole("button", { name: "10:00" })).toBeEnabled();
    expect(screen.getByRole("button", { name: "09:00" })).toBeDisabled();
  });

  it("al editar conserva la fecha propia aunque sea anterior a hoy", () => {
    renderModal({
      rubro: "peluqueria",
      turno: { ...TURNO, fecha: "2026-09-01", hora: "10:00:00" },
      fechaInicial: "2026-09-01",
      ahora: "14:00",
    });

    const fecha = screen.getByLabelText("Fecha del turno");
    expect(fecha).toHaveValue("2026-09-01");
    expect(fecha).not.toHaveAttribute("min");
  });
});

describe("NuevoTurnoModal (horarios de atención por negocio)", () => {
  // Lunes 9-13, martes cerrado, miércoles 14-18, sábado 9-13.
  const HORARIOS: Horarios = {
    dias: {
      "0": { abierto: false },
      "1": { abierto: true, desde: "09:00", hasta: "13:00" },
      "2": { abierto: false },
      "3": { abierto: true, desde: "14:00", hasta: "18:00" },
      "4": { abierto: true, desde: "09:00", hasta: "19:00" },
      "5": { abierto: true, desde: "09:00", hasta: "19:00" },
      "6": { abierto: true, desde: "09:00", hasta: "13:00" },
    },
  };

  it("muestra solo las horas de la franja del día configurado", () => {
    renderModal({ rubro: "peluqueria", horarios: HORARIOS });

    expect(screen.getByRole("button", { name: "09:00" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "12:00" })).toBeInTheDocument();
    // 12:30 + 60 se pasaría del cierre 13:00 y 08:00 está fuera de la franja.
    expect(
      screen.queryByRole("button", { name: "12:30" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "08:00" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "13:00" }),
    ).not.toBeInTheDocument();
  });

  it("recalcula las horas al cambiar la fecha", () => {
    renderModal({ rubro: "peluqueria", horarios: HORARIOS });
    expect(screen.getByRole("button", { name: "09:00" })).toBeInTheDocument();

    // Miércoles 2026-09-30: franja 14:00-18:00.
    fireEvent.change(screen.getByLabelText("Fecha del turno"), {
      target: { value: "2026-09-30" },
    });

    expect(screen.getByRole("button", { name: "14:00" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "17:00" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "09:00" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "17:30" }),
    ).not.toBeInTheDocument();
  });

  it("recalcula al cambiar el servicio porque la duración cuenta", async () => {
    const user = userEvent.setup();
    renderModal({
      rubro: "peluqueria",
      horarios: HORARIOS,
      servicios: [
        {
          id: "s1",
          negocio_id: "negocio-1",
          nombre: "Corte",
          precio: 12000,
          duracion_min: 60,
          activo: true,
          orden: 1,
          created_at: "",
          puesto_tipo: null,
        },
        {
          id: "s2",
          negocio_id: "negocio-1",
          nombre: "Tinte",
          precio: 20000,
          duracion_min: 120,
          activo: true,
          orden: 2,
          created_at: "",
          puesto_tipo: null,
        },
      ],
    });

    // Con duración 60, 12:00 entra justo (termina 13:00).
    expect(screen.getByRole("button", { name: "12:00" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /Tinte/ }));

    // Con duración 120, 11:00 es la última que termina a las 13:00.
    expect(screen.getByRole("button", { name: "11:00" })).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "11:30" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "12:00" }),
    ).not.toBeInTheDocument();
  });

  it("día cerrado: muestra el mensaje y no ofrece horas", () => {
    renderModal({
      rubro: "peluqueria",
      fechaInicial: "2026-09-29", // martes cerrado
      horarios: HORARIOS,
    });

    expect(
      screen.getByText("El negocio no atiende ese día"),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "09:00" }),
    ).not.toBeInTheDocument();
  });

  it("muestra 'Fuera de horario' cuando el horario elegido no entra en la franja", () => {
    renderModal({
      rubro: "peluqueria",
      turno: { ...TURNO, hora: "15:00", duracion: 30 },
      horarios: HORARIOS,
    });

    // Sábado 9-13: las 15:00 del turno quedan fuera de la franja.
    fireEvent.change(screen.getByLabelText("Fecha del turno"), {
      target: { value: "2026-10-03" },
    });

    expect(screen.getByText("Fuera de horario")).toBeInTheDocument();
  });

  it("dueño: confirma fuera de horario y reenvía con forzar=true", async () => {
    const user = userEvent.setup();
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
    let enviado: FormData | null = null;
    mockActualizarTurno.mockImplementation(
      async (_prev: unknown, formData: FormData) => {
        enviado = formData;
        return { ok: true };
      },
    );

    renderModal({
      rubro: "peluqueria",
      // Turno existente a las 15:00 (válido el lunes).
      turno: { ...TURNO, hora: "15:00", duracion: 30 },
      horarios: HORARIOS,
      esOwner: true,
    });

    // Se mueve a sábado (9-13): 15:00 queda fuera del horario.
    fireEvent.change(screen.getByLabelText("Fecha del turno"), {
      target: { value: "2026-10-03" },
    });

    await user.click(screen.getByRole("button", { name: "Guardar cambios" }));

    await waitFor(() => expect(mockActualizarTurno).toHaveBeenCalled());
    expect(confirm).toHaveBeenCalledWith(
      "Este horario está fuera del horario de atención. ¿Cargarlo igual?",
    );
    expect((enviado as FormData | null)?.get("forzar")).toBe("true");
    confirm.mockRestore();
  });
});

describe("NuevoTurnoModal (Lugar por rubro)", () => {
  it("profesor: muestra el campo con su texto de ejemplo", () => {
    renderModal();

    expect(screen.getByPlaceholderText(/Lugar \(opcional/)).toBeInTheDocument();
  });

  it("peluquería: oculta el campo y conserva el valor en un hidden", () => {
    renderModal({ rubro: "peluqueria" });

    expect(
      screen.queryByPlaceholderText(/Lugar \(opcional/),
    ).not.toBeInTheDocument();
    const hidden = document.querySelector('input[type="hidden"][name="lugar"]');
    expect(hidden).toBeInTheDocument();
    expect(hidden).toHaveValue("");
  });

  it("taller: oculta el campo", () => {
    renderModal({ rubro: "servicio_tecnico" });

    expect(
      screen.queryByPlaceholderText(/Lugar \(opcional/),
    ).not.toBeInTheDocument();
  });

  it("peluquería en edición conserva el lugar existente en el hidden", () => {
    renderModal({
      rubro: "peluqueria",
      turno: { ...TURNO, lugar: "Sala 3" },
    });

    const hidden = document.querySelector('input[type="hidden"][name="lugar"]');
    expect(hidden).toHaveValue("Sala 3");
  });
});
