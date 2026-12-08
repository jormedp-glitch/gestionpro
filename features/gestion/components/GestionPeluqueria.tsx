// features/gestion/components/GestionPeluqueria.tsx
//
// Módulo de gestión de peluquería (mobile-first): turnos con contadores por
// estado (confirmado/atendido/cobrado), búsqueda, alta en pocos toques
// (cliente → servicio → fecha/hora), cobro en la fila con el precio del
// servicio y acceso al catálogo editable. No hay sección "Cobros" aparte: el
// cobro vive en el turno (product decision).

"use client";

import { useEffect, useRef, useState, useActionState } from "react";
import {
  completarTurno,
  type TurnoActionResult,
} from "@/features/turnos/actions/turnos";
import { NuevoTurnoModal } from "@/features/turnos/components/NuevoTurnoModal";
import { NuevoClienteSimpleModal } from "@/features/clientes/components/NuevoClienteSimpleModal";
import { ServiciosCatalogo } from "@/features/servicios/components/ServiciosCatalogo";
import { RegistrarCobroContextoModal } from "@/features/cobros/components/RegistrarCobroContextoModal";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Servicio } from "@/features/servicios/data/servicios";
import type { Cobro } from "@/features/cobros/data/cobros";
import { formatARS, formatFecha, formatHora } from "@/lib/domain/formato";
import { totalCobradoDelMes } from "@/lib/domain/ingresos";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";
import { toast, Toaster } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";

type Filtro = "todos" | "confirmado" | "atendido" | "cobrado";

/** Botón de fila: marca el turno como atendido (estado completado). */
function AtenderTurnoBoton({
  slug,
  turnoId,
  onToast,
}: {
  slug: string;
  turnoId: string;
  onToast: (msg: string) => void;
}) {
  const [state, formAction, pending] = useActionState(completarTurno, {
    ok: false,
  } as TurnoActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast("Atendido ✓");
  }, [state, onToast]);

  return (
    <form action={formAction}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="turno_id" value={turnoId} />
      <button
        type="submit"
        disabled={pending}
        className="cursor-pointer rounded-lg border border-emerald-400/25 bg-emerald-400/10 px-2.5 py-1 text-xs text-emerald-700 dark:text-emerald-400"
      >
        {pending ? "..." : "✓ Atendido"}
      </button>
    </form>
  );
}

