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
  marcarNoAsistio,
  type TurnoActionResult,
} from "@/features/turnos/actions/turnos";
import { NuevoTurnoModal } from "@/features/turnos/components/NuevoTurnoModal";
import { NuevoClienteSimpleModal } from "@/features/clientes/components/NuevoClienteSimpleModal";
import { ServiciosCatalogo } from "@/features/servicios/components/ServiciosCatalogo";
import { RegistrarCobroContextoModal } from "@/features/cobros/components/RegistrarCobroContextoModal";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Servicio } from "@/features/servicios/data/servicios";
import type { Cobro } from "@/features/cobros/data/cobros";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import type { Puesto } from "@/features/puestos/data/puestos";
import { diasDeLaSemana, sumarDias } from "@/lib/domain/agenda";
import type { ConfigNegocio } from "@/lib/domain/config-negocio";
import type { Horarios } from "@/lib/domain/horarios";
import { formatARS, formatFecha, formatHora } from "@/lib/domain/formato";
import { etiquetaMedioPago } from "@/lib/domain/medios-pago";
import {
  mensajeAgradecimiento,
  mensajeRecordatorioTurnoManana,
} from "@/lib/domain/mensajes";
import { totalCobradoDelMes } from "@/lib/domain/ingresos";
import { etiquetaEstadoTurno, sinCerrar } from "@/lib/domain/turnos";
import { buildWhatsAppLink, telefonoIncompleto } from "@/lib/domain/wa";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { Input } from "@/lib/ui/input";
import { toast, Toaster } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";

type Filtro =
  "todos" | "confirmado" | "atendido" | "cobrado" | "por_cobrar" | "sin_cerrar";
type Periodo = "hoy" | "semana" | "mes" | "todos";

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

