// features/reparaciones/components/FotosEquipo.test.tsx
//
// Tests del bloque de fotos de una reparación: el tipo elegido (Ingreso /
// Reparado) tiene que viajar en el FormData que recibe la Server Action, y
// una revalidación tardía no puede pisar la selección de la próxima foto.

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/features/reparaciones/actions/fotos", () => ({
  agregarFotoEquipo: vi.fn(),
  eliminarFotoEquipo: vi.fn(),
}));
vi.mock("@/features/media/components/SubirArchivo", () => ({
  SubirArchivo: ({ onCambio }: { onCambio: (url: string) => void }) => (
    <button type="button" onClick={() => onCambio("https://cdn.test/foto.jpg")}>
      subir-fake
    </button>
  ),
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));

import { agregarFotoEquipo } from "@/features/reparaciones/actions/fotos";
import { FotosEquipo } from "./FotosEquipo";

beforeEach(() => {
  vi.clearAllMocks();
});

const FOTO_INGRESO = {
  id: "f1",
  negocio_id: "negocio-1",
  equipo_id: "eq-1",
  url: "https://cdn.test/ingreso.jpg",
  tipo: "ingreso" as const,
  created_at: "2026-01-01T00:00:00Z",
};

describe("FotosEquipo", () => {
  it("envía tipo=reparado cuando se elige Reparado al subir la foto", async () => {
    const user = userEvent.setup();
    const envios: FormData[] = [];
    vi.mocked(agregarFotoEquipo).mockImplementation(async (_prev, formData) => {
      envios.push(formData);
      return { ok: true };
    });

    render(<FotosEquipo slug="taller-test" equipoId="eq-1" fotos={[]} />);

    await user.selectOptions(screen.getByLabelText("Tipo"), "reparado");
    await user.click(screen.getByRole("button", { name: "subir-fake" }));
    await user.click(screen.getByRole("button", { name: "Agregar foto" }));

    await waitFor(() => expect(agregarFotoEquipo).toHaveBeenCalled());
    expect(envios[0]?.get("tipo")).toBe("reparado");
  });

  it("una revalidación tardía no resetea el tipo elegido para la próxima foto", async () => {
    const user = userEvent.setup();
    const envios: FormData[] = [];
    vi.mocked(agregarFotoEquipo).mockImplementation(async (_prev, formData) => {
      envios.push(formData);
      return { ok: true };
    });

    const { rerender } = render(
      <FotosEquipo slug="taller-test" equipoId="eq-1" fotos={[]} />,
    );
    await user.selectOptions(screen.getByLabelText("Tipo"), "reparado");

    // Llega la revalidación de una foto anterior con el formulario ya editado.
    rerender(
      <FotosEquipo slug="taller-test" equipoId="eq-1" fotos={[FOTO_INGRESO]} />,
    );

    await user.click(screen.getByRole("button", { name: "subir-fake" }));
    await user.click(screen.getByRole("button", { name: "Agregar foto" }));

    await waitFor(() => expect(agregarFotoEquipo).toHaveBeenCalled());
    expect(envios[0]?.get("tipo")).toBe("reparado");
  });
});
