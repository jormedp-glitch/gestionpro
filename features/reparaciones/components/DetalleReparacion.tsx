// features/reparaciones/components/DetalleReparacion.tsx
//
// Detalle de una reparación (client component). Recibe el equipo, historial
// y repuestos ya leídos en el Server Component (R8). Las mutaciones
// (presupuesto, repuestos, entrega, cambio de estado) son Server Actions
// validadas con zod (R9); el estado/select de transiciones sale del mapa del
// dominio (R2) y el WhatsApp de los links wa.me se arma con
// lib/domain/mensajes + wa.ts (R3/R4).
// Migrado a tokens/primitivas (fase5-ui P7): cero clases de paleta cruda
// (neutros → tokens), inputs nativos → primitiva Input, estado
// → primitiva Badge. Colores semánticos (verde/amarillo/rojo de estado,
// WhatsApp) se conservan como clases de paleta (sin token en la paleta).

"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  agregarRepuesto,
  asignarTecnico,
  eliminarRepuesto,
  entregarEquipo,
  guardarPresupuesto,
} from "@/features/reparaciones/actions/reparaciones";
import type {
  ActionResult,
  CambiarEstadoResult,
} from "@/features/reparaciones/actions/reparaciones";
import { NuevoTurnoModal } from "@/features/turnos/components/NuevoTurnoModal";
import { ESTADOS, puedeTransicionar } from "@/lib/domain/estados-reparacion";
import {
  formatARS,
  formatFecha,
  formatFechaHora,
  hoyArgentina,
} from "@/lib/domain/formato";
import { etiquetaMedioPago } from "@/lib/domain/medios-pago";
import {
  calcularSaldoReparacion,
  estadoCobroReparacion,
  puedeCobrarRevision,
} from "@/lib/domain/reparaciones-cobro";
import { mensajeSeguimiento } from "@/lib/domain/mensajes";
import { linkDeApp } from "@/lib/domain/origen";
import { valoresTurnoDesdeEquipo } from "@/lib/domain/turnos";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Badge } from "@/lib/ui/badge";
import { Button } from "@/lib/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";
import { toast, Toaster } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";
import { CambiarEstadoForm } from "./CambiarEstadoForm";
import { CobrarReparacionModal } from "./CobrarReparacionModal";
import { FotosEquipo } from "./FotosEquipo";
import type {
  EquipoConCliente,
  HistorialReparacion,
  RepuestoReparacion,
} from "@/features/reparaciones/data/reparaciones";
import type { EquipoFoto } from "@/features/reparaciones/data/fotos";
import type { Cobro } from "@/features/cobros/data/cobros";
import type { Servicio } from "@/features/servicios/data/servicios";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import type { Horarios } from "@/lib/domain/horarios";