/** Botón de fila: marca que el cliente no vino (estado no_asistio). */
function NoVinoBoton({
  slug,
  turnoId,
  onToast,
}: {
  slug: string;
  turnoId: string;
  onToast: (msg: string) => void;
}) {
  const [state, formAction, pending] = useActionState(marcarNoAsistio, {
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
    onToast("Marcado: no vino");
  }, [state, onToast]);

  return (
    <form action={formAction}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="turno_id" value={turnoId} />
      <button
        type="submit"
        disabled={pending}
        className="cursor-pointer rounded-lg border border-amber-400/25 bg-amber-400/10 px-2.5 py-1 text-xs text-amber-700 dark:text-amber-400"
      >
        {pending ? "..." : "No vino"}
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
  ahora,
  configPublica,
  profesionales,
  puestos,
  horarios,
  esOwner = false,
}: {
  slug: string;
  negocioNombre: string;
  turnos: Turno[];
  clientes: Array<{ id: string; nombre: string; telefono: string | null }>;
  servicios: Servicio[];
  cobros: Cobro[];
  hoy: string;
  /** Hora actual en hora argentina (HH:MM) para detectar turnos sin cerrar. */
  ahora: string;
  /** Config pública del negocio (dirección para recordatorios). */
  configPublica: ConfigNegocio | null;
  /** Equipo del negocio: selector de profesional en el alta/edición. */
  profesionales: Profesional[];
  /** Puestos físicos (peluquería): disponibilidad en el alta/edición. */
  puestos: Puesto[];
  /** Horarios de atención del negocio (Ronda 9). */
  horarios?: Horarios | null;
  /** Solo el dueño puede forzar turnos fuera del horario. */
  esOwner?: boolean;
}) {
  const showToast = (msg: string) => toast(msg, { duration: 3000 });
  const [busqueda, setBusqueda] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("todos");
  const [periodo, setPeriodo] = useState<Periodo>("hoy");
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

  function precioDe(turno: Turno): number {
    const servicio = turno.servicio_id
      ? servicioPorId.get(turno.servicio_id)
      : undefined;
    return Number(turno.precio ?? servicio?.precio ?? 0);
  }

  // Período: Hoy (default), semana actual (lunes a domingo), mes actual o todo.
  const diasSemana = new Set(diasDeLaSemana(hoy).map((d) => d.fecha));
  const mesActual = hoy.slice(0, 7);
  const turnosDelPeriodo = turnos.filter((t) => {
    if (periodo === "hoy") return t.fecha === hoy;
    if (periodo === "semana") return diasSemana.has(t.fecha);
    if (periodo === "mes") return t.fecha.startsWith(mesActual);
    return true;
  });

  const totalMes = totalCobradoDelMes(cobros, mesActual);
  const confirmados = turnosDelPeriodo.filter(
    (t) => t.estado === "confirmado",
  ).length;
  const atendidos = turnosDelPeriodo.filter(
    (t) => t.estado === "completado",
  ).length;
  const cobrados = turnosDelPeriodo.filter((t) =>
    cobradoPorTurno.has(t.id),
  ).length;

  // "Por cobrar" es plata pendiente de toda la historia: no depende del período.
  const turnosPorCobrar = turnos.filter(
    (t) => t.estado === "completado" && !cobradoPorTurno.has(t.id),
  );
  const montoPorCobrar = turnosPorCobrar.reduce(
    (total, t) => total + precioDe(t),
    0,
  );

  // "Sin cerrar" son turnos confirmados ya vencidos que nadie resolvió: la
  // plata se escapaba de "Por cobrar". También ignora el período.
  const turnosSinCerrar = turnos.filter((t) => sinCerrar(t, hoy, ahora));

  // Recordatorios de mañana: turnos confirmados para el día siguiente.
  const manana = sumarDias(hoy, 1);
  const telefonoDe = (t: Turno): string =>
    (
      t.telefono?.trim() ||
      clientes.find((c) => c.id === t.cliente_id)?.telefono ||
      ""
    ).trim();
  const recordatoriosManana = turnos
    .filter((t) => t.fecha === manana && t.estado === "confirmado")
    .sort((a, b) => a.hora.localeCompare(b.hora));

  function waRecordatorio(t: Turno): string | null {
    const tel = telefonoDe(t);
    if (!tel || telefonoIncompleto(tel)) return null;
    return buildWhatsAppLink(
      tel,
      mensajeRecordatorioTurnoManana(
        t.cliente_nombre || "cliente",
        formatHora(t.hora),
        t.servicio,
        negocioNombre,
        configPublica?.direccion,
      ),
    );
  }

  function recordarATodos() {
    for (const t of recordatoriosManana) {
      const url = waRecordatorio(t);
      if (url) window.open(url, "_blank");
    }
  }

  function agradecer(t: Turno) {
    const tel = telefonoDe(t);
    if (!tel || telefonoIncompleto(tel)) return;
    window.open(
      buildWhatsAppLink(
        tel,
        mensajeAgradecimiento(negocioNombre, t.cliente_nombre || "cliente"),
      ),
      "_blank",
    );
  }

  const texto = busqueda.trim().toLowerCase();
  // Cuando el filtro es "Por cobrar" o "Sin cerrar" se ignora el período.
  const base =
    filtro === "por_cobrar" || filtro === "sin_cerrar"
      ? turnos
      : turnosDelPeriodo;
  const turnosFiltrados = base
    .filter((t) => {
      const coincideTexto =
        texto === "" ||
        t.cliente_nombre.toLowerCase().includes(texto) ||
        t.servicio.toLowerCase().includes(texto);
      if (!coincideTexto) return false;
      if (filtro === "confirmado") return t.estado === "confirmado";
      if (filtro === "atendido") return t.estado === "completado";
      if (filtro === "cobrado") return cobradoPorTurno.has(t.id);
      if (filtro === "por_cobrar") {
        return t.estado === "completado" && !cobradoPorTurno.has(t.id);
      }
      if (filtro === "sin_cerrar") {
        return sinCerrar(t, hoy, ahora);
      }
      return true;
    })
    .sort((a, b) => {
      const ascendente =
        filtro !== "por_cobrar" && (periodo === "hoy" || periodo === "semana");
      if (a.fecha !== b.fecha) {
        return ascendente
          ? a.fecha.localeCompare(b.fecha)
          : b.fecha.localeCompare(a.fecha);
      }
      return ascendente
        ? a.hora.localeCompare(b.hora)
        : b.hora.localeCompare(a.hora);
    });

  const contadores: Array<{
    valor: Filtro;
    etiqueta: string;
    n: number;
    detalle?: string;
  }> = [
    { valor: "confirmado", etiqueta: "Confirmados", n: confirmados },
    { valor: "atendido", etiqueta: "Atendidos", n: atendidos },
    { valor: "cobrado", etiqueta: "Cobrados", n: cobrados },
    {
      valor: "por_cobrar",
      etiqueta: "Por cobrar",
      n: turnosPorCobrar.length,
      detalle: formatARS(montoPorCobrar),
    },
  ];

  return (
    <div className="mx-auto max-w-[960px] px-4 py-6">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="m-0 font-serif text-[1.6rem]">✂️ Turnos y cobros</h1>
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
            mostrarPuesto
          />
        </div>
      )}

      <Card className="mb-4 p-4">
        <div className="mb-1 flex items-center justify-between gap-2">
          <h2 className="m-0 font-serif text-[1.15rem]">
            🔔 Recordatorios de mañana
          </h2>
          {recordatoriosManana.some((t) => waRecordatorio(t) !== null) && (
            <button
              type="button"
              onClick={recordarATodos}
              className="shrink-0 cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
            >
              Recordar a todos
            </button>
          )}
        </div>
        <p className="m-0 mb-3 text-xs text-muted-foreground">
          {formatFecha(manana)}
        </p>
        {recordatoriosManana.length === 0 ? (
          <p className="m-0 text-sm text-muted-foreground">
            No hay turnos confirmados para mañana.
          </p>
        ) : (
          <div className="space-y-2">
            {recordatoriosManana.map((t) => {
              const tel = telefonoDe(t);
              const url = waRecordatorio(t);
              return (
                <div
                  key={t.id}
                  className="flex flex-wrap items-center justify-between gap-2 border-b border-border/60 pb-2 text-sm last:border-0 last:pb-0"
                >
                  <div className="min-w-0">
                    <span className="mr-2 font-bold text-accent-ink">
                      {formatHora(t.hora)}
                    </span>
                    <span className="font-medium">
                      {t.cliente_nombre || "Cliente"}
                    </span>
                    <span className="text-muted-foreground">
                      {" "}
                      · {t.servicio}
                    </span>
                  </div>
                  {!tel ? (
                    <span className="text-xs text-muted-foreground">
                      Sin teléfono
                    </span>
                  ) : telefonoIncompleto(tel) ? (
                    <span className="text-xs text-amber-700 dark:text-amber-400">
                      Revisá el teléfono: parece incompleto
                    </span>
                  ) : (
                    <button
                      type="button"
                      onClick={() => url && window.open(url, "_blank")}
                      className="shrink-0 cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                    >
                      📲 Recordar
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        )}
        {configPublica?.direccion && (
          <p className="m-0 mt-2 text-[0.7rem] text-muted-foreground">
            📍 El recordatorio incluye la dirección: {configPublica.direccion}
          </p>
        )}
      </Card>

      <div className="mb-3 flex flex-wrap gap-1 rounded-xl border border-border p-1">
        {(
          [
            ["hoy", "Hoy"],
            ["semana", "Semana"],
            ["mes", "Mes"],
            ["todos", "Todos"],
          ] as const
        ).map(([valor, etiqueta]) => (
          <button
            key={valor}
            type="button"
            aria-pressed={periodo === valor}
            onClick={() => setPeriodo(valor)}
            className={cn(
              "flex-1 cursor-pointer rounded-lg px-3 py-1.5 text-xs font-medium transition-colors",
              periodo === valor
                ? "bg-accent/15 text-accent-ink"
                : "text-muted-foreground",
            )}
          >
            {etiqueta}
          </button>
        ))}
      </div>

      {turnosSinCerrar.length > 0 && (
        <button
          type="button"
          onClick={() =>
            setFiltro((actual) =>
              actual === "sin_cerrar" ? "todos" : "sin_cerrar",
            )
          }
          aria-pressed={filtro === "sin_cerrar"}
          className={cn(
            "mb-4 w-full cursor-pointer rounded-xl border-2 px-4 py-3 text-left text-sm font-medium transition",
            filtro === "sin_cerrar"
              ? "border-amber-500 bg-amber-400/20 text-amber-800 dark:text-amber-300"
              : "border-amber-400/30 bg-amber-400/10 text-amber-700 dark:text-amber-400",
          )}
        >
          ⚠️ {turnosSinCerrar.length}{" "}
          {turnosSinCerrar.length === 1 ? "turno" : "turnos"} sin cerrar ·
          marcalos Atendido o No vino
        </button>
      )}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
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
              {c.detalle && (
                <div className="mt-0.5 text-[0.7rem] font-medium text-orange-700 dark:text-orange-400">
                  {c.detalle}
                </div>
              )}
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
            const cobro = cobroPorTurno.get(turno.id);
            const cobrado = Boolean(cobro);
            const resuelto =
              turno.estado === "cancelado" || turno.estado === "no_asistio";
            const precio = cobrado
              ? Number(cobro?.monto ?? 0)
              : precioDe(turno);
            const etiqueta = cobrado
              ? "Cobrado"
              : etiquetaEstadoTurno(turno.estado);
            const telCliente = telefonoDe(turno);
            return (
              <Card
                key={turno.id}
                className={cn("p-4", resuelto && "opacity-60")}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "font-bold text-accent-ink",
                          resuelto && "line-through",
                        )}
                      >
                        {formatHora(turno.hora)}
                      </span>
                      <span
                        className={cn(
                          "truncate font-medium",
                          resuelto && "line-through",
                        )}
                      >
                        {turno.cliente_nombre}
                      </span>
                      <Badge
                        variant={
                          cobrado
                            ? "default"
                            : turno.estado === "completado"
                              ? "secondary"
                              : "outline"
                        }
                      >
                        {etiqueta}
                      </Badge>
                    </div>
                    <p
                      className={cn(
                        "m-0 mt-1 text-sm text-muted-foreground",
                        resuelto && "line-through",
                      )}
                    >
                      {formatFecha(turno.fecha)} · {turno.servicio}
                      {turno.duracion ? ` (${turno.duracion} min)` : ""}
                    </p>
                    <p
                      className={cn(
                        "m-0 text-sm",
                        resuelto
                          ? "text-muted-foreground line-through"
                          : "font-medium",
                      )}
                    >
                      {formatARS(precio)}
                      {cobrado && cobro
                        ? ` · ${etiquetaMedioPago(cobro.medio_pago)}`
                        : ""}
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
                    ) : resuelto ? null : (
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
                          <>
                            <AtenderTurnoBoton
                              slug={slug}
                              turnoId={turno.id}
                              onToast={showToast}
                            />
                            <NoVinoBoton
                              slug={slug}
                              turnoId={turno.id}
                              onToast={showToast}
                            />
                          </>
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
                    {/* Agradecimiento post-atención: en todo turno atendido,
                        aunque ya esté cobrado. */}
                    {turno.estado === "completado" &&
                      telCliente &&
                      !telefonoIncompleto(telCliente) && (
                        <button
                          type="button"
                          onClick={() => agradecer(turno)}
                          className="cursor-pointer rounded-lg border border-border bg-muted/40 px-2.5 py-1 text-xs"
                        >
                          💌 Agradecer
                        </button>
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
          profesionales={profesionales}
          puestos={puestos}
          horarios={horarios}
          esOwner={esOwner}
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
          profesionales={profesionales}
          puestos={puestos}
          horarios={horarios}
          esOwner={esOwner}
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
