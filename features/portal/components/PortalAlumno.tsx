// features/portal/components/PortalAlumno.tsx
//
// Portal del alumno (client, R13–R15): render del plan activo (sesiones con
// actividades ordenadas), el progreso, los días entrenados y el estado de
// cuenta, más los toggles de completado y el avance de sesión. Los
// formularios disparan las Server Actions (el navegador nunca toca Supabase:
// el acceso anónimo pasa solo por los RPC security definer, R15). Sin shell
// ni sesión: es la pantalla pública del alumno. Los errores se muestran junto
// a cada control.
//
// Ronda 4 (solo aspecto): sistema de color por negocio, hero con branding,
// tarjetas blancas, videos de la rutina en modal de YouTube y botón fijo
// "Hablar con mi profe". La lógica y los textos de negocio no cambian.

"use client";

import { useActionState, useState, type CSSProperties } from "react";
import Image from "next/image";
import {
  avanzarSesionPortal,
  desmarcarCompletadoPortal,
  marcarCompletadoPortal,
  type PortalActionResult,
} from "@/features/portal/actions/portal";
import {
  fraseCuotaPortal,
  resumenCuotaPortal,
  type PortalActividad,
  type PortalAlumno as PortalAlumnoData,
  type PortalCompletado,
  type PortalCuenta,
  type PortalProgreso,
} from "@/features/portal/contrato";
import {
  aclararHex,
  colorMarca,
  colorTextoSobre,
  oscurecerHex,
} from "@/lib/domain/color";
import type { ConfigNegocio } from "@/lib/domain/config-negocio";
import { progresoCuota, type FrecuenciaUnidad } from "@/lib/domain/cuotas";
import { etiquetaDiaSemana } from "@/lib/domain/clases";
import { preguntasFrecuentesPortal } from "@/lib/domain/faq";
import { formatARS, formatFecha, formatHora } from "@/lib/domain/formato";
import { categoriaImc, imc, type CategoriaImc } from "@/lib/domain/imc";
import { mensajeConsultarProfe } from "@/lib/domain/mensajes";
import { youtubeEmbedUrl, youtubeId } from "@/lib/domain/video";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Acordeon } from "@/lib/ui/acordeon";
import { IconoPesa, IconoPlay, IconoWhatsApp } from "@/lib/ui/iconos";

/** Máximo de nombres de actividad visibles por día (mismo criterio que R8). */
const MAX_NOMBRES = 4;

/** Etiqueta en español de la categoría OMS del IMC (R7). */
const ETIQUETA_CATEGORIA: Record<CategoriaImc, string> = {
  bajo: "Bajo",
  normal: "Normal",
  sobrepeso: "Sobrepeso",
  obesidad: "Obesidad",
};

/** Resumen de una actividad: grupo muscular, series × repeticiones y descanso. */
function detalleActividad(actividad: PortalActividad): string {
  const partes: string[] = [];
  if (actividad.grupo_muscular) partes.push(actividad.grupo_muscular);
  if (actividad.series != null) {
    partes.push(
      actividad.repeticiones
        ? `${actividad.series} × ${actividad.repeticiones}`
        : `${actividad.series} series`,
    );
  }
  if (actividad.descanso_seg != null)
    partes.push(`${actividad.descanso_seg} s`);
  return partes.length > 0 ? partes.join(" · ") : "—";
}

/** Medidas presentes de una medición, en el orden del formulario del profe. */
function medidasDe(medicion: PortalProgreso): string {
  const partes: string[] = [];
  if (medicion.cintura != null) partes.push(`Cintura ${medicion.cintura} cm`);
  if (medicion.cadera != null) partes.push(`Cadera ${medicion.cadera} cm`);
  if (medicion.porcentaje_grasa != null)
    partes.push(`Grasa ${medicion.porcentaje_grasa}%`);
  if (medicion.pecho_cm != null) partes.push(`Pecho ${medicion.pecho_cm} cm`);
  if (medicion.bicep_cm != null) partes.push(`Bíceps ${medicion.bicep_cm} cm`);
  if (medicion.metrica1_nombre && medicion.metrica1_valor != null)
    partes.push(`${medicion.metrica1_nombre} ${medicion.metrica1_valor}`);
  if (medicion.metrica2_nombre && medicion.metrica2_valor != null)
    partes.push(`${medicion.metrica2_nombre} ${medicion.metrica2_valor}`);
  return partes.length > 0 ? partes.join(" · ") : "—";
}

