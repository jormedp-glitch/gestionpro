// features/seguimiento/components/SeguimientoContenido.tsx
//
// Seguimiento PÚBLICO de una reparación (client presentacional, R11). Recibe
// los datos ya validados por el page server:
//   - `equipo`: allowlist de `obtener_seguimiento_publico` (token = capacidad);
//   - `extra`: cobros + config pública, validados por el mismo token en el
//     servidor (service-role, sin SQL nuevo).
// No lee Supabase desde el navegador. La aprobación del presupuesto es una
// Server Action que revalida todo en el servidor y es idempotente.
//
// Ronda 4 (solo aspecto): sistema de color por negocio, hero con branding,
// barra de 5 pasos, tarjeta de plata con saldo grande, alias + Copiar, botón
// "Hablar con el taller" y más aire en el historial. La lógica y los textos de
// negocio no cambian.

"use client";

import { useActionState, useState, type CSSProperties } from "react";
import Image from "next/image";
import { ESTILO_PAGINA_PUBLICA } from "@/lib/ui/public-theme";
import {
  aprobarPresupuestoWeb,
  type AprobarPresupuestoResult,
} from "@/features/seguimiento/actions/seguimiento";
import type {
  SeguimientoExtra,
  SeguimientoPublico,
} from "@/features/seguimiento/contrato";
import {
  aclararHex,
  colorMarca,
  colorTextoSobre,
  oscurecerHex,
} from "@/lib/domain/color";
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
import {
  formatARS,
  formatFecha,
  formatFechaHoraArgentina,
} from "@/lib/domain/formato";
import { resumenHorarios } from "@/lib/domain/horarios";
import { mensajeConsultaTaller } from "@/lib/domain/mensajes";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Acordeon } from "@/lib/ui/acordeon";
import { IconoLaptop, IconoWhatsApp } from "@/lib/ui/iconos";