export function DetalleReparacion({
  slug,
  rubro,
  equipo,
  historial,
  repuestos,
  cobros,
  servicios,
  profesionales,
  fotos,
  horarios,
  esOwner = false,
}: {
  slug: string;
  rubro: string;
  equipo: EquipoConCliente;
  historial: HistorialReparacion[];
  repuestos: RepuestoReparacion[];
  /** Cobros imputados al equipo (equipo_id), más reciente primero. */
  cobros: Cobro[];
  /** Catálogo del taller (prefill del precio y nombre del servicio). */
  servicios: Servicio[];
  /** Equipo del negocio (Ronda 5): mostrar/asignar técnico. */
  profesionales: Profesional[];
  /** Fotos de ingreso/reparado (Fase 2, tabla equipo_fotos). */
  fotos: EquipoFoto[];
  /** Horarios de atención del negocio (Ronda 9) para el alta de turno. */
  horarios?: Horarios | null;
  /** Solo el dueño puede forzar turnos fuera del horario. */
  esOwner?: boolean;
}) {
  const router = useRouter();
  const servicio = equipo.servicio_id
    ? servicios.find((s) => s.id === equipo.servicio_id)
    : undefined;
  const tecnicosActivos = profesionales.filter((p) => p.activo);
  const tecnicoNombre = equipo.tecnico_id
    ? (profesionales.find((p) => p.id === equipo.tecnico_id)?.nombre ??
      equipo.tecnico_asignado)
    : equipo.tecnico_asignado;

  // Toast del aviso "Turno creado" al agendar desde la reparación (#180).
  const showToast = useCallback(
    (msg: string) => toast(msg, { duration: 3000 }),
    [],
  );

  const [mostrarPresupuesto, setMostrarPresupuesto] = useState(false);
  const [presupuestoState, presupuestoAction, presupuestoPending] =
    useActionState(guardarPresupuesto, { ok: false } as CambiarEstadoResult);
  const presupuestoManejado = useRef(false);

  const [mostrarRepuesto, setMostrarRepuesto] = useState(false);
  const [repuestoState, repuestoAction, repuestoPending] = useActionState(
    agregarRepuesto,
    { ok: false } as ActionResult,
  );
  // Asignación de técnico (Ronda 5): form chico dentro de la tarjeta Equipo.
  const [asignarState, asignarAction, asignarPending] = useActionState(
    asignarTecnico,
    { ok: false } as ActionResult,
  );
  const asignarManejado = useRef(false);

  const [cobroModo, setCobroModo] = useState<
    "cobro" | "entregar" | "revision" | null
  >(null);
  const [mostrarEntrega, setMostrarEntrega] = useState(false);
  const [confirmarDeuda, setConfirmarDeuda] = useState(false);
  const [comentarioEntrega, setComentarioEntrega] = useState("");
  // Form de entrega directa (saldo 0) para poder dispararlo desde el
  // desplegable "Cambiar estado" sin duplicar la lógica.
  const formEntregaRef = useRef<HTMLFormElement>(null);
  const entregaManejada = useRef(false);
  const [entregadoState, entregadoAction, entregadoPending] = useActionState(
    entregarEquipo,
    { ok: false } as ActionResult,
  );

  // Alta de turno desde la reparación (#180): el modal se monta recién al
  // abrir, así el prefill del equipo se calcula fresco en cada apertura.
  const [mostrarAgendar, setMostrarAgendar] = useState(false);

  // Presupuesto: si se envió, abre el WhatsApp; si solo se guardó (o no se
  // pudo transicionar), avisa sin bloquear y cierra el formulario.
  useEffect(() => {
    if (!presupuestoState.ok) {
      presupuestoManejado.current = false;
      return;
    }
    if (presupuestoManejado.current) return;
    presupuestoManejado.current = true;
    if (presupuestoState.waUrl) window.open(presupuestoState.waUrl, "_blank");
    showToast(
      presupuestoState.aviso ??
        (presupuestoState.waUrl
          ? "Presupuesto enviado ✓"
          : "Presupuesto guardado ✓"),
    );
    setMostrarPresupuesto(false);
  }, [presupuestoState, showToast]);

  // Entrega: al confirmarse, avisa (el diálogo se oculta por `entregadoState`).
  useEffect(() => {
    if (!entregadoState.ok) {
      entregaManejada.current = false;
      return;
    }
    if (entregaManejada.current) return;
    entregaManejada.current = true;
    showToast("Equipo entregado ✓");
  }, [entregadoState, showToast]);

  useEffect(() => {
    if (!asignarState.ok) {
      asignarManejado.current = false;
      return;
    }
    if (asignarManejado.current) return;
    asignarManejado.current = true;
    showToast("Técnico actualizado ✓");
  }, [asignarState, showToast]);

  const { pagado, saldo } = calcularSaldoReparacion({
    presupuesto: equipo.presupuesto,
    cobros,
  });
  const estadoCobro = estadoCobroReparacion({
    presupuesto: Number(equipo.presupuesto ?? 0),
    pagado,
    saldo,
  });
  // Equipo sin presupuesto en estado inicial: se puede cobrar la revisión.
  const puedeRevision = puedeCobrarRevision(equipo.presupuesto, equipo.estado);
  // `cobros` llega ordenado por fecha/created_at desc: el primero es el último.
  const ultimoCobro = cobros[0];
  const totalRepuestos = repuestos.reduce(
    (acc, r) => acc + r.precio_cobrado * r.cantidad,
    0,
  );
  const estadoInfo = ESTADOS.find((e) => e.valor === equipo.estado);

  /**
   * Punto de entrada único de la entrega (botón Entregar y desplegable
   * Cambiar estado). Con saldo 0 dispara el form directo; con saldo abre el
   * cartel de tres opciones. El servidor vuelve a validar la regla.
   */
  function solicitarEntrega(comentario = "") {
    setComentarioEntrega(comentario);
    if (saldo <= 0) {
      formEntregaRef.current?.requestSubmit();
      return;
    }
    setConfirmarDeuda(false);
    setMostrarEntrega(true);
  }

  // Link público de seguimiento (#185): se arma dentro del handler (y no en
  // el render) porque `window` no existe en el servidor (SSR).
  function armarLinkSeguimiento(): string {
    return `${linkDeApp(`/${slug}/seguimiento/${equipo.numero_orden}`)}?token=${equipo.acceso_token}`;
  }

  // Reenvío del WhatsApp de ingreso (#185): el envío original al crear la
  // reparación puede quedar bloqueado por el popup del navegador.
  function enviarSeguimiento() {
    const telefono = equipo.clientes?.telefono;
    if (!telefono) return;
    const equipoNombre = `${equipo.categoria}${equipo.marca ? " " + equipo.marca : ""}${equipo.modelo ? " " + equipo.modelo : ""}`;
    const mensaje = mensajeSeguimiento(
      equipo.clientes?.nombre || "cliente",
      equipoNombre,
      equipo.numero_orden,
      armarLinkSeguimiento(),
    );
    window.open(buildWhatsAppLink(telefono, mensaje), "_blank");
  }

  // Copia manual del link (#185): alternativa cuando no hay teléfono/WhatsApp.
  async function copiarLinkSeguimiento() {
    try {
      await navigator.clipboard.writeText(armarLinkSeguimiento());
      showToast("Link copiado ✓");
    } catch {
      showToast("No se pudo copiar el link");
    }
  }

  return (
    <div className="mx-auto max-w-2xl p-4 pb-16">
      {/* ENCABEZADO */}
      <div className="mb-4 flex items-center gap-3">
        <button
          type="button"
          onClick={() => router.back()}
          aria-label="Volver"
          className="text-xl text-muted-foreground hover:text-foreground"
        >
          ←
        </button>
        <div className="flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono font-bold text-accent-ink">
              {equipo.numero_orden}
            </span>
            <Badge className={cn("border-transparent", estadoInfo?.color)}>
              {estadoInfo?.etiqueta}
            </Badge>
          </div>
          <p className="mt-0.5 text-sm text-muted-foreground">
            {equipo.categoria}
            {equipo.marca ? " · " + equipo.marca : ""}
            {equipo.modelo ? " " + equipo.modelo : ""}
          </p>
        </div>
      </div>

      {/* CLIENTE */}
      <div className="mb-3 rounded-xl border border-border bg-card p-4">
        <h2 className="mb-2 font-semibold">👤 Cliente</h2>
        <p className="font-medium">
          {equipo.clientes?.nombre || "Sin cliente"}
        </p>
        {equipo.clientes?.telefono && (
          <a
            href={buildWhatsAppLink(equipo.clientes.telefono, "")}
            target="_blank"
            rel="noopener noreferrer"
            className="text-sm text-green-600 hover:underline dark:text-green-400"
          >
            📱 {equipo.clientes.telefono}
          </a>
        )}
        {/* Reenvío/copia del link de seguimiento (#185). */}
        <div className="mt-2 flex flex-wrap gap-2">
          {equipo.clientes?.telefono && (
            <button
              type="button"
              onClick={enviarSeguimiento}
              className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              📲 Enviar seguimiento
            </button>
          )}
          <button
            type="button"
            onClick={copiarLinkSeguimiento}
            className="rounded-lg border border-border px-2.5 py-1 text-xs text-muted-foreground transition-colors hover:bg-accent/10 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            🔗 Copiar link
          </button>
        </div>
      </div>

      {/* EQUIPO */}
      <div className="mb-3 rounded-xl border border-border bg-card p-4">
        <h2 className="mb-2 font-semibold">💻 Equipo</h2>
        <div className="grid grid-cols-2 gap-1 text-sm">
          <span className="text-muted-foreground">Categoría</span>
          <span>{equipo.categoria}</span>
          {servicio && (
            <>
              <span className="text-muted-foreground">Servicio</span>
              <span>{servicio.nombre}</span>
            </>
          )}
          {equipo.marca && (
            <>
              <span className="text-muted-foreground">Marca</span>
              <span>{equipo.marca}</span>
            </>
          )}
          {equipo.modelo && (
            <>
              <span className="text-muted-foreground">Modelo</span>
              <span>{equipo.modelo}</span>
            </>
          )}
          {equipo.numero_serie && (
            <>
              <span className="text-muted-foreground">N° Serie</span>
              <span>{equipo.numero_serie}</span>
            </>
          )}
          {equipo.accesorios && (
            <>
              <span className="text-muted-foreground">Accesorios</span>
              <span>{equipo.accesorios}</span>
            </>
          )}
          {tecnicoNombre && (
            <>
              <span className="text-muted-foreground">Técnico</span>
              <span>{tecnicoNombre}</span>
            </>
          )}
          <span className="text-muted-foreground">Ingreso</span>
          <span>{formatFechaHora(equipo.fecha_ingreso)}</span>
          {equipo.fecha_estimada_entrega && (
            <>
              <span className="text-muted-foreground">Entrega est.</span>
              <span>{formatFecha(equipo.fecha_estimada_entrega)}</span>
            </>
          )}
        </div>
        {tecnicosActivos.length > 0 && (
          <form
            action={asignarAction}
            className="mt-3 flex flex-wrap items-end gap-2 border-t border-border/60 pt-3"
          >
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="equipo_id" value={equipo.id} />
            <div className="flex flex-col gap-1">
              <label
                htmlFor="detalle-tecnico"
                className="text-xs text-muted-foreground"
              >
                Asignar técnico
              </label>
              <select
                id="detalle-tecnico"
                name="tecnico_id"
                key={equipo.tecnico_id ?? "sin-tecnico"}
                defaultValue={equipo.tecnico_id ?? ""}
                aria-label="Asignar técnico"
                className="rounded-md border border-input bg-background px-3 py-1.5 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="">Sin asignar</option>
                {tecnicosActivos.map((profesional) => (
                  <option key={profesional.id} value={profesional.id}>
                    {profesional.nombre}
                  </option>
                ))}
              </select>
            </div>
            <button
              type="submit"
              disabled={asignarPending}
              className="rounded-lg border border-border px-3 py-1.5 text-xs text-muted-foreground transition-colors hover:bg-accent/10 hover:text-foreground disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {asignarPending ? "Guardando..." : "Asignar"}
            </button>
            {!asignarState.ok && asignarState.error && (
              <p className="m-0 text-xs text-red-600 dark:text-red-400">
                {asignarState.error}
              </p>
            )}
          </form>
        )}
        <div className="mt-3 border-t border-border/60 pt-3">
          <p className="mb-1 text-xs text-muted-foreground">
            Problema reportado
          </p>
          <p className="text-sm">{equipo.problema_reportado}</p>
        </div>
        {equipo.observaciones_internas && (
          <div className="mt-2 border-t border-border/60 pt-2">
            <p className="mb-1 text-xs text-muted-foreground">Notas internas</p>
            <p className="text-sm italic text-muted-foreground">
              {equipo.observaciones_internas}
            </p>
          </div>
        )}
      </div>

      {/* FOTOS (Fase 2) */}
      <FotosEquipo slug={slug} equipoId={equipo.id} fotos={fotos} />

      {/* PRESUPUESTO Y PRECIO */}
      <div className="mb-3 rounded-xl border border-border bg-card p-4">
        <h2 className="mb-3 font-semibold">💰 Presupuesto y cobro</h2>
        <div className="flex flex-wrap gap-3">
          {equipo.presupuesto != null && (
            <div className="rounded-lg bg-yellow-50 px-3 py-2 text-center dark:bg-yellow-400/10">
              <p className="text-xs text-muted-foreground">Presupuesto</p>
              <p className="font-bold text-yellow-700 dark:text-yellow-300">
                {formatARS(equipo.presupuesto)}
              </p>
            </div>
          )}
          {totalRepuestos > 0 && (
            <div className="rounded-lg bg-accent/10 px-3 py-2 text-center">
              <p className="text-xs text-muted-foreground">Repuestos</p>
              <p className="font-bold text-accent-ink">
                {formatARS(totalRepuestos)}
              </p>
            </div>
          )}
        </div>

        {/* Indicador de estado de cobro (saldo = presupuesto − cobros). */}
        <div
          className={cn(
            "mt-3 rounded-lg border px-3 py-2",
            estadoCobro === "pendiente" &&
              "border-orange-400/40 bg-orange-50 text-orange-800 dark:bg-orange-400/10 dark:text-orange-200",
            estadoCobro === "sena" &&
              "border-yellow-400/40 bg-yellow-50 text-yellow-800 dark:bg-yellow-400/10 dark:text-yellow-200",
            estadoCobro === "cobrado" &&
              "border-green-500/30 bg-green-50 text-green-800 dark:bg-green-400/10 dark:text-green-200",
            estadoCobro === "sin_presupuesto" &&
              "border-border bg-muted/40 text-muted-foreground",
          )}
        >
          {estadoCobro === "pendiente" && (
            <p className="text-sm font-medium">Pendiente {formatARS(saldo)}</p>
          )}
          {estadoCobro === "sena" && (
            <p className="text-sm font-medium">
              Seña {formatARS(pagado)} · saldo {formatARS(saldo)}
            </p>
          )}
          {estadoCobro === "cobrado" && (
            <>
              <p className="text-sm font-semibold">Cobrado</p>
              {ultimoCobro && (
                <p className="text-xs opacity-80">
                  {etiquetaMedioPago(ultimoCobro.medio_pago)} ·{" "}
                  {formatFecha(ultimoCobro.fecha)}
                </p>
              )}
            </>
          )}
          {estadoCobro === "sin_presupuesto" && (
            <p className="text-sm font-medium">Sin presupuesto cargado</p>
          )}
        </div>

        <div className="mt-3 flex flex-wrap gap-2">
          {saldo > 0 && (
            <button
              type="button"
              onClick={() => setCobroModo("cobro")}
              className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {equipo.estado === "entregado" ? "💵 Cobrar saldo" : "💵 Cobrar"}
            </button>
          )}
          {/* Sin presupuesto, en estado inicial: se cobra la revisión (monto
              libre). Cuenta como seña si después se carga un presupuesto. */}
          {puedeRevision && (
            <button
              type="button"
              onClick={() => setCobroModo("revision")}
              className="rounded-lg bg-accent px-3 py-1.5 text-sm font-semibold text-accent-foreground transition-colors hover:bg-accent/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              💵 Cobrar revisión
            </button>
          )}
          {/* El presupuesto se puede cargar/enviar mientras la transición a
              presupuesto_enviado esté permitida. Si ya vino prefillado desde
              el servicio, se muestra igual para poder enviarlo. */}
          {(equipo.estado === "recibido" ||
            puedeTransicionar(equipo.estado, "presupuesto_enviado")) && (
            <button
              type="button"
              onClick={() => setMostrarPresupuesto(!mostrarPresupuesto)}
              className="rounded-lg bg-yellow-100 px-3 py-1.5 text-sm text-yellow-700 transition-colors hover:bg-yellow-200 dark:bg-yellow-400/15 dark:text-yellow-300 dark:hover:bg-yellow-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {equipo.presupuesto == null
                ? "+ Cargar presupuesto"
                : "✏️ Editar presupuesto"}
            </button>
          )}
          {puedeTransicionar(equipo.estado, "entregado") &&
            (saldo <= 0 ? (
              <form ref={formEntregaRef} action={entregadoAction}>
                <input type="hidden" name="slug" value={slug} />
                <input type="hidden" name="equipo_id" value={equipo.id} />
                <input
                  type="hidden"
                  name="comentario"
                  value={comentarioEntrega}
                />
                <button
                  type="submit"
                  disabled={entregadoPending}
                  className="rounded-lg bg-green-100 px-3 py-1.5 text-sm text-green-700 transition-colors hover:bg-green-200 disabled:opacity-50 dark:bg-green-400/15 dark:text-green-300 dark:hover:bg-green-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                >
                  {entregadoPending ? "..." : "📦 Entregar"}
                </button>
              </form>
            ) : (
              <button
                type="button"
                onClick={() => solicitarEntrega()}
                className="rounded-lg bg-green-100 px-3 py-1.5 text-sm text-green-700 transition-colors hover:bg-green-200 dark:bg-green-400/15 dark:text-green-300 dark:hover:bg-green-400/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                📦 Entregar
              </button>
            ))}
          {/* Agendar desde la reparación (#180): el turno del taller es el
              retiro/entrega, con cliente y equipo ya cargados. */}
          <button
            type="button"
            onClick={() => setMostrarAgendar(true)}
            className="rounded-lg bg-accent/15 px-3 py-1.5 text-sm text-accent-ink transition-colors hover:bg-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            📅 Agendar retiro/entrega
          </button>
        </div>

        {/* Form presupuesto */}
        {mostrarPresupuesto && (
          <form
            action={presupuestoAction}
            className="mt-3 flex flex-wrap gap-2 border-t border-border/60 pt-3"
          >
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="equipo_id" value={equipo.id} />
            <select
              name="servicio_id"
              defaultValue={equipo.servicio_id ?? ""}
              aria-label="Servicio de la reparación"
              className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              <option value="">Sin servicio</option>
              {servicios.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre} - ${s.precio} · {s.duracion_min} min
                </option>
              ))}
            </select>
            <Input
              type="number"
              name="monto"
              placeholder="Monto $"
              aria-label="Monto del presupuesto"
              defaultValue={equipo.presupuesto ?? servicio?.precio ?? ""}
              className="flex-1"
            />
            <button
              type="submit"
              name="modo"
              value="guardar"
              disabled={presupuestoPending}
              className="rounded-lg border border-border px-4 py-2 text-sm text-foreground transition-colors hover:bg-muted/60 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {presupuestoPending ? "..." : "Guardar presupuesto"}
            </button>
            <button
              type="submit"
              name="modo"
              value="enviar"
              disabled={presupuestoPending}
              className="rounded-lg bg-yellow-500 px-4 py-2 text-sm text-white transition-colors hover:bg-yellow-600 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              {presupuestoPending ? "..." : "Guardar y enviar por WA"}
            </button>
            <button
              type="button"
              onClick={() => setMostrarPresupuesto(false)}
              aria-label="Cancelar"
              className="px-2 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            >
              ✕
            </button>
          </form>
        )}
        {!presupuestoState.ok && presupuestoState.error && (
          <p className="mt-2 text-sm text-red-600 dark:text-red-400">
            {presupuestoState.error}
          </p>
        )}

        {/* Entrega con saldo pendiente: el dueño elige cobrar y entregar,
            entregar con deuda (confirmación explícita) o cancelar. La acción
            del servidor vuelve a validar la regla con el saldo real. */}
        {mostrarEntrega && saldo > 0 && !entregadoState.ok && (
          <Dialog
            open
            onOpenChange={(open) => {
              if (!open) {
                setMostrarEntrega(false);
                setConfirmarDeuda(false);
              }
            }}
          >
            <DialogContent className="max-h-[85vh] max-w-[440px] overflow-y-auto p-6">
              <DialogTitle className="font-serif text-[1.2rem]">
                📦 Entregar equipo
              </DialogTitle>
              {!confirmarDeuda ? (
                <>
                  <p className="text-sm text-muted-foreground">
                    Hay un saldo pendiente de{" "}
                    <span className="font-semibold text-foreground">
                      {formatARS(saldo)}
                    </span>
                    . ¿Cómo querés continuar?
                  </p>
                  <div className="flex flex-col gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setMostrarEntrega(false);
                        setCobroModo("entregar");
                      }}
                      className="rounded-lg bg-green-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-green-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      💵 Cobrar y entregar
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmarDeuda(true)}
                      className="rounded-lg bg-orange-500 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      🤝 Entregar con deuda
                    </button>
                    <button
                      type="button"
                      onClick={() => setMostrarEntrega(false)}
                      className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
                    >
                      Cancelar
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <p className="text-sm text-orange-800 dark:text-orange-200">
                    ¿Confirmás entregar el equipo dejando una deuda de{" "}
                    <span className="font-semibold">{formatARS(saldo)}</span>?
                  </p>
                  <form
                    action={entregadoAction}
                    className="flex flex-col gap-2"
                  >
                    <input type="hidden" name="slug" value={slug} />
                    <input type="hidden" name="equipo_id" value={equipo.id} />
                    <input type="hidden" name="con_deuda" value="1" />
                    <input
                      type="hidden"
                      name="comentario"
                      value={comentarioEntrega}
                    />
                    {!entregadoState.ok && entregadoState.error && (
                      <p className="m-0 text-sm text-red-600 dark:text-red-400">
                        {entregadoState.error}
                      </p>
                    )}
                    <button
                      type="submit"
                      disabled={entregadoPending}
                      className="rounded-lg bg-orange-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-orange-700 disabled:opacity-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                    >
                      {entregadoPending
                        ? "Guardando..."
                        : "Sí, entregar con deuda"}
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmarDeuda(false)}
                      className="rounded-lg border border-border px-3 py-2 text-sm text-muted-foreground"
                    >
                      Volver
                    </button>
                  </form>
                </>
              )}
            </DialogContent>
          </Dialog>
        )}
        {!entregadoState.ok && entregadoState.error && (
          <p className="mt-2 text-sm text-red-600 dark:text-red-400">
            {entregadoState.error}
          </p>
        )}
      </div>

      {/* REPUESTOS */}
      <div className="mb-3 rounded-xl border border-border bg-card p-4">
        <div className="mb-3 flex items-center justify-between">
          <h2 className="font-semibold">🔩 Repuestos utilizados</h2>
          <button
            type="button"
            onClick={() => setMostrarRepuesto(!mostrarRepuesto)}
            className="rounded-lg bg-accent/15 px-3 py-1 text-sm text-accent-ink transition-colors hover:bg-accent/25 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
          >
            + Agregar
          </button>
        </div>

        {mostrarRepuesto && (
          <form
            action={repuestoAction}
            className="mb-3 space-y-2 rounded-lg bg-muted/40 p-3"
          >
            <input type="hidden" name="slug" value={slug} />
            <input type="hidden" name="equipo_id" value={equipo.id} />
            <Input
              type="text"
              name="descripcion"
              required
              placeholder="Descripción del repuesto *"
              aria-label="Descripción del repuesto"
            />
            <div className="grid grid-cols-3 gap-2">
              <Input
                type="number"
                name="costo"
                placeholder="Costo $"
                aria-label="Costo"
              />
              <Input
                type="number"
                name="precio_cobrado"
                placeholder="Precio cobrado $"
                aria-label="Precio cobrado"
              />
              <Input
                type="number"
                name="cantidad"
                placeholder="Cant."
                aria-label="Cantidad"
                defaultValue="1"
              />
            </div>
            {!repuestoState.ok && repuestoState.error && (
              <p className="text-sm text-red-600 dark:text-red-400">
                {repuestoState.error}
              </p>
            )}
            <Button
              type="submit"
              disabled={repuestoPending}
              variant="accent"
              className="h-auto w-full rounded-lg py-2 text-sm"
            >
              {repuestoPending ? "Guardando..." : "Guardar repuesto"}
            </Button>
          </form>
        )}

        {repuestos.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            Sin repuestos cargados.
          </p>
        ) : (
          <div className="space-y-2">
            {repuestos.map((r) => (
              <div
                key={r.id}
                className="flex items-center justify-between border-b border-border/60 pb-2 text-sm last:border-0"
              >
                <div>
                  <span className="font-medium">{r.descripcion}</span>
                  {r.cantidad > 1 && (
                    <span className="ml-1 text-muted-foreground">
                      x{r.cantidad}
                    </span>
                  )}
                  <div className="text-xs text-muted-foreground">
                    Costo: {formatARS(r.costo)} · Cobrado:{" "}
                    {formatARS(r.precio_cobrado)}
                  </div>
                </div>
                <form
                  action={eliminarRepuesto}
                  onSubmit={(e) => {
                    if (!confirm("¿Eliminár este repuesto?"))
                      e.preventDefault();
                  }}
                >
                  <input type="hidden" name="slug" value={slug} />
                  <input type="hidden" name="repuesto_id" value={r.id} />
                  <button
                    type="submit"
                    aria-label={"Eliminar repuesto " + r.descripcion}
                    className="ml-2 text-red-600 dark:text-red-400 hover:text-red-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
                  >
                    ✕
                  </button>
                </form>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* CAMBIAR ESTADO */}
      <CambiarEstadoForm
        slug={slug}
        equipoId={equipo.id}
        estado={equipo.estado}
        onEntregar={solicitarEntrega}
      />

      {/* HISTORIAL */}
      <div className="rounded-xl border border-border bg-card p-4">
        <h2 className="mb-3 font-semibold">📋 Historial</h2>
        {historial.length === 0 ? (
          <p className="text-sm text-muted-foreground">Sin historial.</p>
        ) : (
          <div className="space-y-3">
            {historial.map((h) => {
              const est = ESTADOS.find((e) => e.valor === h.estado_nuevo);
              return (
                <div key={h.id} className="flex gap-3">
                  <div className="flex flex-col items-center">
                    <div className="mt-1.5 size-2 shrink-0 rounded-full bg-accent"></div>
                    <div className="mt-1 w-0.5 flex-1 bg-border/60"></div>
                  </div>
                  <div className="flex-1 pb-3">
                    <div className="flex flex-wrap items-center gap-2">
                      <Badge className={cn("border-transparent", est?.color)}>
                        {est?.etiqueta}
                      </Badge>
                      <span className="text-xs text-muted-foreground">
                        {formatFechaHora(h.fecha)}
                      </span>
                    </div>

                    {h.comentario && (
                      <p className="mt-1 text-sm text-muted-foreground">
                        {h.comentario}
                      </p>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Alta de turno prellenada desde el equipo (#180). */}
      {mostrarAgendar && (
        <NuevoTurnoModal
          slug={slug}
          rubro={rubro}
          fechaInicial={hoyArgentina()}
          valoresIniciales={{
            ...valoresTurnoDesdeEquipo(equipo),
            clienteId: equipo.cliente_id ?? "",
          }}
          horarios={horarios}
          esOwner={esOwner}
          onClose={() => setMostrarAgendar(false)}
          onToast={showToast}
        />
      )}

      {/* Cobro de una seña/saldo o cobro + entrega en un solo paso. */}
      {cobroModo && (
        <CobrarReparacionModal
          slug={slug}
          equipoId={equipo.id}
          saldo={saldo}
          numeroOrden={equipo.numero_orden}
          modo={cobroModo}
          onClose={() => setCobroModo(null)}
          onToast={showToast}
        />
      )}

      <Toaster />
    </div>
  );
}
