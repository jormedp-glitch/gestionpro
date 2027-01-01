// features/reservas/components/ReservarWizard.tsx
//
// Wizard público de reservas (Ronda 10, mobile-first). Un solo componente
// genérico para peluquería y profe: los pasos y textos salen de
// ConfigReservasRubro. Estilo visual del portal de turno (variables --marca).
// La disponibilidad se consulta por Server Action (solo horarios libres/
// ocupados); la reserva final llama a crearReserva y redirige a "Tu turno".
//
// Paso "Día y hora" rediseñado: tira semanal de días con estados y motivos,
// búsqueda automática del primer día con lugar, horarios libres agrupados por
// franja (Mañana/Tarde/Noche), atajo "Primer turno libre" y barra resumen fija
// abajo con Continuar/Anterior. Toda la lógica pura vive en
// lib/domain/reservas-calendario.ts.

"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  crearReserva,
  obtenerDisponibilidad,
  type ReservaActionResult,
} from "@/features/reservas/actions/reservas";
import { sumarDias } from "@/lib/domain/agenda";
import { formatARS, formatFecha } from "@/lib/domain/formato";
import type { Horarios } from "@/lib/domain/horarios";
import {
  mensajeSinHorariosReserva,
  motivoSinHorariosReserva,
  type ConfigReservasRubro,
  type PasoReserva,
} from "@/lib/domain/reservas";
import {
  agruparHorariosPorFranja,
  armarSemanaVisible,
  esDiaConsultable,
  estadoDiaReserva,
  etiquetaDiaCorta,
  etiquetaMesVisible,
  horasLibresDe,
  inicioVentanaReserva,
  partesDiaCorto,
  primerDiaConHorarioLibre,
  puedeAvanzarSemana,
  puedeRetrocederSemana,
  semanasDeBusqueda,
  type EstadoDiaReserva,
} from "@/lib/domain/reservas-calendario";
import { Input } from "@/lib/ui/input";
import { cn } from "@/lib/ui/utils";
import { TurnstileWidget } from "./TurnstileWidget";

export interface ServicioWizard {
  id: string;
  nombre: string;
  duracion_min: number | null;
  precio: number;
}

export interface ProfesionalWizard {
  id: string;
  nombre: string;
  foto_url: string | null;
}

type HorariosDia = Array<{ hora: string; libre: boolean }>;

const CLASE_OPCION =
  "flex w-full cursor-pointer items-center justify-between gap-3 rounded-2xl border bg-white px-4 py-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2";
const CLASE_BOTON_MARCA =
  "flex min-h-11 w-full cursor-pointer items-center justify-center rounded-full bg-[var(--marca)] px-4 text-sm font-semibold text-[var(--texto-marca)] no-underline transition-opacity hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";
const CLASE_BOTON_SEC =
  "flex min-h-11 cursor-pointer items-center justify-center rounded-full border border-black/10 bg-white px-4 text-sm font-medium text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-50";

