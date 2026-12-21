// features/turnos/components/TurnosAgenda.test.tsx
//
// Test de la agenda navegable (issue #189): el strip semanal muestra los 7
// días con el contador de turnos, clickear otro día lista sus turnos y el
// botón "Hoy" vuelve al día actual. Se renderiza el componente real con las
// Server Actions mockeadas (mismo patrón que DetalleReparacion.test.tsx): no
// se envía ningún form, solo se necesita que el módulo no toque la red.
//
// #190 (ABM): las filas muestran acciones según el estado (confirmado:
// Listo/Editar/Cancelar/No vino; cancelado: solo Eliminar) y "Editar" abre el
// modal real en modo edición.

import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/turnos/actions/turnos", () => ({
  actualizarTurno: vi.fn(),
  cancelarTurno: vi.fn(),
  completarTurno: vi.fn(),
  crearTurno: vi.fn(),
  eliminarTurno: vi.fn(),
  marcarNoAsistio: vi.fn(),
}));

import { TurnosAgenda } from "./TurnosAgenda";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Horarios } from "@/lib/domain/horarios";

const HOY = "2026-09-28"; // lunes

function turno(
  parcial: Partial<Turno> & Pick<Turno, "id" | "fecha" | "hora">,
): Turno {
  return {
    acceso_token: "token-fixture",
    cliente_id: null,
    cliente_nombre: "Cliente",
    created_at: null,
    duracion: 30,
    estado: "confirmado",
    lugar: null,
    negocio_id: "negocio-1",
    notas: null,
    servicio: "Corte",
    servicio_id: null,
    precio: null,
    telefono: null,
    ...parcial,
  };
}

const TURNOS: Turno[] = [
  turno({ id: "t1", fecha: HOY, hora: "10:00", cliente_nombre: "Ana" }),
  turno({ id: "t2", fecha: HOY, hora: "09:00", cliente_nombre: "Bruno" }),
  turno({
    id: "t3",
    fecha: "2026-09-30",
    hora: "11:00",
    cliente_nombre: "Carla",
  }),
];

function renderAgenda(turnos: Turno[] = TURNOS, onNuevoTurno = vi.fn()) {
  return render(
    <TurnosAgenda
      slug="taller-test"
      rubro="peluqueria"
      negocioNombre="Taller Test"
      turnos={turnos}
      hoy={HOY}
      ahora="23:59"
      onNuevoTurno={onNuevoTurno}
      showToast={() => {}}
    />,
  );
}

describe("TurnosAgenda (#189 · agenda navegable)", () => {
  it("el strip muestra los 7 días de la semana con el contador por día", () => {
    renderAgenda();

    for (const etiqueta of ["LUN", "MAR", "MIÉ", "JUE", "VIE", "SÁB"]) {
      expect(screen.getByText(etiqueta)).toBeInTheDocument();
    }
    // Sin turnos ni entregas el domingo no ocupa lugar en la tira.
    expect(screen.queryByText("DOM")).not.toBeInTheDocument();

    // Lunes (hoy): 2 turnos; miércoles: 1; martes sin turnos: sin badge.
    expect(
      within(screen.getByRole("button", { name: /LUN 28/ })).getByText("2"),
    ).toBeInTheDocument();
    expect(
      within(screen.getByRole("button", { name: /MIÉ 30/ })).getByText("1"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "MAR 29" })).toBeInTheDocument();
    // El día de hoy se marca aunque no esté seleccionado.
    expect(screen.getByRole("button", { name: /LUN 28/ })).toHaveAttribute(
      "aria-current",
      "date",
    );
  });

  it("ordena los turnos del día por hora", () => {
    renderAgenda();

    const bruno = screen.getByText(/Bruno/);
    const ana = screen.getByText(/Ana/);
    expect(
      bruno.compareDocumentPosition(ana) & Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
  });

  it("click en otro día lista sus turnos y 'Hoy' vuelve al día actual", async () => {
    const user = userEvent.setup();
    renderAgenda();

    // Hoy (lunes): sus dos turnos; Carla es del miércoles.
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(screen.getByText(/Bruno/)).toBeInTheDocument();
    expect(screen.queryByText(/Carla/)).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Hoy" }),
    ).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /MIÉ 30/ }));

    expect(screen.getByText(/Carla/)).toBeInTheDocument();
    expect(screen.queryByText(/Ana/)).not.toBeInTheDocument();
    expect(screen.getByText(/Agenda — 30\/09\/2026/)).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hoy" }));

    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(screen.queryByText(/Carla/)).not.toBeInTheDocument();
  });

  it("▶ mueve la semana y el alta usa el día seleccionado", async () => {
    const user = userEvent.setup();
    const onNuevoTurno = vi.fn();
    renderAgenda(TURNOS, onNuevoTurno);

    await user.click(screen.getByRole("button", { name: "Semana siguiente" }));

    // La semana siguiente arranca el lunes 2026-10-05 (sin turnos).
    expect(screen.getByText("Sin turnos este día")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "LUN 05" })).toBeInTheDocument();

    // El botón de alta respeta el día visible.
    await user.click(screen.getByRole("button", { name: "+ Nuevo turno" }));

    expect(onNuevoTurno).toHaveBeenCalledWith("2026-10-05");
  });
});

