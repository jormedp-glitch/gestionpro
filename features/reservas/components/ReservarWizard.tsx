// features/reservas/components/ReservarWizard.tsx
//
// Wizard público de reservas (Ronda 10, mobile-first). Un solo componente
// genérico para peluquería y profe: los pasos y textos salen de
// ConfigReservasRubro. Estilo visual del portal de turno (variables --marca).
// La disponibilidad se consulta por Server Action (solo horarios libres/
// ocupados); la reserva final llama a crearReserva y redirige a "Tu turno".

"use client";

import { useEffect, useMemo, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  crearReserva,
  obtenerDisponibilidad,
  type DisponibilidadActionResult,
  type ReservaActionResult,
} from "@/features/reservas/actions/reservas";
import { formatARS, formatFecha } from "@/lib/domain/formato";
import type { Horarios } from "@/lib/domain/horarios";
import {
  mensajeSinHorariosReserva,
  motivoSinHorariosReserva,
  type ConfigReservasRubro,
  type PasoReserva,
} from "@/lib/domain/reservas";
import { Input } from "@/lib/ui/input";
import { cn } from "@/lib/ui/utils";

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
}: {
  slug: string;
  servicios: ServicioWizard[];
  profesionales: ProfesionalWizard[];
  config: ConfigReservasRubro;
  horarios: Horarios | null;
  fechaMin: string;
  fechaMax: string;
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

  const [slots, setSlots] = useState<Array<{ hora: string; libre: boolean }>>(
    [],
  );
  const [cargandoSlots, setCargandoSlots] = useState(false);
  const [errorSlots, setErrorSlots] = useState<string | null>(null);
  const [refrescarSlots, setRefrescarSlots] = useState(0);

  const [resultado, formAction, enviando] = useActionState(crearReserva, {
    ok: false,
  } as ReservaActionResult);

  const servicio = servicios.find((s) => s.id === servicioId) ?? null;
  const profesionalElegido =
    profesionales.find((p) => p.id === profesionalId) ?? null;

  // Redirección al link "Tu turno" tras crear la reserva.
  useEffect(() => {
    if (resultado.ok && resultado.token) {
      router.push(`/${slug}/turno/${resultado.token}`);
    } else if (resultado.motivo === "ocupado") {
      // El horario se ocupó entre la consulta y el envío: volver a horarios y
      // recargar la disponibilidad.
      setHora("");
      setPaso("hora");
      setRefrescarSlots((valor) => valor + 1);
    }
  }, [resultado, router, slug]);

  // Disponibilidad del día elegido (solo al entrar al paso "hora").
  useEffect(() => {
    if (paso !== "hora" || !fecha || !servicioId) return;
    let vigente = true;
    setCargandoSlots(true);
    setErrorSlots(null);
    void obtenerDisponibilidad({
      slug,
      servicio_id: servicioId,
      fecha,
      profesional_id: profesionalId || undefined,
    }).then((respuesta: DisponibilidadActionResult) => {
      if (!vigente) return;
      setCargandoSlots(false);
      if (!respuesta.ok) {
        setSlots([]);
        setErrorSlots(
          respuesta.error ?? "No se pudo consultar la disponibilidad.",
        );
        return;
      }
      setSlots(respuesta.horarios ?? []);
    });
    return () => {
      vigente = false;
    };
  }, [paso, slug, servicioId, fecha, profesionalId, refrescarSlots]);

  const indice = pasos.indexOf(paso);
  const esPrimero = indice <= 0;
  const esUltimo = indice === pasos.length - 1;
  const sinHorarios =
    paso === "hora" && !cargandoSlots && !errorSlots && slots.length === 0;
  const mensajeVacio = sinHorarios
    ? mensajeSinHorariosReserva(
        motivoSinHorariosReserva(fecha, horarios, new Date()),
      )
    : null;

  function irSiguiente() {
    const siguiente = pasos[indice + 1];
    if (siguiente) setPaso(siguiente);
  }

  function irAnterior() {
    const anterior = pasos[indice - 1];
    if (anterior) setPaso(anterior);
  }

  const puedeContinuar =
    paso === "servicio"
      ? servicioId !== ""
      : paso === "profesional"
        ? config.permiteMeDaIgual || profesionalId !== ""
        : paso === "fecha"
          ? fecha !== ""
          : paso === "hora"
            ? hora !== ""
            : true;

  return (
    <div className="w-full max-w-md">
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

        {paso === "fecha" && (
          <section aria-labelledby="reserva-fecha-titulo">
            <h2
              id="reserva-fecha-titulo"
              className="m-0 mb-3 text-base font-semibold"
            >
              ¿Qué día?
            </h2>
            <label
              htmlFor="reserva-fecha"
              className="mb-1 block text-xs font-medium text-neutral-500"
            >
              Fecha
            </label>
            <Input
              id="reserva-fecha"
              type="date"
              value={fecha}
              min={fechaMin}
              max={fechaMax}
              onChange={(e) => {
                setFecha(e.target.value);
                setHora("");
              }}
              className="min-h-11 rounded-xl"
            />
            <p className="m-0 mt-2 text-xs text-neutral-500">
              Podés reservar desde hoy hasta dentro de 30 días, con al menos 2
              horas de anticipación.
            </p>
          </section>
        )}

        {paso === "hora" && (
          <section aria-labelledby="reserva-hora-titulo">
            <h2
              id="reserva-hora-titulo"
              className="m-0 mb-1 text-base font-semibold"
            >
              ¿A qué hora?
            </h2>
            <p className="m-0 mb-3 text-xs text-neutral-500">
              {formatFecha(fecha)} · {servicio?.nombre ?? ""}
              {profesionalElegido ? ` · ${profesionalElegido.nombre}` : ""}
            </p>
            {cargandoSlots && (
              <p className="m-0 text-sm text-neutral-500" aria-live="polite">
                Buscando horarios libres…
              </p>
            )}
            {!cargandoSlots && errorSlots && (
              <p role="alert" className="m-0 text-sm text-red-600">
                {errorSlots}
              </p>
            )}
            {mensajeVacio && (
              <p className="m-0 text-sm text-neutral-500">{mensajeVacio}</p>
            )}
            {!cargandoSlots && !errorSlots && slots.length > 0 && (
              <div className="grid grid-cols-3 gap-2">
                {slots.map((slot) => {
                  const activo = hora === slot.hora;
                  return (
                    <button
                      key={slot.hora}
                      type="button"
                      disabled={!slot.libre}
                      aria-pressed={activo}
                      aria-label={`${slot.hora} hs ${slot.libre ? "disponible" : "ocupado"}`}
                      onClick={() => setHora(slot.hora)}
                      className={cn(
                        "min-h-11 cursor-pointer rounded-xl border text-sm font-medium transition-colors focus-visible:ring-2 focus-visible:ring-[var(--marca)] focus-visible:ring-offset-2 focus-visible:outline-none",
                        !slot.libre &&
                          "cursor-not-allowed border-black/5 bg-neutral-100 text-neutral-400 line-through",
                        slot.libre &&
                          activo &&
                          "border-[var(--marca)] bg-[var(--marca)] text-[var(--texto-marca)]",
                        slot.libre &&
                          !activo &&
                          "border-black/10 bg-white hover:border-[var(--marca)]",
                      )}
                    >
                      {slot.hora}
                    </button>
                  );
                })}
              </div>
            )}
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

              {resultado.error && resultado.motivo !== "ocupado" && (
                <p role="alert" className="m-0 text-sm text-red-600">
                  {resultado.error}
                </p>
              )}

              <button
                type="submit"
                disabled={enviando}
                className={CLASE_BOTON_MARCA}
              >
                {enviando ? "Reservando…" : "Confirmar reserva"}
              </button>
            </form>
          </section>
        )}
      </div>

      {!esUltimo && (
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
      {esUltimo && !esPrimero && (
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
    </div>
  );
}
