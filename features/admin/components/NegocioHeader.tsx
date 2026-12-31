// features/admin/components/NegocioHeader.tsx
//
// Encabezado compartido del negocio (client component, issue #183): icono +
// nombre + navegación por rubro + link a Usuarios (solo owner) + logout. La
// navegación es el CORE COMÚN (Dashboard · Agenda · Caja) más EXACTAMENTE UNA
// entrada de gestión por rubro:
//   - profesor/gimnasio → "Alumnos" (módulo consolidado /gestion)
//   - peluquería        → "Turnos y cobros" (mismo /gestion, dispatch por rubro)
//   - servicio_tecnico  → "Reparaciones" (ruta existente /reparaciones)
// Se eliminaron las pestañas sueltas Cobros/Clientes/Rutinas/Entrenamientos:
// el cobro y los entrenamientos viven dentro del módulo de gestión.
//
// Se usa en DOS contextos:
//   - dentro de NegocioShell (switcher de vista sin cambio de ruta): las tabs
//     del core son <button> y delegan en `onVista`;
//   - en rutas con guard server (/gestion, /reparaciones, /usuarios): no hay
//     `onVista`, así que las tabs son links con `?vista=` (dashboard/agenda/
//     caja) y la gestión es un link directo a su ruta.
// `activa` marca la sección actual en ambos contextos.

"use client";

import { logout } from "@/lib/auth/actions";
import { Button } from "@/lib/ui/button";
import { cn } from "@/lib/ui/utils";
import { iconoRubro } from "@/lib/ui/theme";
import { esRubroConReservas } from "@/lib/domain/reservas";
import type { Negocio } from "@/lib/auth/dal";

/** Vistas del shell (switcher por estado, sin cambio de ruta). */
export type Vista =
  | "dashboard"
  | "agenda"
  | "reservas"
  | "clientes"
  | "alumnos"
  | "rutinas"
  | "cobros"
  | "gastos";

/** Sección marcada como activa: vista del shell o ruta con guard server. */
export type SeccionNav =
  Vista | "gestion" | "reparaciones" | "usuarios" | "configuracion";

/** Clases de tab activa/inactiva (idénticas a las del shell original). */
function estiloTab(activo: boolean) {
  return cn(
    "cursor-pointer rounded-lg border-none px-3.5 py-2 text-xs transition-colors",
    activo
      ? "bg-accent/15 font-medium text-accent-ink"
      : "bg-transparent text-muted-foreground",
  );
}

/** Extra de los tabs-link: mismo box que los botones, sin subrayado. */
const estiloLink = "inline-flex items-center no-underline";

export function NegocioHeader({
  slug,
  negocio,
  esOwner,
  activa,
  onVista,
  reservasNuevas = 0,
}: {
  slug: string;
  negocio: Negocio;
  esOwner: boolean;
  activa: SeccionNav;
  onVista?: (v: Vista) => void;
  /** Contador "Reservas nuevas" (Ronda 10): turnos online sin ver. */
  reservasNuevas?: number;
}) {
  const mostrarReservas = esRubroConReservas(negocio.rubro);
  const etiquetaReservas =
    reservasNuevas > 0 ? `🔔 Reservas (${reservasNuevas})` : "🔔 Reservas";
  // Tab de vista: botón cuando hay switcher (shell); link con `?vista=`
  // cuando se renderiza desde una ruta (el page server resuelve la vista).
  const tabVista = (v: Vista, label: string) =>
    onVista ? (
      <button
        key={v}
        onClick={() => onVista(v)}
        className={estiloTab(activa === v)}
      >
        {label}
      </button>
    ) : (
      <a
        key={v}
        href={"/" + slug + (v === "dashboard" ? "" : "?vista=" + v)}
        className={cn(estiloTab(activa === v), estiloLink)}
      >
        {label}
      </a>
    );

  // Entrada única de gestión por rubro.
  const gestion =
    negocio.rubro === "servicio_tecnico" ? (
      <a
        key="reparaciones"
        href={"/" + slug + "/reparaciones"}
        className={cn(estiloTab(activa === "reparaciones"), estiloLink)}
      >
        🔧 Reparaciones
      </a>
    ) : negocio.rubro === "peluqueria" ? (
      <a
        key="gestion"
        href={"/" + slug + "/gestion"}
        className={cn(estiloTab(activa === "gestion"), estiloLink)}
      >
        ✂️ Turnos y cobros
      </a>
    ) : (
      <a
        key="gestion"
        href={"/" + slug + "/gestion"}
        className={cn(estiloTab(activa === "gestion"), estiloLink)}
      >
        🏃 Alumnos
      </a>
    );

  return (
    <div className="flex min-h-14 flex-wrap items-center gap-4 border-b border-accent/15 bg-card px-5">
      <span className="text-[1.3rem]">{iconoRubro(negocio.rubro)}</span>
      <span className="font-bold text-accent-ink">
        {negocio.nombre}
        {/* D5: disciplina inline solo para profesor y solo si existe
            (DB la normaliza con nullif(btrim()); el guard trim() cubre
            también strings de whitespace para no renderizar separador vacío). */}
        {negocio.rubro === "profesor" &&
          negocio.disciplina?.trim() &&
          ` — ${negocio.disciplina.trim()}`}
      </span>
      <nav className="flex flex-1 gap-1 overflow-x-auto">
        {tabVista("dashboard", "📊 Dashboard")}
        {tabVista("agenda", "📅 Agenda")}
        {mostrarReservas && tabVista("reservas", etiquetaReservas)}
        {gestion}
        {tabVista("gastos", "💸 Caja")}
        {/* R6 (D3): el link a /usuarios solo lo ve el owner. */}
        {esOwner && (
          <>
            <a
              href={"/" + slug + "/usuarios"}
              className={cn(estiloTab(activa === "usuarios"), estiloLink)}
            >
              👥 Usuarios
            </a>
            <a
              href={"/" + slug + "/configuracion"}
              className={cn(estiloTab(activa === "configuracion"), estiloLink)}
            >
              ⚙️ Config
            </a>
          </>
        )}
      </nav>
      <form action={logout}>
        <Button
          type="submit"
          variant="outline"
          size="sm"
          className="text-muted-foreground"
        >
          Salir
        </Button>
      </form>
    </div>
  );
}
