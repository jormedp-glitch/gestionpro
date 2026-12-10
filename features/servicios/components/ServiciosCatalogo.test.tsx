// features/servicios/components/ServiciosCatalogo.test.tsx
//
// CRUD del catálogo mobile-first: listado en cards, alta/edición en Dialog y
// baja con confirmación. Las Server Actions se mockean (sin DB ni red).

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/servicios/actions/servicios", () => ({
  crearServicio: vi.fn(),
  actualizarServicio: vi.fn(),
  eliminarServicio: vi.fn(),
}));

import {
  actualizarServicio,
  crearServicio,
  eliminarServicio,
} from "@/features/servicios/actions/servicios";
import { ServiciosCatalogo } from "./ServiciosCatalogo";
import type { Servicio } from "@/features/servicios/data/servicios";

const SERVICIOS: Servicio[] = [
  {
    id: "s1",
    negocio_id: "negocio-1",
    nombre: "Corte",
    precio: 12000,
    duracion_min: 30,
    activo: true,
    orden: 1,
    created_at: "2026-01-01T00:00:00Z",
    puesto_tipo: null,
  },
];

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(crearServicio).mockResolvedValue({ ok: true });
  vi.mocked(actualizarServicio).mockResolvedValue({ ok: true });
  vi.mocked(eliminarServicio).mockResolvedValue({ ok: true });
});

describe("ServiciosCatalogo", () => {
  it("lista los servicios con precio y duración", () => {
    render(
      <ServiciosCatalogo
        slug="pelo-test"
        servicios={SERVICIOS}
        onToast={vi.fn()}
      />,
    );

    expect(screen.getByText("Corte")).toBeInTheDocument();
    expect(screen.getByText("$12.000 · 30 min")).toBeInTheDocument();
  });

  it("da de alta un servicio desde el Dialog", async () => {
    const user = userEvent.setup();
    const onToast = vi.fn();
    render(
      <ServiciosCatalogo
        slug="pelo-test"
        servicios={SERVICIOS}
        onToast={onToast}
      />,
    );

    await user.click(screen.getByRole("button", { name: "+ Servicio" }));
    await user.type(screen.getByLabelText("Nombre del servicio"), "Barba");
    await user.type(screen.getByLabelText("Precio"), "6000");
    await user.type(screen.getByLabelText("Duración en minutos"), "20");
    await user.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(crearServicio).toHaveBeenCalled());
    const [, formData] = vi.mocked(crearServicio).mock.calls[0];
    expect(Object.fromEntries(formData)).toMatchObject({
      slug: "pelo-test",
      nombre: "Barba",
      precio: "6000",
      duracion_min: "20",
      activo: "on",
    });
    expect(onToast).toHaveBeenCalledWith("Servicio agregado ✓");
  });

  it("edita un servicio existente (prefill + servicio_id)", async () => {
    const user = userEvent.setup();
    render(
      <ServiciosCatalogo
        slug="pelo-test"
        servicios={SERVICIOS}
        onToast={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Editar servicio Corte" }),
    );
    expect(screen.getByLabelText("Nombre del servicio")).toHaveValue("Corte");
    expect(screen.getByLabelText("Precio")).toHaveValue(12000);

    await user.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(actualizarServicio).toHaveBeenCalled());
    const [, formData] = vi.mocked(actualizarServicio).mock.calls[0];
    expect(Object.fromEntries(formData)).toMatchObject({
      servicio_id: "s1",
      nombre: "Corte",
    });
  });

  it("muestra el selector de puesto solo con mostrarPuesto", async () => {
    const user = userEvent.setup();
    const { rerender } = render(
      <ServiciosCatalogo
        slug="pelo-test"
        servicios={SERVICIOS}
        onToast={vi.fn()}
        mostrarPuesto
      />,
    );

    await user.click(screen.getByRole("button", { name: "+ Servicio" }));
    const select = screen.getByLabelText("Necesita");
    expect(select).toBeInTheDocument();
    await user.selectOptions(select, "silla");
    await user.type(screen.getByLabelText("Nombre del servicio"), "Barba");
    await user.type(screen.getByLabelText("Precio"), "6000");
    await user.type(screen.getByLabelText("Duración en minutos"), "20");
    await user.click(screen.getByRole("button", { name: "Guardar" }));

    await waitFor(() => expect(crearServicio).toHaveBeenCalled());
    const [, formData] = vi.mocked(crearServicio).mock.calls[0];
    expect(Object.fromEntries(formData)).toMatchObject({
      puesto_tipo: "silla",
    });

    rerender(
      <ServiciosCatalogo
        slug="pelo-test"
        servicios={SERVICIOS}
        onToast={vi.fn()}
      />,
    );
    await user.click(screen.getByRole("button", { name: "+ Servicio" }));
    expect(screen.queryByLabelText("Necesita")).not.toBeInTheDocument();
  });

  it("elimina un servicio tras confirmar", async () => {
    const user = userEvent.setup();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    render(
      <ServiciosCatalogo
        slug="pelo-test"
        servicios={SERVICIOS}
        onToast={vi.fn()}
      />,
    );

    await user.click(
      screen.getByRole("button", { name: "Eliminar servicio Corte" }),
    );

    await waitFor(() => expect(eliminarServicio).toHaveBeenCalled());
    const [, formData] = vi.mocked(eliminarServicio).mock.calls[0];
    expect(Object.fromEntries(formData)).toMatchObject({
      servicio_id: "s1",
    });
  });
});