describe("TurnosAgenda (horarios de atención configurables)", () => {
  // Lunes a viernes abiertos; sábado y domingo cerrados.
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

  it("oculta los días cerrados sin turnos ni entregas", () => {
    render(
      <TurnosAgenda
        slug="taller-test"
        rubro="peluqueria"
        negocioNombre="Taller Test"
        turnos={TURNOS}
        hoy={HOY}
        ahora="23:59"
        horarios={HORARIOS}
        onNuevoTurno={vi.fn()}
        showToast={() => {}}
      />,
    );

    expect(screen.getByText("LUN")).toBeInTheDocument();
    expect(screen.getByText("VIE")).toBeInTheDocument();
    // Sábado y domingo cerrados quedan fuera de la tira.
    expect(screen.queryByText("SÁB")).not.toBeInTheDocument();
    expect(screen.queryByText("DOM")).not.toBeInTheDocument();
  });

  it("muestra un día cerrado si tiene turnos ese día", () => {
    render(
      <TurnosAgenda
        slug="taller-test"
        rubro="peluqueria"
        negocioNombre="Taller Test"
        turnos={[
          ...TURNOS,
          turno({
            id: "t-dom",
            fecha: "2026-10-04",
            hora: "10:00",
            cliente_nombre: "Domingo",
          }),
        ]}
        hoy={HOY}
        ahora="23:59"
        horarios={HORARIOS}
        onNuevoTurno={vi.fn()}
        showToast={() => {}}
      />,
    );

    expect(screen.getByText("DOM")).toBeInTheDocument();
    expect(screen.queryByText("SÁB")).not.toBeInTheDocument();
  });

  it("muestra un día cerrado si tiene una entrega prometida", () => {
    render(
      <TurnosAgenda
        slug="taller-test"
        rubro="servicio_tecnico"
        negocioNombre="Taller Test"
        turnos={[]}
        hoy={HOY}
        ahora="00:00"
        horarios={HORARIOS}
        entregas={[
          {
            id: "e1",
            fecha_estimada_entrega: "2026-10-03", // sábado cerrado
            estado: "en_reparacion",
            numero_orden: "0042",
            categoria: "Notebook",
            marca: "Lenovo",
            clientes: { nombre: "Ana", telefono: "11" },
          },
        ]}
        onNuevoTurno={vi.fn()}
        showToast={() => {}}
      />,
    );

    expect(screen.getByText("SÁB")).toBeInTheDocument();
    expect(screen.queryByText("DOM")).not.toBeInTheDocument();
  });

  it("sin horarios configurados mantiene el comportamiento histórico", () => {
    renderAgenda();
    expect(screen.queryByText("DOM")).not.toBeInTheDocument();
    expect(screen.getByText("SÁB")).toBeInTheDocument();
  });
});

describe("TurnosAgenda (taller: tareas y entregas)", () => {
  it("muestra una tarea con su tipo y título", () => {
    render(
      <TurnosAgenda
        slug="taller-test"
        rubro="servicio_tecnico"
        negocioNombre="Taller Test"
        turnos={[
          turno({
            id: "t1",
            fecha: HOY,
            hora: "10:00",
            cliente_nombre: "",
            servicio: "Visita a domicilio",
            tipo: "visita",
          }),
        ]}
        hoy={HOY}
        ahora="00:00"
        onNuevoTurno={vi.fn()}
        showToast={() => {}}
      />,
    );

    expect(screen.getByText(/Visita a domicilio/)).toBeInTheDocument();
    expect(screen.getByText("Visita")).toBeInTheDocument();
  });

  it("muestra la entrega prometida read-only sin edición", () => {
    render(
      <TurnosAgenda
        slug="taller-test"
        rubro="servicio_tecnico"
        negocioNombre="Taller Test"
        turnos={[]}
        hoy={HOY}
        ahora="00:00"
        entregas={[
          {
            id: "e1",
            fecha_estimada_entrega: HOY,
            estado: "en_reparacion",
            numero_orden: "0042",
            categoria: "Notebook",
            marca: "Lenovo",
            clientes: { nombre: "Ana", telefono: "11" },
          },
        ]}
        onNuevoTurno={vi.fn()}
        showToast={() => {}}
      />,
    );

    expect(screen.getByText("Entrega prometida")).toBeInTheDocument();
    expect(screen.getByText(/Ana/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Ver" })).toHaveAttribute(
      "href",
      "/taller-test/reparaciones/e1",
    );
    expect(
      screen.queryByRole("button", { name: /Editar turno/ }),
    ).not.toBeInTheDocument();
  });
});

describe("TurnosAgenda (lugar del turno)", () => {
  it("un turno con lugar muestra el 📍 con el texto del lugar", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        lugar: "Sala 2",
      }),
    ]);

    expect(screen.getByText(/📍 Sala 2/)).toBeInTheDocument();
  });

  it("un turno sin lugar no muestra el 📍", () => {
    renderAgenda([
      turno({ id: "t1", fecha: HOY, hora: "10:00", cliente_nombre: "Ana" }),
    ]);

    expect(screen.queryByText(/📍/)).not.toBeInTheDocument();
  });

  it("un lugar con solo espacios no muestra el 📍", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        lugar: "   ",
      }),
    ]);

    expect(screen.queryByText(/📍/)).not.toBeInTheDocument();
  });
});

