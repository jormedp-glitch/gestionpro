// features/reparaciones/components/ReparacionesLista.tsx
//
// Listado de reparaciones (client component). Recibe los equipos ya leídos
// en el Server Component (R8) y hace el filtrado local por estado/búsqueda,
// con los 9 estados desde lib/domain (R1: esperando_aprobacion ya no falta).
// Migrado a tokens/primitivas (fase5-ui P7): cero clases de paleta cruda
// (neutros → tokens), EmptyState en lista vacía (REQ-FS-2) y
// primitivas lib/ui (Input, Badge, buttonVariants).

"use client";

import { useState } from "react";
import { ESTADOS, ESTADOS_CONTADORES } from "@/lib/domain/estados-reparacion";
import { diasEntreFechas } from "@/lib/domain/agenda";
import { fechaArgentina, formatARS, formatFecha } from "@/lib/domain/formato";
import { calcularSaldoReparacion } from "@/lib/domain/reparaciones-cobro";
import { ServiciosCatalogo } from "@/features/servicios/components/ServiciosCatalogo";
import type { Servicio } from "@/features/servicios/data/servicios";
import { Badge } from "@/lib/ui/badge";
import { buttonVariants } from "@/lib/ui/button";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";
import { toast, Toaster } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";
import type {
  CobroEquipo,
  EquipoConCliente,
} from "@/features/reparaciones/data/reparaciones";
import type { Profesional } from "@/features/profesionales/data/profesionales";

function colorDias(d: number) {
  return d <= 3
    ? "text-green-600 dark:text-green-400"
    : d <= 7
      ? "text-yellow-600 dark:text-yellow-400"
      : "text-red-600 font-bold dark:text-red-400";
}