/** Historial de días entrenados (R8): agrupa por fecha (viene fecha desc). */
function DiasEntrenados({
  completados,
  diasAsistidos,
  nombrePorActividad,
}: {
  completados: PortalCompletado[];
  /** Fechas con asistencia presente a clases (Fase 4), sin actividades. */
  diasAsistidos: string[];
  nombrePorActividad: Map<string, string>;
}) {
  if (completados.length === 0 && diasAsistidos.length === 0) {
    return (
      <p className="m-0 text-sm text-neutral-600">
        Sin días entrenados registrados
      </p>
    );
  }

  const porFecha = new Map<string, PortalCompletado[]>();
  for (const completado of completados) {
    const fila = porFecha.get(completado.fecha);
    if (fila) fila.push(completado);
    else porFecha.set(completado.fecha, [completado]);
  }

  // Unión de fechas de rutina completada y de asistencia a clases, única y de
  // más reciente a más vieja.
  const fechas = [...new Set([...porFecha.keys(), ...diasAsistidos])].sort(
    (a, b) => b.localeCompare(a),
  );

  return (
    <div>
      {fechas.map((fecha) => {
        const fila = porFecha.get(fecha) ?? [];
        const visibles = fila.slice(0, MAX_NOMBRES);
        const restantes = fila.length - visibles.length;
        return (
          <div
            key={fecha}
            className="border-b border-black/5 py-2.5 text-xs last:border-b-0"
          >
            <div className="flex items-center justify-between gap-3">
              <span className="font-semibold text-neutral-900">
                {formatFecha(fecha)}
              </span>
              <span className="text-neutral-500">
                {fila.length === 0
                  ? "Asistencia"
                  : fila.length === 1
                    ? "1 actividad"
                    : `${fila.length} actividades`}
              </span>
            </div>
            {fila.length > 0 && (
              <div className="mt-1 flex flex-wrap gap-x-2 gap-y-0.5 text-neutral-500">
                {visibles.map((completado) => (
                  <span key={completado.rutina_ejercicio_id}>
                    {nombrePorActividad.get(completado.rutina_ejercicio_id) ??
                      "Actividad"}
                  </span>
                ))}
                {restantes > 0 && <span>+{restantes} más</span>}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}

/** Botón "Copiar" con confirmación visual (alias/CBU del negocio). */
function BotonCopiar({ texto }: { texto: string }) {
  const [copiado, setCopiado] = useState(false);

  async function copiar() {
    try {
      await navigator.clipboard.writeText(texto);
      setCopiado(true);
      setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Sin permisos de clipboard: no rompemos la pantalla.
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

/** Mensaje de error de una Server Action del portal, visible junto al control. */
function ErrorAccion({ error }: { error?: string }) {
  if (!error) return null;
  return (
    <p role="alert" className="m-0 text-right text-xs text-red-600">
      {error}
    </p>
  );
}

/** Toggle "hecha hoy" de una actividad (AD-5). */
function ToggleActividad({
  slug,
  token,
  actividadId,
  fecha,
  completada,
}: {
  slug: string;
  token: string;
  actividadId: string;
  fecha: string;
  completada: boolean;
}) {
  const accion = completada
    ? desmarcarCompletadoPortal
    : marcarCompletadoPortal;
  const [state, formAction, pending] = useActionState(accion, {
    ok: false,
  } as PortalActionResult);

  return (
    <form
      action={formAction}
      className="flex shrink-0 flex-col items-end gap-1"
    >
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="token" value={token} />
      <input type="hidden" name="rutina_ejercicio_id" value={actividadId} />
      <input type="hidden" name="fecha" value={fecha} />
      <button
        type="submit"
        disabled={pending}
        className={`min-h-11 min-w-11 cursor-pointer rounded-full px-3 text-xs font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50 ${
          completada
            ? "bg-neutral-100 text-neutral-700"
            : "bg-[var(--marca)] text-[var(--texto-marca)]"
        }`}
      >
        {pending ? "..." : completada ? "Deshacer" : "Hecha hoy"}
      </button>
      <ErrorAccion error={state.error} />
    </form>
  );
}

/** Botón "Avanzar sesión" (R6): el tope del plan llega como error. */
function AvanzarSesionBoton({ slug, token }: { slug: string; token: string }) {
  const [state, formAction, pending] = useActionState(avanzarSesionPortal, {
    ok: false,
  } as PortalActionResult);

  return (
    <form action={formAction} className="flex flex-col items-end gap-1">
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="token" value={token} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-11 cursor-pointer rounded-full bg-[var(--marca)] px-4 text-sm font-semibold text-[var(--texto-marca)] transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:opacity-50"
      >
        {pending ? "Avanzando..." : "Avanzar sesión"}
      </button>
      <ErrorAccion error={state.error} />
    </form>
  );
}

export function PortalAlumno({
  slug,
  token,
  hoy,
  portal,
  config,
  cuenta,
  claseHoy,
  profesionalNombre,
  profesionalFotoUrl,
  mensajeVideoUrl,
  congeladoDesde,
  clasesAlumno,
  diasAsistidos,
}: {
  slug: string;
  token: string;
  hoy: string;
  portal: PortalAlumnoData;
  /** Config pública del negocio (null = queda oculta, degradado). */
  config: ConfigNegocio | null;
  /** Cuota/vencimiento del alumno (null = no se muestra el bloque). */
  cuenta: PortalCuenta | null;
  /** Clase confirmada de hoy, si existe. */
  claseHoy: { hora: string } | null;
  /** Nombre del profe asignado (solo nombre, campo seguro). */
  profesionalNombre: string | null;
  /** Foto del profe asignado (solo URL, campo seguro). */
  profesionalFotoUrl: string | null;
  /** Video-mensaje del profe para el alumno (solo URL, campo seguro). */
  mensajeVideoUrl: string | null;
  /** Fecha desde la que la cuota está congelada (null = sin congelar). */
  congeladoDesde: string | null;
  /** Clases grupales del alumno (solo campos seguros). */
  clasesAlumno: Array<{
    nombre: string;
    dia_semana: number;
    hora: string;
    profesionalNombre: string | null;
  }>;
  /** Fechas (YYYY-MM-DD) con asistencia presente a clases. */
  diasAsistidos: string[];
}) {
  const [video, setVideo] = useState<{ id: string; titulo: string } | null>(
    null,
  );

  const completadosHoy = new Set(
    portal.completados
      .filter((completado) => completado.fecha === hoy)
      .map((completado) => completado.rutina_ejercicio_id),
  );
  const nombrePorActividad = new Map<string, string>(
    (portal.asignacion?.sesiones ?? [])
      .flatMap((sesion) => sesion.actividades)
      .map((actividad) => [actividad.id, actividad.nombre]),
  );

  const ultimaMedicion = portal.progreso[0];
  const valorImc =
    ultimaMedicion && portal.alumno.altura_cm != null
      ? imc(ultimaMedicion.peso, portal.alumno.altura_cm)
      : null;

  const totalPagado = portal.pagos.reduce(
    (total, pago) => total + Number(pago.monto),
    0,
  );

  // Cuota congelada (Fase 4): la cuenta no se lee como vencida mientras dure
  // el congelamiento (sin frase de vencida, sin pill de atraso, sin barra).
  const congelada = Boolean(congeladoDesde);
  const cuotaInfo = resumenCuotaPortal(cuenta, hoy);
  const fraseCuota = congelada
    ? null
    : fraseCuotaPortal(cuenta, hoy, config?.alias);
  const progreso =
    !congelada && cuenta?.vence != null
      ? progresoCuota({
          vence: cuenta.vence,
          hoy,
          unidad: (cuenta.frecuencia_unidad ?? "mes") as FrecuenciaUnidad,
          intervalo: cuenta.frecuencia_intervalo ?? 1,
        })
      : null;
  const faq = preguntasFrecuentesPortal(config);

  const asignacion = portal.asignacion;
  const whatsappUrl =
    config?.whatsapp && config.whatsapp.trim()
      ? buildWhatsAppLink(
          config.whatsapp,
          mensajeConsultarProfe(portal.alumno.nombre, portal.negocio.nombre),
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

  // Estado corto del hero + datos secundarios (sin cambiar los textos de
  // negocio: `fraseCuota` sigue siendo la frase completa para lectores).
  const diasRestantes = progreso?.diasRestantes ?? null;
  let estadoTitulo = portal.alumno.nombre;
  let estadoPill: { texto: string; tono: "ok" | "warn" | "bad" } | null = null;
  let venceTexto: string | null = null;
  let faltaTexto: string | null = null;
  if (!congelada && cuotaInfo && diasRestantes !== null) {
    const dias = Math.abs(diasRestantes);
    if (diasRestantes < 0) {
      estadoTitulo = `Tu cuota venció hace ${dias} ${dias === 1 ? "día" : "días"}`;
      estadoPill = { texto: "Vencida", tono: "bad" };
      venceTexto = `Venció el ${cuotaInfo.fecha}`;
      faltaTexto = `Atrasada ${dias} ${dias === 1 ? "día" : "días"}`;
    } else if (diasRestantes === 0) {
      estadoTitulo = "Tu cuota vence hoy";
      estadoPill = { texto: "Vence hoy", tono: "warn" };
      venceTexto = `Vence el ${cuotaInfo.fecha}`;
      faltaTexto = "Vence hoy";
    } else if (diasRestantes <= 7) {
      estadoTitulo = `Tu cuota vence en ${dias} ${dias === 1 ? "día" : "días"}`;
      estadoPill = { texto: "Por vencer", tono: "warn" };
      venceTexto = `Vence el ${cuotaInfo.fecha}`;
      faltaTexto = `Faltan ${dias} ${dias === 1 ? "día" : "días"}`;
    } else {
      estadoTitulo = "Estás al día";
      estadoPill = { texto: "Al día", tono: "ok" };
      venceTexto = `Vence el ${cuotaInfo.fecha}`;
      faltaTexto = `Faltan ${dias} ${dias === 1 ? "día" : "días"}`;
    }
  }

  const pillTono =
    estadoPill?.tono === "ok"
      ? "bg-emerald-300 text-emerald-950"
      : estadoPill?.tono === "warn"
        ? "bg-amber-300 text-amber-950"
        : "bg-red-300 text-red-950";

  const actividades = (asignacion?.sesiones ?? []).flatMap(
    (sesion) => sesion.actividades,
  );
  const actividadesConVideo = actividades.filter((a) => a.url_video);

  return (
    <div className="min-h-screen bg-[#F5F5F7] text-neutral-900" style={vars}>
      <div
        className={`mx-auto max-w-lg space-y-4 px-4 py-4 ${whatsappUrl ? "pb-28" : "pb-10"}`}
      >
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
                <IconoPesa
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
                {portal.negocio.nombre}
              </span>
            </div>

            {estadoPill && (
              <span
                className={`mt-3 inline-flex min-h-7 items-center rounded-full px-2.5 text-xs font-semibold ${pillTono}`}
              >
                {estadoPill.texto}
              </span>
            )}

            <p className="mt-2 text-sm opacity-80">
              {portal.alumno.nombre}
              {portal.alumno.objetivo ? ` · ${portal.alumno.objetivo}` : ""}
              {valorImc != null
                ? ` · IMC ${valorImc} (${ETIQUETA_CATEGORIA[categoriaImc(valorImc)]})`
                : ""}
            </p>

            {profesionalNombre && (
              <div className="mt-1 flex items-center gap-2 text-sm opacity-80">
                {profesionalFotoUrl && (
                  <Image
                    src={profesionalFotoUrl}
                    alt=""
                    width={28}
                    height={28}
                    unoptimized
                    className="size-7 shrink-0 rounded-full object-cover"
                  />
                )}
                <p className="m-0">Tu profe: {profesionalNombre}</p>
              </div>
            )}

            <h1
              className="mt-1 text-2xl leading-tight font-medium"
              aria-label={fraseCuota ?? undefined}
            >
              {estadoTitulo}
            </h1>

            {congelada && congeladoDesde && (
              <p className="mt-1 text-sm opacity-90">
                Tu cuota está congelada desde {formatFecha(congeladoDesde)}
              </p>
            )}

            {claseHoy && (
              <p className="mt-1 text-sm opacity-90">
                Hoy tenés clase a las {formatHora(claseHoy.hora)}
              </p>
            )}

            {(venceTexto || faltaTexto) && (
              <div className="mt-3 flex items-center justify-between gap-2 text-xs opacity-90">
                <span>{venceTexto}</span>
                <span>{faltaTexto}</span>
              </div>
            )}

            {progreso && (
              <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-white/25">
                <div
                  className="h-2 rounded-full bg-white/90"
                  style={{ width: `${progreso.porcentaje}%` }}
                />
              </div>
            )}
          </div>
        </section>

        {/* MENSAJE DE TU PROFE (video) */}
        {mensajeVideoUrl && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Mensaje de tu profe
            </h2>
            <video
              controls
              src={mensajeVideoUrl}
              className="mt-3 max-h-72 w-full rounded-xl bg-black"
            />
          </div>
        )}

        {/* ALIAS / CBU */}
        {config?.alias && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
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

        {/* VIDEOS DE LA RUTINA */}
        {actividadesConVideo.length > 0 && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Videos de la rutina
            </h2>
            <div className="-mx-1 mt-2 overflow-x-auto pb-1">
              <div className="flex gap-3 px-1">
                {actividadesConVideo.map((actividad) => {
                  const vid = youtubeId(actividad.url_video);
                  if (!vid) {
                    return (
                      <a
                        key={actividad.id}
                        href={actividad.url_video ?? "#"}
                        target="_blank"
                        rel="noreferrer"
                        className="flex h-24 w-40 shrink-0 flex-col justify-end rounded-xl p-3 text-left focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
                        style={{ backgroundColor: "var(--marca-clara)" }}
                      >
                        <span className="text-xs font-semibold text-neutral-800">
                          {actividad.nombre} · Ver video
                        </span>
                      </a>
                    );
                  }
                  return (
                    <button
                      key={actividad.id}
                      type="button"
                      onClick={() =>
                        setVideo({ id: vid, titulo: actividad.nombre })
                      }
                      className="relative flex h-24 w-40 shrink-0 flex-col justify-end rounded-xl p-3 text-left focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
                      style={{ backgroundColor: "var(--marca-clara)" }}
                    >
                      <span className="pointer-events-none absolute inset-0 flex items-center justify-center">
                        <span className="flex size-11 items-center justify-center rounded-full bg-white shadow-sm">
                          <IconoPlay className="size-5 text-neutral-900" />
                        </span>
                      </span>
                      <span className="relative text-xs font-semibold text-neutral-800">
                        {actividad.nombre}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        )}

        {/* PLAN */}
        <div className="rounded-2xl border border-black/5 bg-white p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Mi plan
            </h2>
            {asignacion && (
              <span className="text-right text-xs text-neutral-500">
                {asignacion.rutina.nombre} · Desde{" "}
                {formatFecha(asignacion.fecha_inicio)}
              </span>
            )}
          </div>

          {asignacion ? (
            <div className="mt-2 space-y-2">
              {asignacion.sesiones.map((sesion) => {
                const actual =
                  sesion.numero_sesion === asignacion.sesion_actual;
                const completada =
                  sesion.numero_sesion < asignacion.sesion_actual;
                return (
                  <div
                    key={sesion.numero_sesion}
                    className="rounded-xl border border-black/5 bg-neutral-50 p-3"
                  >
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-neutral-900">
                        Sesión {sesion.numero_sesion}
                      </span>
                      {actual && (
                        <span className="rounded-full bg-[var(--marca)] px-2 py-0.5 text-[0.65rem] font-semibold text-[var(--texto-marca)]">
                          Actual
                        </span>
                      )}
                      {completada && (
                        <span className="rounded-full bg-neutral-200 px-2 py-0.5 text-[0.65rem] font-semibold text-neutral-600">
                          Hecha
                        </span>
                      )}
                    </div>
                    {sesion.actividades.length === 0 ? (
                      <p className="m-0 mt-2 text-xs text-neutral-500">
                        Sin actividades cargadas.
                      </p>
                    ) : (
                      <ul className="m-0 mt-2 list-none space-y-2 p-0">
                        {sesion.actividades.map((actividad) => (
                          <li
                            key={actividad.id}
                            className="rounded-lg border border-black/5 bg-white p-3"
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0">
                                <p className="m-0 text-sm font-medium text-neutral-900">
                                  {actividad.nombre}
                                </p>
                                <p className="m-0 mt-0.5 text-xs text-neutral-500">
                                  {detalleActividad(actividad)}
                                </p>
                                {actividad.notas && (
                                  <p className="m-0 mt-1 text-xs text-neutral-500">
                                    {actividad.notas}
                                  </p>
                                )}
                              </div>
                              <ToggleActividad
                                slug={slug}
                                token={token}
                                actividadId={actividad.id}
                                fecha={hoy}
                                completada={completadosHoy.has(actividad.id)}
                              />
                            </div>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}
              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-black/5 pt-3">
                <p className="m-0 text-xs text-neutral-500">
                  Sesión {asignacion.sesion_actual} de{" "}
                  {asignacion.sesiones_total}
                </p>
                <AvanzarSesionBoton slug={slug} token={token} />
              </div>
            </div>
          ) : (
            <p className="m-0 mt-2 text-sm text-neutral-600">
              Todavía no tenés una rutina asignada.
            </p>
          )}
        </div>

        {/* TUS CLASES (Fase 4) */}
        {clasesAlumno.length > 0 && (
          <div className="rounded-2xl border border-black/5 bg-white p-4">
            <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Tus clases
            </h2>
            <div className="mt-2 divide-y divide-black/5">
              {clasesAlumno.map((clase, index) => (
                <div
                  key={`${clase.nombre}-${clase.dia_semana}-${clase.hora}-${index}`}
                  className="py-2.5"
                >
                  <p className="m-0 text-sm font-semibold text-neutral-900">
                    {clase.nombre}
                  </p>
                  <p className="m-0 text-xs text-neutral-500">
                    {etiquetaDiaSemana(clase.dia_semana)} ·{" "}
                    {formatHora(clase.hora)}
                    {clase.profesionalNombre
                      ? ` · ${clase.profesionalNombre}`
                      : ""}
                  </p>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* PROGRESO / MEDICIONES */}
        <div className="rounded-2xl border border-black/5 bg-white p-4">
          <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
            Progreso
          </h2>
          {portal.progreso.length === 0 ? (
            <p className="m-0 mt-2 text-sm text-neutral-600">
              Sin mediciones registradas
            </p>
          ) : (
            <div className="mt-2 space-y-2">
              {portal.progreso.map((medicion) => {
                const imcFila =
                  portal.alumno.altura_cm != null
                    ? imc(medicion.peso, portal.alumno.altura_cm)
                    : null;
                return (
                  <div
                    key={medicion.id}
                    className="rounded-xl border border-black/5 bg-neutral-50 p-3"
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-sm font-semibold text-neutral-900">
                        {formatFecha(medicion.fecha)}
                      </span>
                      <span className="text-sm text-neutral-700">
                        {medicion.peso} kg
                      </span>
                    </div>
                    <p className="m-0 mt-1 text-xs text-neutral-500">
                      {medidasDe(medicion)}
                      {imcFila != null ? ` · IMC ${imcFila}` : ""}
                    </p>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* DÍAS ENTRENADOS */}
        <div className="rounded-2xl border border-black/5 bg-white p-4">
          <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
            Días entrenados
          </h2>
          <div className="mt-2">
            <DiasEntrenados
              completados={portal.completados}
              diasAsistidos={diasAsistidos}
              nombrePorActividad={nombrePorActividad}
            />
          </div>
        </div>

        {/* ESTADO DE CUENTA / PAGOS */}
        <div className="rounded-2xl border border-black/5 bg-white p-4">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="m-0 text-xs font-semibold tracking-wider text-neutral-500 uppercase">
              Pagos
            </h2>
            <span className="text-sm font-semibold text-neutral-900">
              {formatARS(totalPagado)}
            </span>
          </div>
          {cuotaInfo && (
            <p className="m-0 mt-1 text-xs text-neutral-500">
              Cuota: {formatARS(cuotaInfo.cuota)}
            </p>
          )}
          {portal.pagos.length === 0 ? (
            <p className="m-0 mt-2 text-sm text-neutral-600">
              Todavía no hay pagos registrados.
            </p>
          ) : (
            <div className="mt-1 divide-y divide-black/5">
              {portal.pagos.map((pago) => (
                <div
                  key={pago.id}
                  className="flex items-baseline justify-between gap-3 py-2.5"
                >
                  <div className="min-w-0">
                    <p className="m-0 text-sm font-semibold text-neutral-900">
                      {formatARS(pago.monto)}
                    </p>
                    <p className="m-0 text-xs text-neutral-500">
                      {formatFecha(pago.fecha)}
                      {pago.concepto ? ` · ${pago.concepto}` : ""}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>

        <Acordeon items={faq} titulo="Preguntas frecuentes" />

        <p className="pb-2 text-center text-xs text-neutral-500">
          Tu profe administra tu plan; esta página muestra tu progreso.
        </p>
      </div>

      {/* BOTÓN FIJO "HABLAR CON MI PROFE" */}
      {whatsappUrl && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-black/5 bg-[#F5F5F7]/95 px-4 py-3 backdrop-blur">
          <div className="mx-auto max-w-lg">
            <a
              href={whatsappUrl}
              target="_blank"
              rel="noreferrer"
              className="flex min-h-11 items-center justify-center gap-2 rounded-full bg-[var(--marca)] px-4 text-sm font-semibold text-[var(--texto-marca)] no-underline transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
            >
              <IconoWhatsApp className="size-5" />
              Hablar con mi profe
            </a>
          </div>
        </div>
      )}

      {/* MODAL DE VIDEO (YouTube sin cookies) */}
      {video && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4"
          role="dialog"
          aria-modal="true"
          aria-label={video.titulo}
          onClick={() => setVideo(null)}
        >
          <div
            className="w-full max-w-md"
            onClick={(evento) => evento.stopPropagation()}
          >
            <div className="aspect-video w-full overflow-hidden rounded-xl bg-black">
              <iframe
                src={youtubeEmbedUrl(video.id)}
                title={video.titulo}
                className="h-full w-full"
                allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture"
                allowFullScreen
              />
            </div>
            <div className="mt-2 flex justify-end">
              <button
                type="button"
                onClick={() => setVideo(null)}
                className="min-h-11 cursor-pointer rounded-full bg-white px-4 text-sm font-semibold text-neutral-900"
              >
                Cerrar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
