// lib/domain/profesionales.test.ts
//
// Reglas del equipo del negocio: etiqueta del rol por rubro (con default para
// rubros desconocidos) y visibilidad del selector (solo con 2+ activos).

import { describe, expect, it } from "vitest";
import {
  etiquetaRolPorRubro,
  mostrarSelectorProfesional,
} from "./profesionales";

describe("etiquetaRolPorRubro", () => {
  it("peluquería → Peluquero/a", () => {
    expect(etiquetaRolPorRubro("peluqueria")).toBe("Peluquero/a");
  });

  it("servicio técnico → Técnico/a", () => {
    expect(etiquetaRolPorRubro("servicio_tecnico")).toBe("Técnico/a");
  });

  it("profesor → Profe", () => {
    expect(etiquetaRolPorRubro("profesor")).toBe("Profe");
  });

  it("gimnasio → Profe", () => {
    expect(etiquetaRolPorRubro("gimnasio")).toBe("Profe");
  });

  it("rubro desconocido → Profesional", () => {
    expect(etiquetaRolPorRubro("otro")).toBe("Profesional");
    expect(etiquetaRolPorRubro("")).toBe("Profesional");
  });
});

describe("mostrarSelectorProfesional", () => {
  it("oculta el selector con 0 o 1 activos", () => {
    expect(mostrarSelectorProfesional(0)).toBe(false);
    expect(mostrarSelectorProfesional(1)).toBe(false);
  });

  it("muestra el selector con 2 o más activos", () => {
    expect(mostrarSelectorProfesional(2)).toBe(true);
    expect(mostrarSelectorProfesional(3)).toBe(true);
  });
});