export function ReparacionesLista({
  slug,
  equipos,
  servicios,
  cobrosEquipo,
  hoy,
  estadoInicial,
  profesionales,
}: {
  slug: string;
  equipos: EquipoConCliente[];
  /** Catálogo del taller: alta/edición del precio de los servicios. */
  servicios: Servicio[];
  /** Cobros con equipo_id del negocio (saldo/deuda por equipo). */
  cobrosEquipo: CobroEquipo[];
  /** Fecha de hoy en Argentina (YYYY-MM-DD). */
  hoy: string;
  /** Filtro inicial desde `?estado=` (links del dashboard). */
  estadoInicial?: string;
  /** Equipo del negocio (Ronda 5): filtro por técnico. */
  profesionales: Profesional[];
}) {
  const [filtroEstado, setFiltroEstado] = useState(
    estadoInicial && ESTADOS.some((e) => e.valor === estadoInicial)
      ? estadoInicial
      : "todos",
  );
  const [filtroTecnico, setFiltroTecnico] = useState("todos");
  const [busqueda, setBusqueda] = useState("");
  const [mostrarCatalogo, setMostrarCatalogo] = useState(false);
  const showToast = (msg: string) => toast(msg, { duration: 3000 });
  const servicioPorId = new Map(servicios.map((s) => [s.id, s]));

  // Saldo por equipo con la única fuente del dominio (presupuesto − cobros).
  const pagadoPorEquipo = new Map<string, number>();
  for (const cobro of cobrosEquipo) {
    pagadoPorEquipo.set(
      cobro.equipo_id,
      (pagadoPorEquipo.get(cobro.equipo_id) ?? 0) + Number(cobro.monto || 0),
    );
  }
  function saldoDe(equipo: EquipoConCliente) {
    const pagado = pagadoPorEquipo.get(equipo.id) ?? 0;
    return calcularSaldoReparacion({
      presupuesto: equipo.presupuesto,
      cobros: [{ monto: pagado }],
    });
  }

  const conDeuda = equipos.filter((e) => {
    const { saldo } = saldoDe(e);
    return e.estado === "entregado" && saldo > 0;
  }).length;

  const texto = busqueda.trim().toLowerCase();
  const tecnicosConEquipos = profesionales.filter((p) =>
    equipos.some((e) => e.tecnico_id === p.id),
  );
  const mostrarFiltroTecnico = tecnicosConEquipos.length >= 2;
  const equiposFiltrados = equipos
    .filter((e) => {
      const { saldo } = saldoDe(e);
      const coincideEstado =
        filtroEstado === "todos" ||
        (filtroEstado === "con_deuda"
          ? e.estado === "entregado" && saldo > 0
          : e.estado === filtroEstado);
      const coincideTecnico =
        filtroTecnico === "todos" || e.tecnico_id === filtroTecnico;
      const coincideBusqueda =
        texto === "" ||
        e.numero_orden?.toLowerCase().includes(texto) ||
        (e.clientes?.nombre || "").toLowerCase().includes(texto) ||
        (e.clientes?.telefono || "").includes(busqueda.trim()) ||
        (e.marca || "").toLowerCase().includes(texto) ||
        (e.modelo || "").toLowerCase().includes(texto) ||
        (e.numero_serie || "").toLowerCase().includes(texto);
      return coincideEstado && coincideTecnico && coincideBusqueda;
    })
    .sort((a, b) => {
      const aEntregado = a.estado === "entregado";
      const bEntregado = b.estado === "entregado";
      if (aEntregado !== bEntregado) return aEntregado ? 1 : -1;
      if (aEntregado) {
        // Entregados al final, el más reciente primero.
        return (b.fecha_entrega ?? b.fecha_ingreso).localeCompare(
          a.fecha_entrega ?? a.fecha_ingreso,
        );
      }
      // Activos primero: más viejos arriba.
      return a.fecha_ingreso.localeCompare(b.fecha_ingreso);
    });

  function contarEstado(estado: string) {
    return equipos.filter((e) => e.estado === estado).length;
  }

  function diasEnTaller(fecha: string) {
    return Math.max(0, diasEntreFechas(fechaArgentina(fecha), hoy));
  }

  return (
    <div className="mx-auto max-w-6xl p-4">
      <div className="mb-6 flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold">🔧 Reparaciones</h1>
          <p className="text-sm text-muted-foreground">
            {equipos.length} equipos en total
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setMostrarCatalogo((v) => !v)}
            className={cn(buttonVariants({ variant: "outline" }), "rounded-lg")}
          >
            ⚙️ Revisar servicios
          </button>
          <a
            href={"/" + slug + "/reparaciones/nuevo"}
            className={cn(buttonVariants({ variant: "accent" }), "rounded-lg")}
          >
            + Nueva reparación
          </a>
        </div>
      </div>

      {mostrarCatalogo && (
        <div className="mb-6 rounded-xl border border-border bg-card p-4">
          <ServiciosCatalogo
            slug={slug}
            servicios={servicios}
            onToast={showToast}
          />
        </div>
      )}

      <div className="mb-6 grid grid-cols-2 gap-2 sm:grid-cols-5">
        {ESTADOS_CONTADORES.map((val) => {
          const est = ESTADOS.find((e) => e.valor === val)!;
          const activo = filtroEstado === val;
          return (
            <button
              key={val}
              type="button"
              aria-pressed={activo}
              onClick={() => setFiltroEstado(activo ? "todos" : val)}
              className={cn(
                "rounded-xl border-2 p-3 text-center transition",
                activo ? "border-accent shadow-md" : "border-transparent",
                est.color,
              )}
            >
              <div className="text-2xl font-bold">{contarEstado(val)}</div>
              <div className="mt-1 text-xs leading-tight">{est.etiqueta}</div>
            </button>
          );
        })}
        <button
          type="button"
          aria-pressed={filtroEstado === "con_deuda"}
          onClick={() =>
            setFiltroEstado(
              filtroEstado === "con_deuda" ? "todos" : "con_deuda",
            )
          }
          className={cn(
            "rounded-xl border-2 p-3 text-center transition",
            filtroEstado === "con_deuda"
              ? "border-accent shadow-md"
              : "border-transparent",
            "bg-orange-100 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300",
          )}
        >
          <div className="text-2xl font-bold">{conDeuda}</div>
          <div className="mt-1 text-xs leading-tight">Con deuda</div>
        </button>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <Input
          type="text"
          placeholder="Buscar por N° orden, cliente, teléfono, marca, modelo o serie..."
          aria-label="Buscar reparaciones"
          value={busqueda}
          onChange={(e) => setBusqueda(e.target.value)}
          className="flex-1"
        />
        <select
          value={filtroEstado}
          onChange={(e) => setFiltroEstado(e.target.value)}
          aria-label="Filtrar por estado"
          className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
        >
          <option value="todos">Todos los estados</option>
          {ESTADOS.map((e) => (
            <option key={e.valor} value={e.valor}>
              {e.etiqueta}
            </option>
          ))}
          <option value="con_deuda">Con deuda</option>
        </select>
        {mostrarFiltroTecnico && (
          <select
            value={filtroTecnico}
            onChange={(e) => setFiltroTecnico(e.target.value)}
            aria-label="Filtrar por técnico"
            className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            <option value="todos">Todos los técnicos</option>
            {tecnicosConEquipos.map((tecnico) => (
              <option key={tecnico.id} value={tecnico.id}>
                Equipos de {tecnico.nombre}
              </option>
            ))}
          </select>
        )}
      </div>

      {equiposFiltrados.length === 0 ? (
        equipos.length === 0 ? (
          <EmptyState
            title="¡Todavía no hay reparaciones!"
            description="Ingresá la primera."
            action={
              <a
                href={"/" + slug + "/reparaciones/nuevo"}
                className={cn(
                  buttonVariants({ variant: "accent" }),
                  "rounded-lg",
                )}
              >
                + Nueva reparación
              </a>
            }
          />
        ) : (
          <EmptyState title="No hay equipos que coincidan." />
        )
      ) : (
        <div className="space-y-2">
          {equiposFiltrados.map((equipo) => {
            const estadoInfo = ESTADOS.find((e) => e.valor === equipo.estado);
            const { pagado, saldo } = saldoDe(equipo);
            const entregado = equipo.estado === "entregado";
            const finalizado = entregado || equipo.estado === "sin_reparacion";
            const dias = diasEnTaller(equipo.fecha_ingreso);
            return (
              <a
                key={equipo.id}
                href={"/" + slug + "/reparaciones/" + equipo.id}
                className="block rounded-xl border border-border bg-card p-4 transition hover:border-accent/50 hover:shadow-md"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-accent-ink">
                        {equipo.numero_orden}
                      </span>
                      <Badge
                        className={cn("border-transparent", estadoInfo?.color)}
                      >
                        {estadoInfo?.etiqueta}
                      </Badge>
                      {equipo.estado === "listo_para_retirar" && (
                        <span className="animate-pulso-halo rounded-full bg-green-700 px-2 py-0.5 text-xs text-white">
                          ¡Listo!
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-medium">
                      {equipo.categoria}
                      {equipo.marca ? " · " + equipo.marca : ""}
                      {equipo.modelo ? " " + equipo.modelo : ""}
                    </div>
                    {equipo.servicio_id && (
                      <div className="mt-0.5 text-sm text-muted-foreground">
                        🛠️{" "}
                        {servicioPorId.get(equipo.servicio_id)?.nombre ??
                          "Servicio"}
                      </div>
                    )}
                    <div className="mt-0.5 text-sm text-muted-foreground">
                      👤 {equipo.clientes?.nombre || "Sin cliente"}
                      {equipo.tecnico_asignado
                        ? " · 🔧 " + equipo.tecnico_asignado
                        : ""}
                    </div>
                    <div className="mt-0.5 truncate text-sm text-muted-foreground">
                      {equipo.problema_reportado}
                    </div>
                  </div>
                  <div className="shrink-0 text-right">
                    {finalizado ? (
                      equipo.fecha_entrega ? (
                        <div className="text-xs text-muted-foreground">
                          Entregado {formatFecha(equipo.fecha_entrega)}
                        </div>
                      ) : null
                    ) : (
                      <div className={"text-sm " + colorDias(dias)}>
                        {dias === 0 ? "Hoy" : dias + "d"}
                      </div>
                    )}
                    {entregado && saldo > 0 && (
                      <Badge className="mt-1 border-transparent bg-orange-100 text-orange-700 dark:bg-orange-400/15 dark:text-orange-300">
                        Debe {formatARS(saldo)}
                      </Badge>
                    )}
                    {!finalizado && pagado > 0 && saldo > 0 && (
                      <Badge className="mt-1 border-transparent bg-amber-100 text-amber-700 dark:bg-amber-400/15 dark:text-amber-300">
                        Seña {formatARS(pagado)}
                      </Badge>
                    )}
                    {equipo.precio_final != null && (
                      <div className="mt-1 text-sm font-bold">
                        {formatARS(equipo.precio_final)}
                      </div>
                    )}
                    {equipo.presupuesto != null &&
                      equipo.precio_final == null && (
                        <div className="mt-1 text-sm text-yellow-600 dark:text-yellow-400">
                          {formatARS(equipo.presupuesto)}
                        </div>
                      )}
                  </div>
                </div>
              </a>
            );
          })}
        </div>
      )}

      <Toaster />
    </div>
  );
}
