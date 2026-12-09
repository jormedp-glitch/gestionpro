// features/seguimiento/components/SeguimientoContenido.tsx
//
// Seguimiento PÚBLICO de una reparación (client presentacional, R11). Recibe
// los datos ya validados por el page server:
//   - `equipo`: allowlist de `obtener_seguimiento_publico` (token = capacidad);
//   - `extra`: cobros + config pública, validados por el mismo token en el
//     servidor (service-role, sin SQL nuevo).
// No lee Supabase desde el navegador. La aprobación del presupuesto es una
// Server Action que revalida todo en el servidor y es idempotente.

"use client";

import { useActionState, useState } from "react";
import Image from "next/image";
import {
  aprobarPresupuestoWeb,
  type AprobarPresupuestoResult,
} from "@/features/seguimiento/actions/seguimiento";
import type {
  SeguimientoExtra,
  SeguimientoPublico,
} from "@/features/seguimiento/contrato";
import { colorSeguro } from "@/lib/domain/config-negocio";
import {
  ESTADOS,
  decisionAprobacionCliente,
} from "@/lib/domain/estados-reparacion";
import { preguntasFrecuentesTaller } from "@/lib/domain/faq";
import { calcularSaldoReparacion } from "@/lib/domain/reparaciones-cobro";
import {
  eventosHistorialSeguimiento,
  fraseEstadoSeguimiento,
  pasosSeguimiento,
} from "@/lib/domain/seguimiento";
import { formatARS, formatFechaHoraArgentina } from "@/lib/domain/formato";
import { mensajeConsultaTaller } from "@/lib/domain/mensajes";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Acordeon } from "@/lib/ui/acordeon";
import { cn } from "@/lib/ui/utils";

export function CargandoReparacion() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-muted/40">
      <div className="text-center text-muted-foreground">
        <div className="mb-2 text-4xl">🔍</div>
        <p>Consultando el estado de la reparación...</p>
      </div>
    </div>
  );
}

function BotonCopiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);
  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // sin clipboard
    }
  }
  return (
    <button
      type="button"
      onClick={copiar}
      className="shrink-0 cursor-pointer rounded-lg border border-border px-2.5 py-1 text-xs font-medium text-accent-ink"
    >
      {copiado ? "Copiado ✓" : "Copiar"}
    </button>
  );
}

/** Botón "Aprobar presupuesto" (solo visible en presupuesto_enviado). */
function AprobarPresupuesto({
  slug,
  orden,
  token,
}: {
  slug: string;
  orden: string;
  token: string;
}) {
  const [state, formAction, pending] = useActionState(aprobarPresupuestoWeb, {
    ok: false,
  } as AprobarPresupuestoResult);

  return (
    <form action={formAction} className="mt-3">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="orden" value={orden} />
      <input type="hidden" name="token" value={token} />
      {state.ok && (
        <p className="m-0 mb-2 text-sm font-medium text-green-700 dark:text-green-400">
          {state.yaAprobado
            ? "El presupuesto ya estaba aprobado ✓"
            : "¡Presupuesto aprobado! Gracias."}
        </p>
      )}
      {!state.ok && state.error && (
        <p
          role="alert"
          className="m-0 mb-2 text-sm text-red-600 dark:text-red-400"
        >
          {state.error}
        </p>
      )}
      {!state.ok && (
        <button
          type="submit"
          disabled={pending}
          className="w-full cursor-pointer rounded-xl bg-green-600 px-4 py-2.5 text-sm font-bold text-white transition-colors hover:bg-green-700 disabled:opacity-50"
        >
          {pending ? "Aprobando..." : "✓ Aprobar presupuesto"}
        </button>
      )}
    </form>
  );
}

