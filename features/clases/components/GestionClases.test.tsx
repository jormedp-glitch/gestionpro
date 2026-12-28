// features/clases/components/GestionClases.test.tsx
//
// Clases de varios días: la clase aparece en el grupo de cada día, el contador
// de cupo es el de la lista única y "Pasar lista" solo se ofrece el día que
// corresponde (y nunca en una clase desactivada).

import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/clases/actions/clases", () => ({
  actualizarClase: vi.fn(),
  alternarActivoClase: vi.fn(),
  crearClase: vi.fn(),
  desinscribirAlumno: vi.fn(),
  inscribirAlumno: vi.fn(),
  marcarAsistencia: vi.fn(),
}));
vi.mock("@/lib/ui/toast", () => ({ toast: vi.fn(), Toaster: () => null }));

import { alternarActivoClase } from "@/features/clases/actions/clases";
import type {
  ClaseGrupal,
  ClaseInscripcion,
} from "@/features/clases/data/clases";
import { toast } from "@/lib/ui/toast";
import { GestionClases } from "./GestionClases";

const CLASE_FUNCIONAL: ClaseGrupal = {
  id: "clase-1",
  negocio_id: "negocio-1",
  nombre: "Funcional",
  grupo: "Mañana",
  dia_semana: 1,
  dias_semana: [1, 3, 5],
  hora: "09:00:00",
  duracion_min: 60,
  cupo: 10,
  profesional_id: null,
  activo: true,
  created_at: "2026-01-01T00:00:00Z",
};

const INSCRIPCIONES: ClaseInscripcion[] = [
  {
    id: "insc-1",
    negocio_id: "negocio-1",
    clase_id: "clase-1",
    alumno_id: "alumno-1",
    created_at: "2026-01-01T00:00:00Z",
  },
];

function renderClases(hoy: string, clases: ClaseGrupal[] = [CLASE_FUNCIONAL]) {
  return render(
    <GestionClases
      slug="gym-test"
      clases={clases}
      inscripciones={INSCRIPCIONES}
      asistenciasHoy={[]}
      alumnos={[{ id: "alumno-1", nombre: "Ana" }]}
      profesionales={[]}
      hoy={hoy}
    />,
  );
}

// 2026-09-28 lunes, 29 martes, 30 miércoles.
const LUNES = "2026-09-28";
const MARTES = "2026-09-29";
const MIERCOLES = "2026-09-30";

describe("GestionClases (varios días)", () => {
  it("muestra la clase en el grupo de cada día con la etiqueta y el cupo único", () => {
    renderClases(LUNES);

    expect(screen.getByRole("heading", { name: "Lunes" })).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Miércoles" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Viernes" }),
    ).toBeInTheDocument();
    // Una misma clase (mismos inscriptos/cupo) en los 3 grupos.
    expect(screen.getAllByText("Funcional")).toHaveLength(3);
    expect(screen.getAllByText(/Lun, Mié y Vie/)).toHaveLength(3);
    expect(screen.getAllByText(/1\/10/)).toHaveLength(3);
  });

  it("hoy martes (no es día de la clase): no ofrece Pasar lista", () => {
    renderClases(MARTES);

    expect(
      screen.queryByRole("button", { name: /Pasar lista/ }),
    ).not.toBeInTheDocument();
  });

  it("hoy miércoles (es día de la clase): ofrece Pasar lista una sola vez", () => {
    renderClases(MIERCOLES);

    expect(screen.getAllByRole("button", { name: /Pasar lista/ })).toHaveLength(
      1,
    );
  });

  it("clase desactivada: no ofrece Pasar lista aunque hoy sea su día", () => {
    renderClases(MIERCOLES, [{ ...CLASE_FUNCIONAL, activo: false }]);

    expect(
      screen.queryByRole("button", { name: /Pasar lista/ }),
    ).not.toBeInTheDocument();
  });

  it("al editar una clase vieja de un día, solo ese día queda tildado", async () => {
    const user = userEvent.setup();
    const vieja: ClaseGrupal = {
      ...CLASE_FUNCIONAL,
      dia_semana: 3,
      dias_semana: null,
    };
    renderClases(MIERCOLES, [vieja]);

    await user.click(screen.getByRole("button", { name: /Editar/ }));

    expect(screen.getByLabelText("Lunes")).not.toBeChecked();
    expect(screen.getByLabelText("Miércoles")).toBeChecked();
    expect(screen.getByLabelText("Viernes")).not.toBeChecked();
  });

  it("al desactivar avisa 'Clase desactivada' y al activar 'Clase activada'", async () => {
    const user = userEvent.setup();
    vi.mocked(toast).mockClear();
    vi.mocked(alternarActivoClase).mockResolvedValueOnce({
      ok: true,
      activo: false,
    });
    const { unmount } = renderClases(LUNES);

    await user.click(screen.getAllByRole("button", { name: "Desactivar" })[0]);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Clase desactivada", {
        duration: 3000,
      }),
    );
    unmount();

    vi.mocked(toast).mockClear();
    vi.mocked(alternarActivoClase).mockResolvedValueOnce({
      ok: true,
      activo: true,
    });
    renderClases(LUNES, [{ ...CLASE_FUNCIONAL, activo: false }]);

    await user.click(screen.getAllByRole("button", { name: "Activar" })[0]);
    await waitFor(() =>
      expect(toast).toHaveBeenCalledWith("Clase activada", { duration: 3000 }),
    );
  });
});
