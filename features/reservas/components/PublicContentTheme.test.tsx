// features/reservas/components/PublicContentTheme.test.tsx
//
// Contenedores raíz de los componentes de contenido público (seguimiento y
// portal del alumno): scope claro contra el modo oscuro del dispositivo.

import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/seguimiento/actions/seguimiento", () => ({
  aprobarPresupuestoWeb: vi.fn(),
}));
vi.mock("@/features/portal/actions/portal", () => ({
  avanzarSesionPortal: vi.fn(),
  desmarcarCompletadoPortal: vi.fn(),
  marcarCompletadoPortal: vi.fn(),
}));

import { SeguimientoContenido } from "@/features/seguimiento/components/SeguimientoContenido";
import { PortalAlumno } from "@/features/portal/components/PortalAlumno";
import type { SeguimientoPublico } from "@/features/seguimiento/contrato";
import type { PortalAlumno as PortalAlumnoData } from "@/features/portal/contrato";

function expectContenedorPublico(root: Element | null) {
  expect(root).not.toBeNull();
  const elemento = root as HTMLElement;
  expect(elemento.className).toContain("text-neutral-900");
  expect(elemento.style.colorScheme).toBe("light");
  expect(elemento.style.getPropertyValue("--background")).toBe("#ffffff");
  expect(elemento.style.getPropertyValue("--card-foreground")).toBe("#171717");
}

const EQUIPO: SeguimientoPublico = {
  estado: "recibido",
  numero_orden: "0042",
  categoria: "Notebook",
  marca: null,
  modelo: null,
  problema_reportado: "No enciende",
  fecha_ingreso: "2026-12-01T10:00:00Z",
  fecha_estimada_entrega: null,
  fecha_entrega: null,
  presupuesto: null,
  precio_final: null,
  cliente_nombre: "Ana",
  negocio_nombre: "Taller Test",
  historial: [],
};

const PORTAL: PortalAlumnoData = {
  alumno: { nombre: "Ana", objetivo: null, altura_cm: null },
  profe: { nombre: "Profe" },
  negocio: { nombre: "Gym Test", rubro: "gimnasio" },
  asignacion: null,
  completados: [],
  progreso: [],
  pagos: [],
};

describe("componentes de contenido público — scope claro", () => {
  it("SeguimientoContenido usa contenedor claro", () => {
    const { container } = render(
      <SeguimientoContenido
        slug="taller"
        orden="0042"
        token="11111111-1111-4111-8111-111111111111"
        equipo={EQUIPO}
        extra={null}
      />,
    );
    expectContenedorPublico(container.firstElementChild);
  });

  it("PortalAlumno usa contenedor claro", () => {
    const { container } = render(
      <PortalAlumno
        slug="gym"
        token="11111111-1111-4111-8111-111111111111"
        hoy="2026-12-30"
        portal={PORTAL}
        config={null}
        cuenta={null}
        claseHoy={null}
        profesionalNombre={null}
        profesionalFotoUrl={null}
        mensajeVideoUrl={null}
        congeladoDesde={null}
        clasesAlumno={[]}
        diasAsistidos={[]}
      />,
    );
    expectContenedorPublico(container.firstElementChild);
  });
});