export function ReservarWizard({
  slug,
  servicios,
  profesionales,
  config,
  horarios,
  fechaMin,
  fechaMax,
  turnstileSiteKey = null,
}: {
  slug: string;
  servicios: ServicioWizard[];
  profesionales: ProfesionalWizard[];
  config: ConfigReservasRubro;
  horarios: Horarios | null;
  fechaMin: string;
  fechaMax: string;
  /** Site key de Cloudflare Turnstile; null = modo desactivado (sin widget). */
  turnstileSiteKey?: string | null;
}) {
  const router = useRouter();

  const pasos = useMemo(
    () =>
      config.pasos.filter(
        (paso) =>
          paso !== "profesional" ||
          (config.pideProfesional && profesionales.length > 0),
      ),
    [config, profesionales],
  );

  const [paso, setPaso] = useState<PasoReserva>(pasos[0] ?? "datos");
  const [servicioId, setServicioId] = useState("");
  const [profesionalId, setProfesionalId] = useState("");
  const [fecha, setFecha] = useState("");
  const [hora, setHora] = useState("");
  const [nombre, setNombre] = useState("");
  const [telefono, setTelefono] = useState("");
  const [honeypot, setHoneypot] = useState("");
  // Turnstile (Ronda 12): activo solo si la página pasó una site key.
  const turnstileActivo = Boolean(turnstileSiteKey);
  const [turnstileToken, setTurnstileToken] = useState("");
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [turnstileError, setTurnstileError] = useState(false);

  const [inicioVentana, setInicioVentana] = useState(fechaMin);
  const [disponibilidad, setDisponibilidad] = useState<
    Record<string, HorariosDia>
  >({});
  const [erroresDisponibilidad, setErroresDisponibilidad] = useState<
    Record<string, string>
  >({});
  const [buscandoDia, setBuscandoDia] = useState(false);
  const [primerTurnoLibre, setPrimerTurnoLibre] = useState<{
    fecha: string;
    hora: string;
  } | null>(null);
  const [refrescar, setRefrescar] = useState(0);

  const dispRef = useRef<Record<string, HorariosDia>>({});
  const erroresRef = useRef<Record<string, string>>({});
  const enCursoRef = useRef<Set<string>>(new Set());
  const generacionRef = useRef(0);
  const contextoRef = useRef("");
  const fechaRef = useRef("");
  const [contextoIniciado, setContextoIniciado] = useState("");

  useEffect(() => {
    fechaRef.current = fecha;
  }, [fecha]);

  const [resultado, formAction, enviando] = useActionState(crearReserva, {
    ok: false,
  } as ReservaActionResult);

  const servicio = servicios.find((s) => s.id === servicioId) ?? null;
  const profesionalElegido =
    profesionales.find((p) => p.id === profesionalId) ?? null;

  const consultarFechas = useCallback(
    async (fechas: string[], gen: number) => {
      const pendientes = fechas.filter(
        (dia) =>
          !(dia in dispRef.current) && !enCursoRef.current.has(`${gen}:${dia}`),
      );
      if (pendientes.length === 0) return;
      for (const dia of pendientes) {
        enCursoRef.current.add(`${gen}:${dia}`);
      }
      const resultados = await Promise.all(
        pendientes.map(async (dia) => {
          try {
            const respuesta = await obtenerDisponibilidad({
              slug,
              servicio_id: servicioId,
              fecha: dia,
              profesional_id: profesionalId || undefined,
            });
            return {
              fecha: dia,
              horarios: respuesta.ok ? (respuesta.horarios ?? []) : [],
              error: respuesta.ok
                ? null
                : (respuesta.error ??
                  "No se pudo consultar la disponibilidad."),
            };
          } catch {
            return {
              fecha: dia,
              horarios: [] as HorariosDia,
              error: "No se pudo consultar la disponibilidad. Probá de nuevo.",
            };
          } finally {
            enCursoRef.current.delete(`${gen}:${dia}`);
          }
        }),
      );
      if (gen !== generacionRef.current) return;
      for (const item of resultados) {
        dispRef.current[item.fecha] = item.horarios;
        if (item.error) {
          erroresRef.current[item.fecha] = item.error;
        } else {
          delete erroresRef.current[item.fecha];
        }
      }
      setDisponibilidad({ ...dispRef.current });
      setErroresDisponibilidad({ ...erroresRef.current });
    },
    [slug, servicioId, profesionalId],
  );

  // Al entrar al paso "Día y hora" (o si cambió servicio/profesional):
  // resetear y buscar el primer día con horarios libres, semana por semana,
  // hasta 30 días (máximo 5 semanas). La generación invalida respuestas viejas.
  useEffect(() => {
    if (paso !== "dia_hora" || !servicioId) return;
    const clave = `${servicioId}|${profesionalId}`;
    if (contextoRef.current === clave) return;
    contextoRef.current = clave;
    setContextoIniciado(clave);
    generacionRef.current += 1;
    const gen = generacionRef.current;
    dispRef.current = {};
    erroresRef.current = {};
    enCursoRef.current.clear();
    setDisponibilidad({});
    setErroresDisponibilidad({});
    setFecha("");
    setHora("");
    setPrimerTurnoLibre(null);
    setInicioVentana(fechaMin);
    setBuscandoDia(true);

    void (async () => {
      const semanas = semanasDeBusqueda(fechaMin, fechaMax, 5);
      for (const inicio of semanas) {
        if (gen !== generacionRef.current) return;
        const dias = armarSemanaVisible(inicio);
        const elegibles = dias.filter((dia) =>
          esDiaConsultable(dia, fechaMin, fechaMax, horarios),
        );
        await consultarFechas(elegibles, gen);
        if (gen !== generacionRef.current) return;
        const encontrado = primerDiaConHorarioLibre({
          fechas: dias,
          disponibilidadPorFecha: dispRef.current,
          hoy: fechaMin,
          fechaMax,
          horarios,
        });
        if (encontrado) {
          setPrimerTurnoLibre(encontrado);
          setInicioVentana(inicioVentanaReserva(encontrado.fecha, fechaMin));
          setFecha(encontrado.fecha);
          setHora("");
          setBuscandoDia(false);
          return;
        }
      }
      if (gen !== generacionRef.current) return;
      setBuscandoDia(false);
      setFecha("");
      setHora("");
    })();
  }, [
    paso,
    servicioId,
    profesionalId,
    fechaMin,
    fechaMax,
    horarios,
    consultarFechas,
  ]);

  // Consulta en paralelo SOLO los días visibles de la semana actual (los que
  // aún no están en caché para este servicio/profesional).
  useEffect(() => {
    if (paso !== "dia_hora" || !servicioId) return;
    const dias = armarSemanaVisible(inicioVentana);
    const gen = generacionRef.current;
    const faltantes = dias.filter(
      (dia) =>
        esDiaConsultable(dia, fechaMin, fechaMax, horarios) &&
        !(dia in dispRef.current) &&
        !enCursoRef.current.has(`${gen}:${dia}`),
    );
    if (faltantes.length === 0) return;
    void consultarFechas(faltantes, gen);
  }, [
    paso,
    inicioVentana,
    servicioId,
    profesionalId,
    fechaMin,
    fechaMax,
    horarios,
    refrescar,
    consultarFechas,
  ]);

  // Redirección al link "Tu turno" tras crear la reserva. Cada resultado de la
  // action se procesa una sola vez (aunque router cambie de identidad).
  const resultadoManejado = useRef<ReservaActionResult | null>(null);
  useEffect(() => {
    if (resultadoManejado.current === resultado) return;
    resultadoManejado.current = resultado;
    if (resultado.ok && resultado.token) {
      router.push(`/${slug}/turno/${resultado.token}`);
    } else if (resultado.motivo === "ocupado") {
      // Se ocupó entre la consulta y el envío: invalidar ese día y volver.
      const diaActual = fechaRef.current;
      if (diaActual) {
        delete dispRef.current[diaActual];
        setDisponibilidad({ ...dispRef.current });
      }
      setHora("");
      setPaso("dia_hora");
      setRefrescar((valor) => valor + 1);
    } else if (resultado.motivo === "verificacion") {
      // Token de Turnstile ausente, vencido o rechazado: challenge nuevo.
      setTurnstileToken("");
      setTurnstileError(false);
      setTurnstileReset((valor) => valor + 1);
    }
  }, [resultado, router, slug]);

  const indice = pasos.indexOf(paso);
  const esPrimero = indice <= 0;
  const esUltimo = indice === pasos.length - 1;

  const diasSemana = useMemo(
    () => armarSemanaVisible(inicioVentana),
    [inicioVentana],
  );
  // Las ventanas arrancan en hoy o después; se filtra por seguridad para que
  // nunca se muestre un día "pasado" en la tira.
  const diasVista = diasSemana.filter((dia) => dia >= fechaMin);
  const puedeAnterior = puedeRetrocederSemana(inicioVentana, fechaMin);
  const puedeSiguiente = puedeAvanzarSemana(inicioVentana, fechaMax);

  function irSiguiente() {
    const siguiente = pasos[indice + 1];
    if (siguiente) setPaso(siguiente);
  }

  function irAnterior() {
    const anterior = pasos[indice - 1];
    if (anterior) setPaso(anterior);
  }

  function cambiarSemana(delta: number) {
    if (delta < 0 && !puedeAnterior) return;
    if (delta > 0 && !puedeSiguiente) return;
    setInicioVentana(sumarDias(inicioVentana, delta * 7));
  }

  function usarPrimerTurnoLibre() {
    if (!primerTurnoLibre) return;
    setInicioVentana(inicioVentanaReserva(primerTurnoLibre.fecha, fechaMin));
    setFecha(primerTurnoLibre.fecha);
    setHora(primerTurnoLibre.hora);
  }

  function seleccionarDia(dia: string, estado: EstadoDiaReserva) {
    if (estado.estado !== "habilitado") return;
    setFecha(dia);
    setHora("");
  }

  const disponibleDia = fecha ? disponibilidad[fecha] : undefined;
  const errorDia = fecha ? erroresDisponibilidad[fecha] : undefined;
  const gruposHorarios = agruparHorariosPorFranja(horasLibresDe(disponibleDia));
  const contextoActual = `${servicioId}|${profesionalId}`;
  const diaHoraIniciado = contextoIniciado === contextoActual;
  const cargandoInicial =
    paso === "dia_hora" && !fecha && (buscandoDia || !diaHoraIniciado);
  const sinLugar =
    diaHoraIniciado && !buscandoDia && !fecha && !primerTurnoLibre;

  const puedeContinuar =
    paso === "servicio"
      ? servicioId !== ""
      : paso === "profesional"
        ? config.permiteMeDaIgual || profesionalId !== ""
        : true;

  const resumenDiaHora = fecha
    ? hora
      ? `${etiquetaDiaCorta(fecha)} a las ${hora}`
      : `${etiquetaDiaCorta(fecha)} · Elegí un horario`
    : "Elegí un horario";

  return (
    <div className={cn("w-full max-w-md", paso === "dia_hora" && "pb-40")}>
      <div className="mb-3 flex items-center justify-between text-xs text-neutral-500">
        <span>
          Paso {Math.min(indice + 1, pasos.length)} de {pasos.length}
        </span>
        <span>{servicio ? servicio.nombre : config.etiquetaServicio}</span>
      </div>

      <div className="space-y-3">
        {paso === "servicio" && (
          <section aria-labelledby="reserva-servicio-titulo">
            <h2
              id="reserva-servicio-titulo"
              className="m-0 mb-3 text-base font-semibold"
            >
              {config.etiquetaServicio}
            </h2>
            <div className="flex flex-col gap-2">
              {servicios.map((item) => {
                const activo = servicioId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => {
                      setServicioId(item.id);
                      setHora("");
                    }}
                    className={cn(
                      CLASE_OPCION,
                      activo
                        ? "border-[var(--marca)] bg-[var(--marca-clara)]"
                        : "border-black/10",
                    )}
                  >
                    <span className="font-medium">{item.nombre}</span>
                    <span className="shrink-0 text-xs text-neutral-500">
                      {item.duracion_min ?? 60} min
                      {item.precio > 0 ? ` · ${formatARS(item.precio)}` : ""}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {paso === "profesional" && (
          <section aria-labelledby="reserva-profesional-titulo">
            <h2
              id="reserva-profesional-titulo"
              className="m-0 mb-3 text-base font-semibold"
            >
              ¿Con quién querés atenderte?
            </h2>
            <div className="flex flex-col gap-2">
              {config.permiteMeDaIgual && (
                <button
                  type="button"
                  aria-pressed={profesionalId === ""}
                  onClick={() => {
                    setProfesionalId("");
                    setHora("");
                  }}
                  className={cn(
                    CLASE_OPCION,
                    profesionalId === ""
                      ? "border-[var(--marca)] bg-[var(--marca-clara)]"
                      : "border-black/10",
                  )}
                >
                  <span className="font-medium">Me da igual</span>
                  <span className="shrink-0 text-xs text-neutral-500">
                    Te asignamos el próximo disponible
                  </span>
                </button>
              )}
              {profesionales.map((item) => {
                const activo = profesionalId === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    aria-pressed={activo}
                    onClick={() => {
                      setProfesionalId(item.id);
                      setHora("");
                    }}
                    className={cn(
                      CLASE_OPCION,
                      activo
                        ? "border-[var(--marca)] bg-[var(--marca-clara)]"
                        : "border-black/10",
                    )}
                  >
                    <span className="font-medium">{item.nombre}</span>
                  </button>
                );
              })}
            </div>
          </section>
        )}

        {paso === "dia_hora" && (
          <section aria-labelledby="reserva-dia-hora-titulo">
            <h2
              id="reserva-dia-hora-titulo"
              className="m-0 mb-3 text-base font-semibold"
            >
              Día y hora
            </h2>

            {primerTurnoLibre && (
              <button
                type="button"
                onClick={usarPrimerTurnoLibre}
                className="mb-3 flex min-h-11 w-full cursor-pointer items-center justify-center rounded-xl border border-[var(--marca)] bg-[var(--marca-clara)] px-3 text-sm font-semibold text-neutral-900 transition-colors hover:opacity-90 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none"
              >
                Primer turno libre: {etiquetaDiaCorta(primerTurnoLibre.fecha)} a
                las {primerTurnoLibre.hora}
              </button>
            )}

            <div className="mb-1 text-xs font-semibold uppercase tracking-wider text-neutral-500">
              {etiquetaMesVisible(diasVista)}
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => cambiarSemana(-1)}
                disabled={!puedeAnterior}
                aria-label="Semana anterior"
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-black/10 bg-white text-base text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                ←
              </button>
              <div className="min-w-0 flex-1 overflow-x-auto">
                <div className="grid w-full grid-cols-7 gap-1">
                  {diasVista.map((dia) => {
                    const estado = estadoDiaReserva({
                      fecha: dia,
                      hoy: fechaMin,
                      fechaMax,
                      horarios,
                      disponibilidad: disponibilidad[dia],
                    });
                    if (estado.estado === "cargando") {
                      return (
                        <div
                          key={dia}
                          role="status"
                          aria-label="Cargando día"
                          className="h-16 animate-pulse rounded-xl border border-black/5 bg-neutral-100"
                        />
                      );
                    }
                    const { diaSemana, numeroDia } = partesDiaCorto(dia);
                    const seleccionado = fecha === dia;
                    const habilitado = estado.estado === "habilitado";
                    const etiquetaMotivo = habilitado ? "" : estado.etiqueta;
                    const textoAccesible = `${etiquetaDiaCorta(dia)}, ${
                      habilitado
                        ? seleccionado
                          ? "seleccionado"
                          : "disponible"
                        : etiquetaMotivo
                    }`;
                    return (
                      <button
                        key={dia}
                        type="button"
                        disabled={!habilitado}
                        aria-disabled={!habilitado}
                        aria-pressed={seleccionado}
                        aria-label={textoAccesible}
                        title={textoAccesible}
                        onClick={() => seleccionarDia(dia, estado)}
                        className={cn(
                          "flex min-h-16 min-w-0 flex-col items-center justify-center gap-0.5 rounded-xl border px-0.5 py-1 text-center transition-colors focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none",
                          seleccionado
                            ? "border-[var(--marca)] bg-[var(--marca)] text-[var(--texto-marca)]"
                            : habilitado
                              ? "border-black/10 bg-white text-neutral-800 hover:border-[var(--marca)]"
                              : "cursor-not-allowed border-black/5 bg-neutral-100 text-neutral-400",
                        )}
                      >
                        <span className="text-[9px] font-medium uppercase tracking-wide">
                          {diaSemana}
                        </span>
                        <span className="text-sm leading-none font-bold">
                          {numeroDia}
                        </span>
                        {etiquetaMotivo && (
                          <span className="w-full truncate text-center text-[8px] leading-tight">
                            {etiquetaMotivo}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
              <button
                type="button"
                onClick={() => cambiarSemana(1)}
                disabled={!puedeSiguiente}
                aria-label="Semana siguiente"
                className="flex size-11 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-black/10 bg-white text-base text-neutral-700 transition-colors hover:bg-neutral-50 focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
              >
                →
              </button>
            </div>

            <div className="mt-4">
              {sinLugar ? (
                <p
                  role="status"
                  className="m-0 rounded-xl border border-dashed border-black/10 bg-neutral-50 px-4 py-4 text-center text-sm text-neutral-600"
                >
                  Por ahora no hay horarios disponibles. Probá más adelante o
                  consultá directo con el local.
                </p>
              ) : cargandoInicial ? (
                <p
                  className="m-0 text-center text-sm text-neutral-500"
                  aria-live="polite"
                >
                  Buscando horarios libres…
                </p>
              ) : fecha ? (
                <>
                  <h3 className="m-0 mb-2 text-sm font-semibold">
                    Horarios disponibles
                  </h3>
                  {errorDia && (
                    <p role="alert" className="m-0 text-sm text-red-600">
                      {errorDia}
                    </p>
                  )}
                  {!errorDia && disponibleDia === undefined && (
                    <p
                      className="m-0 text-sm text-neutral-500"
                      aria-live="polite"
                    >
                      Buscando horarios libres…
                    </p>
                  )}
                  {!errorDia &&
                    disponibleDia !== undefined &&
                    gruposHorarios.length === 0 && (
                      <p className="m-0 text-sm text-neutral-500">
                        {mensajeSinHorariosReserva(
                          motivoSinHorariosReserva(fecha, horarios, new Date()),
                        )}
                      </p>
                    )}
                  {!errorDia && gruposHorarios.length > 0 && (
                    <div className="space-y-4">
                      {gruposHorarios.map((grupo) => (
                        <div key={grupo.franja}>
                          <h4 className="m-0 mb-2 text-xs font-semibold uppercase tracking-wider text-neutral-500">
                            {grupo.etiqueta}
                          </h4>
                          <div className="grid grid-cols-3 gap-2">
                            {grupo.horas.map((horaOpcion) => {
                              const activa = hora === horaOpcion;
                              return (
                                <button
                                  key={horaOpcion}
                                  type="button"
                                  aria-pressed={activa}
                                  aria-disabled={false}
                                  aria-label={`${horaOpcion} hs`}
                                  onClick={() => setHora(horaOpcion)}
                                  className={cn(
                                    "min-h-11 cursor-pointer rounded-xl border text-sm font-semibold transition-colors focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none",
                                    activa
                                      ? "border-[var(--marca)] bg-[var(--marca)] text-[var(--texto-marca)]"
                                      : "border-black/10 bg-white hover:border-[var(--marca)]",
                                  )}
                                >
                                  {horaOpcion}
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </>
              ) : null}
            </div>

            {resultado.error && resultado.motivo === "ocupado" && (
              <p role="alert" className="m-0 mt-3 text-sm text-red-600">
                {resultado.error}
              </p>
            )}
          </section>
        )}

        {paso === "datos" && (
          <section aria-labelledby="reserva-datos-titulo">
            <h2
              id="reserva-datos-titulo"
              className="m-0 mb-3 text-base font-semibold"
            >
              Tus datos
            </h2>
            <div className="mb-3 rounded-2xl border border-black/5 bg-white px-4 py-3 text-sm">
              <p className="m-0 font-medium">{servicio?.nombre}</p>
              <p className="m-0 mt-1 text-neutral-600">
                {formatFecha(fecha)} a las {hora}hs
                {profesionalElegido ? ` · ${profesionalElegido.nombre}` : ""}
              </p>
            </div>
            <form action={formAction} className="flex flex-col gap-3">
              <input type="hidden" name="slug" value={slug} />
              <input type="hidden" name="servicio_id" value={servicioId} />
              <input type="hidden" name="fecha" value={fecha} />
              <input type="hidden" name="hora" value={hora} />
              <input
                type="hidden"
                name="profesional_id"
                value={profesionalId}
              />
              {turnstileActivo && (
                <input
                  type="hidden"
                  name="turnstile_token"
                  value={turnstileToken}
                />
              )}
              <div className="sr-only" aria-hidden="true">
                <label htmlFor="reserva-website">No completar</label>
                <input
                  id="reserva-website"
                  name="website"
                  tabIndex={-1}
                  autoComplete="off"
                  value={honeypot}
                  onChange={(e) => setHoneypot(e.target.value)}
                />
              </div>

              <div>
                <label
                  htmlFor="reserva-nombre"
                  className="mb-1 block text-xs font-medium text-neutral-500"
                >
                  Nombre y apellido
                </label>
                <Input
                  id="reserva-nombre"
                  name="cliente_nombre"
                  required
                  autoComplete="name"
                  value={nombre}
                  onChange={(e) => setNombre(e.target.value)}
                  className="min-h-11 rounded-xl"
                />
              </div>
              <div>
                <label
                  htmlFor="reserva-telefono"
                  className="mb-1 block text-xs font-medium text-neutral-500"
                >
                  Teléfono
                </label>
                <Input
                  id="reserva-telefono"
                  name="telefono"
                  required
                  type="tel"
                  inputMode="tel"
                  autoComplete="tel"
                  placeholder="3815123456"
                  value={telefono}
                  onChange={(e) => setTelefono(e.target.value)}
                  aria-describedby="reserva-telefono-ayuda"
                  className="min-h-11 rounded-xl"
                />
                <p
                  id="reserva-telefono-ayuda"
                  className="m-0 mt-1 text-xs text-neutral-500"
                >
                  Sin 0 ni 15, ej: 3815123456
                </p>
              </div>

              {turnstileActivo && (
                <div className="flex flex-col items-center gap-1">
                  {turnstileError ? (
                    <p
                      role="alert"
                      className="m-0 text-center text-xs text-red-600"
                    >
                      No se pudo cargar la verificación anti-robot. Desactivá el
                      bloqueador de anuncios y recargá la página.
                    </p>
                  ) : (
                    <TurnstileWidget
                      key={turnstileReset}
                      siteKey={turnstileSiteKey as string}
                      onToken={(token) => setTurnstileToken(token)}
                      onExpire={() => {
                        setTurnstileToken("");
                        setTurnstileReset((valor) => valor + 1);
                      }}
                      onError={() => {
                        setTurnstileToken("");
                        setTurnstileError(true);
                      }}
                    />
                  )}
                </div>
              )}

              {resultado.error && resultado.motivo !== "ocupado" && (
                <p role="alert" className="m-0 text-sm text-red-600">
                  {resultado.error}
                </p>
              )}

              <button
                type="submit"
                disabled={
                  enviando ||
                  (turnstileActivo && (!turnstileToken || turnstileError))
                }
                className={CLASE_BOTON_MARCA}
              >
                {enviando ? "Reservando…" : "Confirmar reserva"}
              </button>
            </form>
          </section>
        )}
      </div>

      {paso !== "dia_hora" && !esUltimo && (
        <div className="mt-4 flex gap-2">
          {!esPrimero && (
            <button
              type="button"
              onClick={irAnterior}
              className={cn(CLASE_BOTON_SEC, "px-5")}
            >
              Volver
            </button>
          )}
          <button
            type="button"
            onClick={irSiguiente}
            disabled={!puedeContinuar}
            className={CLASE_BOTON_MARCA}
          >
            Continuar
          </button>
        </div>
      )}
      {paso !== "dia_hora" && esUltimo && !esPrimero && (
        <div className="mt-4">
          <button
            type="button"
            onClick={irAnterior}
            disabled={enviando}
            className={cn(CLASE_BOTON_SEC, "w-full")}
          >
            Volver
          </button>
        </div>
      )}

      {paso === "dia_hora" && (
        <div className="fixed inset-x-0 bottom-0 z-20 border-t border-black/10 bg-white/95 px-4 py-3 shadow-[0_-4px_16px_rgba(0,0,0,0.08)] backdrop-blur">
          <div className="mx-auto flex w-full max-w-md flex-col gap-2">
            <div className="min-w-0 text-sm">
              <p className="m-0 truncate font-semibold">
                {servicio ? servicio.nombre : config.etiquetaServicio}
                {servicio ? ` · ${formatARS(servicio.precio)}` : ""}
              </p>
              <p className="m-0 mt-0.5 truncate text-xs text-neutral-500">
                {resumenDiaHora}
              </p>
            </div>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={irAnterior}
                className={cn(CLASE_BOTON_SEC, "px-5")}
              >
                Anterior
              </button>
              <button
                type="button"
                onClick={irSiguiente}
                disabled={!fecha || !hora}
                className={CLASE_BOTON_MARCA}
              >
                Continuar
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
