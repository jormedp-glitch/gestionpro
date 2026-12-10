// lib/domain/profesionales.ts
//
// Equipo del negocio (profesionales). Dominio puro y determinista: sin Next ni
// Supabase. La etiqueta del rol depende del rubro y el selector solo aparece
// cuando hay más de un integrante activo (con uno solo no hay nada que elegir).

/** Rubros que trabajan con un equipo de personas asignables. */
export type RubroConEquipo =
  "peluqueria" | "servicio_tecnico" | "profesor" | "gimnasio";

/** Cómo se llama cada integrante del equipo según el rubro. */
export function etiquetaRolPorRubro(rubro: string): string {
  switch (rubro) {
    case "peluqueria":
      return "Peluquero/a";
    case "servicio_tecnico":
      return "Técnico/a";
    case "profesor":
    case "gimnasio":
      return "Profe";
    default:
      return "Profesional";
  }
}

/**
 * True solo cuando hay al menos dos integrantes activos. Con 0 o 1 no tiene
 * sentido mostrar un selector: no hay alternativa para elegir.
 */
export function mostrarSelectorProfesional(cantidadActivos: number): boolean {
  return cantidadActivos >= 2;
}

/** Datos mínimos de un profesional para listas y selectores. */
export interface ProfesionalResumen {
  id: string;
  nombre: string;
  activo: boolean;
  foto_url: string | null;
}