export function SeguimientoContenido({
  slug,
  orden,
  token,
  equipo,
  extra,
}: {
  slug: string;
  orden: string;
  token: string;
  equipo: SeguimientoPublico;
  /** Cobros + config pública (token-validados). Null = datos extra no disponibles. */
  extra: SeguimientoExtra | null;
}) {
  const estadoInfo = ESTADOS.find((e) => e.valor === equipo.estado);
  const esListo = equipo.estado === "listo_para_retirar";
  const esEntregado = equipo.estado === "entregado";
  const esSinReparacion = equipo.estado === "sin_reparacion";

  const config = extra?.configPublica ?? null;
  const color = colorSeguro(config);
  const decision = decisionAprobacionCliente(equipo.estado);

  // Solo lectura: el saldo se calcula con la regla única del dominio.
  const { presupuesto, pagado, saldo } = calcularSaldoReparacion({
    presupuesto: equipo.presupuesto,
    cobros: extra?.cobros ?? [],
  });
  const mostrarCobro = presupuesto > 0 || pagado > 0;

  const frase = fraseEstadoSeguimiento(equipo.estado, {
    saldo,
    fechaEntrega: equipo.fecha_entrega,
  });
  const pasos = pasosSeguimiento(equipo.historial, equipo.estado);
  const eventos = eventosHistorialSeguimiento(equipo.historial);
  const faq = preguntasFrecuentesTaller(config);

  const equipoNombre =
    equipo.categoria + (equipo.marca ? ` ${equipo.marca}` : "");
  const consultaUrl = config?.whatsapp?.trim()
    ? buildWhatsAppLink(
        config.whatsapp,
        mensajeConsultaTaller(equipo.numero_orden, equipoNombre),
      )
    : null;

  return (
    <div className="min-h-screen bg-muted/40 p-4">
      <div className="mx-auto max-w-lg space-y-4">
        {/* HEADER con branding del negocio */}
        <div
          className={cn(
            "rounded-2xl px-4 pt-6 pb-4 text-center",
            color && "text-white",
          )}
          style={color ? { backgroundColor: color } : undefined}
        >
          {config?.logoUrl ? (
            <Image
              src={config.logoUrl}
              alt=""
              width={56}
              height={56}
              unoptimized
              className="mx-auto mb-2 h-14 w-14 rounded-full bg-white object-contain p-1"
            />
          ) : (
            <div className="mb-1 text-3xl">🔧</div>
          )}
          <h1 className="text-xl font-bold">
            {equipo.negocio_nombre ||
              extra?.negocioNombre ||
              "Servicio Técnico"}
          </h1>
          <p
            className={
              color ? "text-sm text-white/80" : "text-sm text-muted-foreground"
            }
          >
            Seguimiento de reparación
          </p>
        </div>

        {/* FRASE DESTACADA según el estado (lenguaje simple) */}
        {frase && (
          <div
            className={cn(
              "rounded-2xl px-4 py-3 text-center text-sm font-medium",
              esListo
                ? "bg-green-500 text-white"
                : esSinReparacion
                  ? "bg-red-100 text-red-700 dark:bg-red-400/15 dark:text-red-300"
                  : esEntregado
                    ? "bg-green-100 text-green-800 dark:bg-green-400/15 dark:text-green-200"
                    : "bg-card",
            )}
          >
            {frase}
          </div>
        )}

        {/* ESTADO PRINCIPAL */}
        <div
          className={cn(
            "rounded-2xl p-6 text-center shadow-sm",
            esListo
              ? "bg-green-500"
              : esSinReparacion
                ? "bg-red-100 dark:bg-red-400/15"
                : esEntregado
                  ? "bg-green-100 dark:bg-green-400/15"
                  : "bg-card",
          )}
        >
          <div className="mb-3 text-5xl">{estadoInfo?.icono}</div>
          <div className="mb-1 font-mono text-sm font-bold opacity-60">
            {equipo.numero_orden}
          </div>
          <h2
            className={cn(
              "mb-2 text-2xl font-bold",
              esListo ? "text-white" : "",
            )}
          >
            {estadoInfo?.etiqueta}
          </h2>
          <p
            className={cn(
              "text-sm",
              esListo ? "text-green-100" : "text-muted-foreground",
            )}
          >
            {equipo.categoria}
            {equipo.marca ? " · " + equipo.marca : ""}
            {equipo.modelo ? " " + equipo.modelo : ""}
          </p>

          {/* LISTO PARA RETIRAR: saldo a pagar + alias para transferir. */}
          {esListo && (
            <div className="mt-4 rounded-xl bg-white/15 p-3 text-left">
              <p className="m-0 font-semibold text-white">
                Su equipo está listo para retirar.
              </p>
              {mostrarCobro && (
                <p className="mt-1 text-sm text-green-50">
                  Saldo a pagar:{" "}
                  <span className="font-bold">{formatARS(saldo)}</span>
                </p>
              )}
              {saldo > 0 && config?.alias && (
                <div className="mt-2 rounded-lg bg-white/15 p-2">
                  <p className="m-0 text-xs text-green-50">
                    Transferí a este alias/CBU:
                  </p>
                  <div className="mt-1 flex items-center justify-between gap-2">
                    <span className="break-all font-mono text-sm font-bold text-white">
                      {config.alias}
                    </span>
                    <BotonCopiar texto={config.alias} />
                  </div>
                  {config.titular && (
                    <p className="m-0 mt-1 text-xs text-green-50">
                      Titular: {config.titular}
                    </p>
                  )}
                </div>
              )}
            </div>
          )}
          {esSinReparacion && (
            <div className="mt-4 rounded-xl bg-red-50 p-3 dark:bg-red-400/10">
              <p className="text-sm text-red-700 dark:text-red-300">
                No fue posible realizar la reparación. Puede pasar a retirar su
                equipo sin costo.
              </p>
            </div>
          )}

          {/* Aprobar presupuesto (solo presupuesto_enviado). */}
          {decision === "aprobar" && (
            <div className="mt-4 rounded-xl bg-card p-3 text-left">
              <p className="m-0 text-sm font-medium">
                Presupuesto: {formatARS(presupuesto)}
              </p>
              <p className="m-0 mt-1 text-xs text-muted-foreground">
                ¿Aprobás el presupuesto para que arranquemos con la reparación?
              </p>
              <AprobarPresupuesto slug={slug} orden={orden} token={token} />
            </div>
          )}

          {consultaUrl && (
            <a
              href={consultaUrl}
              target="_blank"
              rel="noreferrer"
              className="mt-3 inline-flex items-center gap-1 rounded-lg border border-current/30 px-3 py-1.5 text-sm font-medium no-underline"
            >
              💬 Tengo una consulta
            </a>
          )}
        </div>

        {/* PRESUPUESTO / SEÑA / SALDO (solo lectura) */}
        {mostrarCobro && (
          <div className="rounded-2xl bg-card p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-semibold text-muted-foreground">
              Presupuesto y pagos
            </h3>
            <div className="space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-muted-foreground">Presupuesto</span>
                <span className="font-medium">{formatARS(presupuesto)}</span>
              </div>
              <div className="flex justify-between">
                <span className="text-muted-foreground">Seña pagada</span>
                <span className="font-medium text-green-700 dark:text-green-400">
                  {formatARS(pagado)}
                </span>
              </div>
              <div className="flex justify-between border-t border-border/60 pt-2">
                <span className="text-muted-foreground">Saldo</span>
                <span className="font-bold">{formatARS(saldo)}</span>
              </div>
            </div>
          </div>
        )}

        {/* PROGRESO: 5 pasos con la fecha de cada paso cumplido */}
        {!esSinReparacion && (
          <div className="rounded-2xl bg-card p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-semibold text-muted-foreground">
              Progreso
            </h3>
            <div className="grid grid-cols-5 gap-1">
              {pasos.map((paso, indice) => (
                <div
                  key={paso.key}
                  className="flex flex-col items-center text-center"
                >
                  <div
                    aria-current={paso.actual ? "step" : undefined}
                    className={cn(
                      "flex h-7 w-7 items-center justify-center rounded-full text-xs font-bold",
                      paso.cumplido
                        ? "bg-green-500 text-white"
                        : paso.actual
                          ? "bg-accent text-accent-foreground"
                          : "bg-muted text-muted-foreground",
                    )}
                  >
                    {paso.cumplido ? "✓" : indice + 1}
                  </div>
                  <span
                    className={cn(
                      "mt-1 text-[0.65rem] leading-tight",
                      paso.actual
                        ? "font-bold text-accent-ink"
                        : paso.cumplido
                          ? "text-green-700 dark:text-green-400"
                          : "text-muted-foreground",
                    )}
                  >
                    {paso.label}
                  </span>
                  <span className="mt-0.5 text-[0.55rem] whitespace-nowrap text-muted-foreground">
                    {paso.fecha ?? ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* DETALLE */}
        <div className="rounded-2xl bg-card p-4 shadow-sm">
          <h3 className="mb-3 text-sm font-semibold text-muted-foreground">
            Detalle del equipo
          </h3>
          <div className="space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-muted-foreground">Cliente</span>
              <span className="font-medium">{equipo.cliente_nombre}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-muted-foreground">Ingreso</span>
              <span>{formatFechaHoraArgentina(equipo.fecha_ingreso)}</span>
            </div>
            {equipo.fecha_estimada_entrega && !esEntregado && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Entrega estimada</span>
                <span>{equipo.fecha_estimada_entrega}</span>
              </div>
            )}
            {equipo.fecha_entrega && (
              <div className="flex justify-between">
                <span className="text-muted-foreground">Entregado el</span>
                <span>{formatFechaHoraArgentina(equipo.fecha_entrega)}</span>
              </div>
            )}
            <div className="border-t border-border/60 pt-2">
              <span className="mb-1 block text-muted-foreground">
                Problema reportado
              </span>
              <span>{equipo.problema_reportado}</span>
            </div>
          </div>
        </div>

        {/* HISTORIAL "Paso a paso": mensajes humanos, nuevo → viejo, sin
            comentarios internos del taller. */}
        {eventos.length > 0 && (
          <div className="rounded-2xl bg-card p-4 shadow-sm">
            <h3 className="mb-3 text-sm font-semibold text-muted-foreground">
              Paso a paso
            </h3>
            <div className="space-y-3">
              {eventos.map((evento) => (
                <div
                  key={evento.fecha + evento.estado_nuevo}
                  className="flex gap-3"
                >
                  <div className="flex flex-col items-center">
                    <div className="mt-1.5 size-2 shrink-0 rounded-full bg-accent"></div>
                    <div className="mt-1 w-0.5 flex-1 bg-border/60"></div>
                  </div>
                  <div className="flex-1 pb-2">
                    <p className="m-0 text-sm">{evento.mensaje}</p>
                    <span className="text-xs text-muted-foreground">
                      {formatFechaHoraArgentina(evento.fecha)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <Acordeon items={faq} titulo="Preguntas frecuentes" />

        <div className="pb-8 text-center">
          <p className="text-xs text-muted-foreground">
            Esta página se actualiza con el estado de su reparación.
          </p>
        </div>
      </div>
    </div>
  );
}