export function CargandoReparacion() {
  return (
    <div
      className="flex min-h-screen items-center justify-center bg-[#F5F5F7] text-neutral-900"
      style={ESTILO_PAGINA_PUBLICA}
    >
      <div className="text-center text-neutral-500">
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
      className="min-h-11 shrink-0 cursor-pointer rounded-full border border-black/10 px-4 text-sm font-semibold text-[var(--marca)] transition-colors hover:bg-black/[0.03] focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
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
        <p className="m-0 mb-2 text-sm font-medium text-emerald-700">
          {state.yaAprobado
            ? "El presupuesto ya estaba aprobado ✓"
            : "¡Presupuesto aprobado! Gracias."}
        </p>
      )}
      {!state.ok && state.error && (
        <p role="alert" className="m-0 mb-2 text-sm text-red-600">
          {state.error}
        </p>
      )}
      {!state.ok && (
        <button
          type="submit"
          disabled={pending}
          className="min-h-11 w-full cursor-pointer rounded-full bg-[var(--marca)] px-4 text-sm font-semibold text-[var(--texto-marca)] transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-60"
        >
          {pending ? "Enviando..." : "✓ Aprobar presupuesto"}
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
  const fotos = extra?.fotos ?? [];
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

  // Sistema de color por negocio (variables CSS en el contenedor).
  const marca = colorMarca(config?.color);
  const hero = oscurecerHex(marca, 0.6);
  const marcaClara = aclararHex(marca, 0.88);
  const textoMarca = colorTextoSobre(marca);
  const textoHero = colorTextoSobre(hero);
  const vars = {
    "--marca": marca,
    "--marca-clara": marcaClara,
    "--hero": hero,
    "--texto-marca": textoMarca,
    "--texto-hero": textoHero,
  } as unknown as CSSProperties;

  return (
    <div
      className="min-h-screen bg-[#F5F5F7] text-neutral-900"
      style={{ ...vars, ...ESTILO_PAGINA_PUBLICA }}
    >
      <div className="mx-auto max-w-lg space-y-4 px-4 py-4 pb-10">
        {/* HERO */}
        <section
          className="overflow-hidden rounded-2xl"
          style={{ backgroundColor: "var(--hero)", color: "var(--texto-hero)" }}
        >
          <div
            className="relative h-[120px] w-full"
            style={{ backgroundColor: "var(--marca-clara)" }}
          >
            {config?.portadaUrl ? (
              <Image
                src={config.portadaUrl}
                alt=""
                fill
                unoptimized
                className="object-cover"
                sizes="(max-width: 512px) 100vw, 512px"
              />
            ) : (
              <div className="flex h-full items-center justify-center">
                <IconoLaptop
                  className="size-14"
                  style={{ color: "var(--marca)" }}
                />
              </div>
            )}
          </div>

          <div className="p-4">
            <div className="flex items-center gap-2">
              {config?.logoUrl && (
                <Image
                  src={config.logoUrl}
                  alt=""
                  width={32}
                  height={32}
                  unoptimized
                  className="size-8 rounded-full bg-white object-contain p-0.5"
                />
              )}
              <span className="inline-flex min-h-8 items-center rounded-full bg-white/15 px-3 text-xs font-semibold">
                {equipo.negocio_nombre ||
                  extra?.negocioNombre ||
                  "Servicio Técnico"}
              </span>
            </div>

            <span
              className={`mt-3 inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-semibold ${
                esListo || esEntregado
                  ? "bg-emerald-300 text-emerald-950"
                  : esSinReparacion
                    ? "bg-red-300 text-red-950"
                    : "bg-white/15 text-[var(--texto-hero)]"
              }`}
            >
              {estadoInfo?.etiqueta}
            </span>

            <h1 className="mt-2 text-2xl leading-tight font-medium">{frase}</h1>

            <p className="mt-2 text-sm opacity-85">
              {equipo.categoria}
              {equipo.marca ? " · " + equipo.marca : ""}
              {equipo.modelo ? " " + equipo.modelo : ""} · N°{" "}
              <span className="font-mono font-semibold">
                {equipo.numero_orden}
              </span>
            </p>

            {extra?.tecnicoNombre && (
              <div className="mt-1 flex items-center gap-2 text-sm opacity-85">
                {extra.tecnicoFotoUrl && (
                  <Image
                    src={extra.tecnicoFotoUrl}
                    alt=""
                    width={28}
                    height={28}
                    unoptimized
                    className="size-7 shrink-0 rounded-full object-cover"
                  />
                )}
                <p className="m-0">Te atiende: {extra.tecnicoNombre}</p>
              </div>
            )}
          </div>
        </section>

        {esSinReparacion && (
          <div className="rounded-2xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
            No fue posible realizar la reparación. Puede pasar a retirar su
            equipo sin costo.
          </div>
        )}

        {config?.horarios && (
          <div className="rounded-2xl border border-black/5 bg-white p-4 text-sm text-neutral-700">
            <span className="font-semibold text-neutral-900">
              Horario de atención:
            </span>{" "}
            {resumenHorarios(config.horarios)}
          </div>
        )}

        {/* APROBAR PRESUPUESTO */}
        {decision === "aprobar" && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <p className="m-0 text-sm font-semibold text-neutral-900">
              Presupuesto: {formatARS(presupuesto)}
            </p>
            <p className="m-0 mt-1 text-xs text-neutral-600">
              ¿Aprobás el presupuesto para que arranquemos con la reparación?
            </p>
            <AprobarPresupuesto slug={slug} orden={orden} token={token} />
          </div>
        )}

        {/* TARJETA DE PLATA */}
        {mostrarCobro && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h3 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Presupuesto y pagos
            </h3>
            <div className="mt-3 space-y-2 text-sm">
              <div className="flex justify-between">
                <span className="text-neutral-600">Presupuesto</span>
                <span className="font-medium text-neutral-900">
                  {formatARS(presupuesto)}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-neutral-600">Seña pagada</span>
                <span className="font-medium text-emerald-700">
                  {formatARS(pagado)}
                </span>
              </div>
            </div>
            <div className="mt-3 border-t border-black/5 pt-3">
              <p className="m-0 text-xs text-neutral-500">Saldo a pagar</p>
              <p className="m-0 text-2xl font-semibold text-neutral-900">
                {formatARS(saldo)}
              </p>
            </div>
          </div>
        )}

        {/* CONTACTO / PAGO */}
        {(config?.alias || consultaUrl) && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            {config?.alias && (
              <div>
                <p className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
                  Para transferir
                </p>
                <div className="mt-1 flex items-center justify-between gap-3">
                  <span className="font-mono text-sm font-semibold break-all text-neutral-900">
                    {config.alias}
                  </span>
                  <BotonCopiar texto={config.alias} />
                </div>
                {config.titular && (
                  <p className="m-0 mt-1 text-xs text-neutral-500">
                    Titular: {config.titular}
                  </p>
                )}
              </div>
            )}
            {consultaUrl && (
              <a
                href={consultaUrl}
                target="_blank"
                rel="noreferrer"
                className={`flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--marca)] px-4 text-sm font-semibold text-[var(--texto-marca)] no-underline transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none ${
                  config?.alias ? "mt-4" : ""
                }`}
              >
                <IconoWhatsApp className="size-5" />
                Hablar con el taller
              </a>
            )}
          </div>
        )}

        {/* PROGRESO: 5 pasos con la fecha de cada paso cumplido */}
        {!esSinReparacion && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h3 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Progreso
            </h3>
            <div className="mt-3 grid grid-cols-5 gap-1">
              {pasos.map((paso, indice) => (
                <div
                  key={paso.key}
                  className="flex flex-col items-center text-center"
                >
                  <div
                    aria-current={paso.actual ? "step" : undefined}
                    className={`flex size-[22px] items-center justify-center rounded-full text-[11px] font-bold ${
                      paso.cumplido
                        ? "bg-[var(--marca)] text-[var(--texto-marca)]"
                        : paso.actual
                          ? "border-2 border-[var(--marca)] bg-white text-[var(--marca)]"
                          : "bg-neutral-200 text-neutral-500"
                    }`}
                  >
                    {paso.cumplido ? "✓" : indice + 1}
                  </div>
                  <span
                    className={`mt-1 text-[11px] leading-tight ${
                      paso.actual
                        ? "font-bold text-[var(--marca)]"
                        : paso.cumplido
                          ? "font-medium text-neutral-800"
                          : "text-neutral-500"
                    }`}
                  >
                    {paso.label}
                  </span>
                  <span className="mt-0.5 text-[11px] whitespace-nowrap text-neutral-500">
                    {paso.fecha ?? ""}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* DETALLE */}
        <div className="rounded-2xl border border-black/5 bg-white p-4">
          <h3 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
            Detalle del equipo
          </h3>
          <div className="mt-2 space-y-2 text-sm">
            <div className="flex justify-between gap-3">
              <span className="text-neutral-600">Cliente</span>
              <span className="font-medium text-neutral-900">
                {equipo.cliente_nombre}
              </span>
            </div>
            <div className="flex justify-between gap-3">
              <span className="text-neutral-600">Ingreso</span>
              <span className="text-neutral-900">
                {formatFechaHoraArgentina(equipo.fecha_ingreso)}
              </span>
            </div>
            {equipo.fecha_estimada_entrega && !esEntregado && (
              <div className="flex justify-between gap-3">
                <span className="text-neutral-600">Entrega estimada</span>
                <span className="text-neutral-900">
                  {formatFecha(equipo.fecha_estimada_entrega)}
                </span>
              </div>
            )}
            {equipo.fecha_entrega && (
              <div className="flex justify-between gap-3">
                <span className="text-neutral-600">Entregado el</span>
                <span className="text-neutral-900">
                  {formatFechaHoraArgentina(equipo.fecha_entrega)}
                </span>
              </div>
            )}
            <div className="border-t border-black/5 pt-2">
              <span className="mb-1 block text-neutral-600">
                Problema reportado
              </span>
              <span className="text-neutral-900">
                {equipo.problema_reportado}
              </span>
            </div>
          </div>
        </div>

        {/* FOTOS DEL EQUIPO (solo url + tipo) */}
        {fotos.length > 0 && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h3 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Fotos del equipo
            </h3>
            <div className="mt-3 grid grid-cols-2 gap-2">
              {fotos.map((foto, indice) => (
                <div
                  key={`${foto.url}-${indice}`}
                  className="relative aspect-square overflow-hidden rounded-xl bg-neutral-100"
                >
                  <Image
                    src={foto.url}
                    alt={foto.tipo === "reparado" ? "Reparado" : "Ingreso"}
                    fill
                    unoptimized
                    className="object-cover"
                    sizes="(max-width: 512px) 50vw, 256px"
                  />
                  <span className="absolute bottom-1 left-1 rounded-full bg-black/60 px-2 py-0.5 text-[11px] font-semibold text-white">
                    {foto.tipo === "reparado" ? "Reparado" : "Ingreso"}
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* HISTORIAL "Paso a paso" */}
        {eventos.length > 0 && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h3 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Paso a paso
            </h3>
            <div className="mt-3 space-y-4">
              {eventos.map((evento) => (
                <div
                  key={evento.fecha + evento.estado_nuevo}
                  className="flex gap-3"
                >
                  <div className="flex flex-col items-center">
                    <div className="mt-1.5 size-2.5 shrink-0 rounded-full bg-[var(--marca)]"></div>
                    <div className="mt-1 w-0.5 flex-1 bg-black/5"></div>
                  </div>
                  <div className="flex-1 pb-1">
                    <p className="m-0 text-sm text-neutral-900">
                      {evento.mensaje}
                    </p>
                    <span className="text-xs text-neutral-500">
                      {formatFechaHoraArgentina(evento.fecha)}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        <Acordeon items={faq} titulo="Preguntas frecuentes" />

        <div className="pb-4 text-center">
          <p className="text-xs text-neutral-500">
            Esta página se actualiza con el estado de su reparación.
          </p>
        </div>
      </div>
    </div>
  );
}