export function GestionPeluqueria({
  slug,
  negocioNombre,
  turnos,
  clientes,
  servicios,
  cobros,
  hoy,
}: {
  slug: string;
  negocioNombre: string;
  turnos: Turno[];
  clientes: Array<{ id: string; nombre: string; telefono: string | null }>;
  servicios: Servicio[];
  cobros: Cobro[];
  hoy: string;
}) {
  const showToast = (msg: string) => toast(msg, { duration: 3000 });
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [nuevoTurno, setNuevoTurno] = useState(false);
  const [nuevoCliente, setNuevoCliente] = useState(false);
  const [mostrarCatalogo, setMostrarCatalogo] = useState(false);
  const [cobrar, setCobrar] = useState<Turno | null>(null);
  const [editar, setEditar] = useState<Turno | null>(null);

  const servicioPorId = new Map(servicios.map((s) => [s.id, s]));
  // Cobro por turno: sirve para bloquear el turno y mostrar el monto real
  // cobrado (el `precio` del turno puede ser 0 en turnos viejos).
  const cobroPorTurno = new Map(
    cobros.filter((c) => c.turno_id).map((c) => [c.turno_id as string, c]),
  );
  const cobradoPorTurno = new Set(cobroPorTurno.keys());

  const totalMes = totalCobradoDelMes(cobros, hoy.slice(0, 7));
  const confirmados = turnos.filter((t) => t.estado === "confirmado").length;
  const atendidos = turnos.filter((t) => t.estado === "completado").length;
  const cobrados = cobradoPorTurno.size;

  const texto = busqueda.trim().toLowerCase();
  const turnosFiltrados = turnos
    .filter((t) => {
      const coincideTexto =
        texto === "" ||
        t.cliente_nombre.toLowerCase().includes(texto) ||
        t.servicio.toLowerCase().includes(texto);
      if (!coincideTexto) return false;
      if (filtro === "confirmado") return t.estado === "confirmado";
      if (filtro === "atendido") return t.estado === "completado";
      if (filtro === "cobrado") return cobradoPorTurno.has(t.id);
      return true;
    })
    .sort((a, b) =>
      b.fecha === a.fecha
        ? a.hora.localeCompare(b.hora)
        : b.fecha.localeCompare(a.fecha),
    );

  const contadores: Array<{ valor: Filtro; etiqueta: string; n: number }> = [
    { valor: "confirmado", etiqueta: "Confirmados", n: confirmados },
    { valor: "atendido", etiqueta: "Atendidos", n: atendidos },
    { valor: "cobrado", etiqueta: "Cobrados", n: cobrados },
  ];

  return (
    <div className="mx-auto max-w-[960px] px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 font-serif text-[1.6rem]">✂️ Servicios</h1>
          <p className="m-0 text-sm text-muted-foreground">
            Total del mes:{" "}
            <span className="font-bold text-accent-ink">
              {formatARS(totalMes)}
            </span>
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button
            variant="outline"
            onClick={() => setNuevoCliente(true)}
            className="rounded-[10px]"
          >
            + Agregar cliente
          </Button>
          <Button
            variant="outline"
            onClick={() => setMostrarCatalogo((v) => !v)}
            className="rounded-[10px]"
          >
            ⚙️ Revisar servicios
          </Button>
          <Button
            variant="accent"
            onClick={() => setNuevoTurno(true)}
            className="rounded-[10px] font-bold"
          >
            + Nuevo turno
          </Button>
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

      <div className="mb-4 grid grid-cols-3 gap-2">
        {contadores.map((c) => {
          const activo = filtro === c.valor;
          return (
            <button
              key={c.valor}
              type="button"
              aria-pressed={activo}
              onClick={() => setFiltro(activo ? "todos" : c.valor)}
              className={cn(
                "rounded-xl border-2 p-3 text-center transition",
                activo ? "border-accent shadow-md" : "border-transparent",
              )}
            >
              <div className="text-2xl font-bold">{c.n}</div>
              <div className="mt-1 text-xs leading-tight text-muted-foreground">
                {c.etiqueta}
              </div>
            </button>
          );
        })}
      </div>

      <Input
        type="search"
        placeholder="Buscar por cliente o servicio..."
        aria-label="Buscar turnos"
        value={busqueda}
        onChange={(e) => setBusqueda(e.target.value)}
        className="mb-4"
      />

      {turnosFiltrados.length === 0 ? (
        <EmptyState
          title={
            turnos.length === 0
              ? "Sin turnos todavía"
              : "Sin turnos que coincidan"
          }
          description="Creá un turno eligiendo cliente, servicio y horario."
          action={
            <Button variant="accent" onClick={() => setNuevoTurno(true)}>
              + Nuevo turno
            </Button>
          }
        />
      ) : (
        <div className="space-y-2">
          {turnosFiltrados.map((turno) => {
            const servicio = turno.servicio_id
              ? servicioPorId.get(turno.servicio_id)
              : undefined;
            const cobro = cobroPorTurno.get(turno.id);
            const cobrado = Boolean(cobro);
            const precio = Number(
              cobro?.monto ?? turno.precio ?? servicio?.precio ?? 0,
            );
            const atendido = turno.estado === "completado";
            return (
              <Card key={turno.id} className="p-4">
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-bold text-accent-ink">
                        {formatHora(turno.hora)}
                      </span>
                      <span className="truncate font-medium">
                        {turno.cliente_nombre}
                      </span>
                      <Badge
                        variant={
                          cobrado
                            ? "default"
                            : atendido
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {cobrado
                          ? "Cobrado"
                          : atendido
                            ? "Atendido"
                            : turno.estado}
                      </Badge>
                    </div>
                    <p className="m-0 mt-1 text-sm text-muted-foreground">
                      {formatFecha(turno.fecha)} · {turno.servicio}
                      {turno.duracion ? ` (${turno.duracion} min)` : ""}
                    </p>
                    <p className="m-0 text-sm font-medium">
                      {formatARS(precio)}
                    </p>
                  </div>
                  <div className="flex shrink-0 flex-col items-end gap-2">
                    {cobrado ? (
                      <span
                        className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground"
                        title="El turno ya está cobrado: no se puede editar ni volver a cobrar"
                      >
                        🔒 Cobrado
                      </span>
                    ) : (
                      <>
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setEditar(turno)}
                          className="rounded-[10px]"
                        >
                          ✏️ Editar
                        </Button>
                        {turno.estado === "confirmado" && (
                          <AtenderTurnoBoton
                            slug={slug}
                            turnoId={turno.id}
                            onToast={showToast}
                          />
                        )}
                        <Button
                          variant="accent"
                          size="sm"
                          onClick={() => setCobrar(turno)}
                          className="rounded-[10px] font-bold"
                        >
                          💵 Cobrar
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {nuevoCliente && (
        <NuevoClienteSimpleModal
          slug={slug}
          onClose={() => setNuevoCliente(false)}
          onToast={showToast}
        />
      )}

      {nuevoTurno && (
        <NuevoTurnoModal
          slug={slug}
          rubro="peluqueria"
          fechaInicial={hoy}
          hoy={hoy}
          turnosExistentes={turnos}
          servicios={servicios}
          clientes={clientes}
          onClose={() => setNuevoTurno(false)}
          onToast={showToast}
        />
      )}

      {editar && (
        <NuevoTurnoModal
          slug={slug}
          rubro="peluqueria"
          fechaInicial={editar.fecha}
          hoy={hoy}
          turno={editar}
          turnosExistentes={turnos}
          servicios={servicios}
          clientes={clientes}
          onClose={() => setEditar(null)}
          onToast={showToast}
        />
      )}

      {cobrar && (
        <RegistrarCobroContextoModal
          slug={slug}
          turnoId={cobrar.id}
          clienteId={cobrar.cliente_id}
          montoInicial={
            Number(
              cobrar.precio ??
                (cobrar.servicio_id
                  ? servicioPorId.get(cobrar.servicio_id)?.precio
                  : 0),
            ) || undefined
          }
          conceptoInicial={`${cobrar.servicio} — ${negocioNombre}`}
          onClose={() => setCobrar(null)}
          onToast={showToast}
        />
      )}

      <Toaster />
    </div>
  );
}