describe("TurnosAgenda (#190 · ABM por estado)", () => {
  it("muestra el domingo cuando tiene turnos", () => {
    renderAgenda([
      ...TURNOS,
      turno({
        id: "t4",
        fecha: "2026-10-04",
        hora: "10:00",
        cliente_nombre: "Domingo",
      }),
    ]);

    expect(screen.getByText("DOM")).toBeInTheDocument();
  });

  it("un turno confirmado muestra Atendido, Editar, Anular, No vino y Avisar", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        telefono: "11 5555-1234",
      }),
    ]);

    for (const nombre of [
      "Atendido",
      "Editar turno",
      "Anular turno",
      "Marcar que no vino",
      "Avisar por WhatsApp",
    ]) {
      expect(screen.getByRole("button", { name: nombre })).toBeInTheDocument();
    }
    expect(
      screen.queryByRole("button", { name: "Eliminar turno" }),
    ).not.toBeInTheDocument();
  });

  it("un turno de una serie ofrece anular toda la serie", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        serie_id: "serie-1",
      }),
    ]);

    expect(
      screen.getByRole("button", { name: "Anular toda la serie" }),
    ).toBeInTheDocument();
  });

  it("un turno cancelado queda tachado y muestra solo Eliminar", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        estado: "cancelado",
      }),
    ]);

    expect(
      screen.getByRole("button", { name: "Eliminar turno" }),
    ).toBeInTheDocument();
    for (const nombre of [
      "Atendido",
      "Editar turno",
      "Anular turno",
      "Marcar que no vino",
      "Avisar por WhatsApp",
    ]) {
      expect(
        screen.queryByRole("button", { name: nombre }),
      ).not.toBeInTheDocument();
    }
    expect(screen.getByText(/Ana/)).toHaveClass("line-through");
  });

  it("'Editar' abre el modal en modo edición con los datos del turno", async () => {
    const user = userEvent.setup();
    renderAgenda([
      turno({ id: "t1", fecha: HOY, hora: "10:00", cliente_nombre: "Ana" }),
    ]);

    await user.click(screen.getByRole("button", { name: "Editar turno" }));

    expect(screen.getByText(/Editar turno/)).toBeInTheDocument();
    expect(screen.getByDisplayValue("Ana")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toBeInTheDocument();
    // Sin otro turno a la misma hora no hay aviso de superposición.
    expect(
      screen.queryByText("⚠️ Ya tenés un turno a esa hora"),
    ).not.toBeInTheDocument();
  });

  it("un turno confirmado ya vencido muestra la etiqueta 'Sin cerrar'", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        estado: "confirmado",
      }),
    ]);

    expect(screen.getByText("Sin cerrar")).toBeInTheDocument();
    expect(screen.getByText("Confirmado")).toBeInTheDocument();
    expect(screen.queryByText("confirmado")).not.toBeInTheDocument();
  });

  it("los estados se muestran legibles, nunca el valor crudo de la DB", () => {
    renderAgenda([
      turno({
        id: "t1",
        fecha: HOY,
        hora: "10:00",
        cliente_nombre: "Ana",
        estado: "no_asistio",
      }),
    ]);

    expect(screen.getByText("No vino")).toBeInTheDocument();
    expect(screen.queryByText("no_asistio")).not.toBeInTheDocument();
  });

  it("avisa (sin bloquear) cuando ya hay otro turno a la misma hora", async () => {
    const user = userEvent.setup();
    renderAgenda([
      turno({ id: "t1", fecha: HOY, hora: "10:00", cliente_nombre: "Ana" }),
      turno({ id: "t2", fecha: HOY, hora: "10:00", cliente_nombre: "Bruno" }),
    ]);

    await user.click(
      screen.getAllByRole("button", { name: "Editar turno" })[0],
    );

    expect(
      screen.getByText("⚠️ Ya tenés un turno a esa hora"),
    ).toBeInTheDocument();
    // El aviso no bloquea: el guardado sigue disponible.
    expect(
      screen.getByRole("button", { name: "Guardar cambios" }),
    ).toBeEnabled();
  });
});
