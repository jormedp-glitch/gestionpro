// features/turnos/components/NuevoTurnoModal.tsx
//
// Modal de alta/edición de turno (client component). El formulario envía los
// datos a las Server Actions `crearTurno`/`actualizarTurno` (R9).
//
// Paso A (Agenda):
// - Cliente: buscador con lista filtrada; `cliente_id` se guarda y completa
//   nombre/teléfono. "+ Cliente nuevo" permite crear el cliente desde el
//   mismo formulario (la action inserta en `clientes` y vincula el turno).
// - Servicio: lista de botones del catálogo (peluquería/taller). Para profesor
//   no hay catálogo: se usa `negocios.disciplina` (o "Clase") como valor
//   editable por defecto.
// - Hora: botones de franjas libres; las ocupadas se deshabilitan. Se mantiene
//   el aviso no bloqueante de superposición para series.
//
// #179: el aviso por WhatsApp es optativo y arranca según el rubro. #190: el
// mismo modal sirve para editar; con `turno` guarda con actualizarTurno.

"use client";

import { useEffect, useRef, useState, type MouseEvent } from "react";
import { useActionState } from "react";
import { actualizarTurno, crearTurno } from "@/features/turnos/actions/turnos";
import type { TurnoActionResult } from "@/features/turnos/actions/turnos";
import type { Turno } from "@/features/turnos/data/turnos";
import type { Servicio } from "@/features/servicios/data/servicios";
import {
  diaDeSemana,
  fechasHastaPorDias,
  fechasRecurrentes,
  fechasSemanalesPorDias,
  MAX_REPETICIONES,
} from "@/lib/domain/agenda";
import { ultimoDiaMes } from "@/lib/domain/caja";
import {
  dentroDeHorario,
  esDiaCerrado,
  horasDisponibles,
  type Horarios,
} from "@/lib/domain/horarios";
import {
  formatARS,
  formatHora,
  horaArgentina as horaArgentinaAhora,
  hoyArgentina as hoyArgentinaFecha,
} from "@/lib/domain/formato";
import { avisoTurnoPorDefecto } from "@/lib/domain/rubros";
import {
  ETIQUETAS_TIPO_TURNO,
  ICONO_TIPO_TURNO,
  TIPOS_TURNO,
  esTipoTurno,
  type TipoTurno,
} from "@/lib/domain/turnos";
import { mostrarSelectorProfesional } from "@/lib/domain/profesionales";
import { hayTurnoDisponible } from "@/lib/domain/puestos";
import { motivoTurnoNoCargable } from "@/lib/domain/motivos-turno";
import type { Profesional } from "@/features/profesionales/data/profesionales";
import type { Puesto } from "@/features/puestos/data/puestos";
import { Button } from "@/lib/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";
import { cn } from "@/lib/ui/utils";

interface FormularioTurno {
  clienteId: string;
  clienteNombre: string;
  telefono: string;
  servicio: string;
  servicioId: string;
  duracion: string;
  precio: string;
  fecha: string;
  hora: string;
  notas: string;
  lugar: string;
  /** Semanas a repetir (string: es un input numérico controlado; zod coerce). */
  repetir: string;
  avisar: boolean;
}

const DIAS_SEMANA = [
  { valor: 1, etiqueta: "L", nombre: "Lunes" },
  { valor: 2, etiqueta: "M", nombre: "Martes" },
  { valor: 3, etiqueta: "X", nombre: "Miércoles" },
  { valor: 4, etiqueta: "J", nombre: "Jueves" },
  { valor: 5, etiqueta: "V", nombre: "Viernes" },
  { valor: 6, etiqueta: "S", nombre: "Sábado" },
] as const;

/**
 * Convierte "HH:MM" o "HH:MM:SS" a minutos desde las 00:00; null si no es una
 * hora válida. La columna `turnos.hora` es `time`: Supabase la devuelve con
 * segundos, así que hay que aceptarlos o ninguna franja ocupada se detecta.
 */
function aMinutos(hora: string): number | null {
  const match = /^(\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?$/.exec(hora.trim());
  if (!match) return null;
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (h < 0 || h > 23 || m < 0 || m > 59) return null;
  return h * 60 + m;
}

export function NuevoTurnoModal({
  slug,
  rubro,
  fechaInicial,
  valoresIniciales,
  turno,
  turnosExistentes,
  profesionales,
  puestos,
  servicios,
  clientes,
  disciplina,
  horarios,
  esOwner = false,
  hoy = hoyArgentinaFecha(),
  ahora = horaArgentinaAhora(),
  onClose,
  onToast,
}: {
  slug: string;
  rubro: string;
  fechaInicial: string;
  /** Catálogo de servicios (peluquería/taller): botones con precio/duración. */
  servicios?: Servicio[];
  /** Clientes para el buscador del alta. */
  clientes?: Array<{ id: string; nombre: string; telefono: string | null }>;
  /** Disciplina del negocio: valor editable por defecto del servicio del profe. */
  disciplina?: string | null;
  /** Horarios de atención del negocio (Ronda 9). Sin config = default actual. */
  horarios?: Horarios | null;
  /** Solo el dueño puede forzar un turno fuera del horario configurado. */
  esOwner?: boolean;
  /**
   * Fecha de hoy en Argentina (YYYY-MM-DD) y hora actual (HH:MM). Habitualmente
   * las resuelve el caller; por defecto se calculan al abrir el modal. Se
   * inyectan para tests deterministas.
   */
  hoy?: string;
  ahora?: string;
  // Prefill opcional (#180): agendar desde una reparación trae cliente,
  // teléfono, servicio y notas ya armados desde el equipo.
  valoresIniciales?: Partial<{
    clienteId: string;
    clienteNombre: string;
    telefono: string;
    servicio: string;
    notas: string;
  }>;
  // Edición (#190): con el turno el modal arranca con sus datos y guarda con
  // actualizarTurno en vez de crear uno nuevo.
  turno?: Turno;
  // Turnos del negocio para franjas ocupadas y aviso de superposición.
  turnosExistentes?: Array<{
    id: string;
    fecha: string;
    hora: string;
    duracion?: number | null;
    estado?: string | null;
    profesional_id?: string | null;
    puesto_id?: string | null;
  }>;
  /** Equipo del negocio: selector de profesional (solo con 2+ activos). */
  profesionales?: Profesional[];
  /** Puestos físicos del negocio (Ronda 7); 0 puestos no cambia la agenda. */
  puestos?: Puesto[];
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  // Reglas de hooks: los dos useActionState se llaman siempre y el modo elige
  // cuál alimenta al form (el otro queda inerte, sin condicionar el orden).
  const [stateCrear, actionCrear, pendingCrear] = useActionState(crearTurno, {
    ok: false,
  } as TurnoActionResult);
  const [stateEditar, actionEditar, pendingEditar] = useActionState(
    actualizarTurno,
    { ok: false } as TurnoActionResult,
  );
  const editando = turno != null;
  const state = editando ? stateEditar : stateCrear;
  const formAction = editando ? actionEditar : actionCrear;
  const pending = editando ? pendingEditar : pendingCrear;

  // En el alta no se permiten fechas anteriores a hoy: si el caller abre el
  // modal en un día pasado (p. ej. navegando la agenda), arranca en hoy. Un
  // turno en edición conserva siempre su propia fecha.
  const fechaBase = fechaInicial && fechaInicial < hoy ? hoy : fechaInicial;

  const servicioPorDefecto =
    turno?.servicio ??
    valoresIniciales?.servicio ??
    (rubro === "profesor" ? disciplina?.trim() || "Clase" : "");

  const [form, setForm] = useState<FormularioTurno>({
    clienteId: turno?.cliente_id ?? valoresIniciales?.clienteId ?? "",
    clienteNombre:
      turno?.cliente_nombre ?? valoresIniciales?.clienteNombre ?? "",
    telefono: turno?.telefono ?? valoresIniciales?.telefono ?? "",
    servicio: servicioPorDefecto,
    servicioId: turno?.servicio_id ?? "",
    duracion: turno?.duracion != null ? String(turno.duracion) : "",
    precio: turno?.precio != null ? String(turno.precio) : "",
    fecha: turno?.fecha ?? fechaBase,
    hora: turno?.hora ? formatHora(turno.hora) : "",
    notas: turno?.notas ?? valoresIniciales?.notas ?? "",
    lugar: turno?.lugar ?? "",
    // Profesor: 4 semanas por defecto. Otros rubros: turno único.
    repetir: rubro === "profesor" ? "4" : "1",
    // Default por rubro: en servicio técnico el turno no se notifica.
    avisar: avisoTurnoPorDefecto(rubro),
  });
  const [busquedaCliente, setBusquedaCliente] = useState("");
  const [profesionalId, setProfesionalId] = useState(
    turno?.profesional_id ?? "",
  );
  const [modoSeries, setModoSeries] = useState<"semanas" | "fin_mes">(
    "semanas",
  );
  const [tipo, setTipo] = useState<TipoTurno>(() => {
    const valor = turno?.tipo;
    return valor && esTipoTurno(valor) ? valor : "turno";
  });
  const [dias, setDias] = useState<number[]>(() => {
    const dia = diaDeSemana(fechaBase);
    // Si la fecha cae domingo (o es inválida) arranca en lunes para no dejar
    // el formulario sin ningún día seleccionado.
    return dia !== null && dia >= 1 && dia <= 6 ? [dia] : [1];
  });

  const modoInicial: "lista" | "nuevo" =
    clientes && clientes.length > 0
      ? turno
        ? turno.cliente_id
          ? "lista"
          : "nuevo"
        : valoresIniciales?.clienteId
          ? "nuevo"
          : "lista"
      : "nuevo";
  const [modoCliente, setModoCliente] = useState<"lista" | "nuevo">(
    modoInicial,
  );
  const manejado = useRef(false);
  const forzarRef = useRef<HTMLInputElement>(null);

  const esTareaTaller = rubro === "servicio_tecnico" && tipo !== "turno";
  const profesionalesActivos = (profesionales ?? []).filter((p) => p.activo);
  const mostrarProfesional = mostrarSelectorProfesional(
    profesionalesActivos.length,
  );
  const serviciosDisponibles = Boolean(servicios && servicios.length > 0);
  const servicioSeleccionado = servicios?.find((s) => s.id === form.servicioId);
  // Puesto que exige el servicio elegido (Ronda 7). Sin puestos cargados o sin
  // tipo requerido se mantiene el comportamiento histórico.
  const puestosActivos = (puestos ?? []).filter((p) => p.activo);
  const tipoRequerido = servicioSeleccionado?.puesto_tipo ?? null;
  const clienteSeleccionado = form.clienteId !== "";
  const mostrarClienteSeleccionado =
    clienteSeleccionado && Boolean(clientes && clientes.length > 0);
  const clientesFiltrados = (clientes ?? []).filter((c) => {
    const q = busquedaCliente.trim().toLowerCase();
    if (q === "") return true;
    return (
      c.nombre.toLowerCase().includes(q) ||
      (c.telefono ?? "").includes(busquedaCliente.trim())
    );
  });

  const duracionSlot = Math.max(15, Number(form.duracion || 60));
  // Horas del día según los horarios configurados del negocio (Ronda 9). Sin
  // configuración devuelve la lista histórica 08:00-20:00. Se recalcula al
  // cambiar la fecha o el servicio (la duración del turno cuenta).
  const horas = horasDisponibles(horarios ?? null, form.fecha, duracionSlot);
  const diaCerrado = esDiaCerrado(horarios ?? null, form.fecha);
  // Disponibilidad por profesional (Ronda 5): sin profesionales configurados
  // cae al comportamiento histórico de choque global.
  const profesionalesParaAgenda = profesionalesActivos.map((p) => ({
    id: p.id,
  }));
  const slotsOcupados = new Set(
    horas.filter(
      (slot) =>
        !hayTurnoDisponible(
          { fecha: form.fecha, hora: slot, duracion: duracionSlot },
          turnosExistentes ?? [],
          profesionalesParaAgenda,
          profesionalId || null,
          puestosActivos,
          tipoRequerido,
          turno?.id,
        ),
    ),
  );

  // ¿El horario elegido cae fuera de la franja configurada? (Solo hay algo
  // que validar si el negocio cargó horarios; sin config nunca se rechaza.)
  const resultadoHorario =
    horarios && form.hora !== ""
      ? dentroDeHorario(horarios, form.fecha, form.hora, duracionSlot)
      : { ok: true };
  const conservaHorarioPropio =
    editando &&
    turno != null &&
    form.fecha === turno.fecha &&
    aMinutos(form.hora) === aMinutos(turno.hora) &&
    duracionSlot === Math.max(15, Number(turno.duracion ?? 60));

  /**
   * Si el horario está fuera de la franja y el usuario es dueño, pide
   * confirmación y reenvía con forzar=true. Un editor no puede forzar: el
   * servidor rechazará el envío con el error claro.
   */
  function prepararEnvio(e: MouseEvent<HTMLButtonElement>) {
    if (forzarRef.current) forzarRef.current.value = "";
    if (!horarios || !form.hora || conservaHorarioPropio) return;
    if (dentroDeHorario(horarios, form.fecha, form.hora, duracionSlot).ok) {
      return;
    }
    if (!esOwner) return;
    const confirmado = window.confirm(
      "Este horario está fuera del horario de atención. ¿Cargarlo igual?",
    );
    if (!confirmado) {
      e.preventDefault();
      return;
    }
    if (forzarRef.current) forzarRef.current.value = "true";
  }
  /**
   * En edición, la franja propia del turno nunca se bloquea: el usuario debe
   * poder guardar sin cambiar fecha/hora aunque ya haya pasado u otro turno
   * esté solapado.
   */
  function esFranjaPropia(hora: string): boolean {
    if (!editando || !turno || turno.fecha !== form.fecha) return false;
    const propia = aMinutos(turno.hora);
    const actual = aMinutos(hora);
    return propia !== null && actual !== null && propia === actual;
  }
  // Franjas de hoy que ya pasaron: solo aplican si la fecha elegida es hoy.
  const minutosAhora = aMinutos(ahora);
  const esFechaHoy = form.fecha === hoy;
  // Motivo corto si el horario elegido no se puede cargar ("No hay silla
  // libre", "Juan está ocupado", "Fuera de horario"). Reutiliza la lógica de
  // disponibilidad de puestos.ts/turnos.ts vía motivos-turno.ts.
  const motivoHora =
    form.hora === ""
      ? null
      : esFranjaPropia(form.hora) && resultadoHorario.ok
        ? null
        : motivoTurnoNoCargable({
            candidato: {
              fecha: form.fecha,
              hora: form.hora,
              duracion: duracionSlot,
            },
            existentes: turnosExistentes ?? [],
            profesionales: profesionalesActivos.map((p) => ({
              id: p.id,
              nombre: p.nombre,
            })),
            seleccionado: profesionalId || null,
            puestos: puestosActivos,
            tipoRequerido,
            excluirId: turno?.id,
            horarios: horarios ?? null,
            conservaHorarioPropio: conservaHorarioPropio && resultadoHorario.ok,
          });

  // Fechas de la serie. Profesor: días elegidos + semanas / fin de mes.
  // Otros rubros: turno puntual (sin repetición).
  const semanas = Math.min(
    Math.max(Number(form.repetir) || 4, 1),
    MAX_REPETICIONES,
  );
  const fechasSerie = editando
    ? [form.fecha]
    : rubro === "profesor" && dias.length > 0
      ? modoSeries === "fin_mes"
        ? fechasHastaPorDias(form.fecha, dias, ultimoDiaMes(form.fecha))
        : fechasSemanalesPorDias(form.fecha, dias, semanas)
      : fechasRecurrentes(form.fecha, rubro === "profesor" ? 1 : semanas);

  // Aviso no bloqueante (#190): ya hay otro turno a la misma fecha y hora.
  // En edición el turno se excluye a sí mismo para no alertar siempre.
  // Con recurrencia se comparan TODAS las fechas de la serie.
  const superpuesto = (turnosExistentes ?? []).some(
    (t) =>
      t.id !== turno?.id &&
      t.estado !== "cancelado" &&
      formatHora(t.hora) === formatHora(form.hora) &&
      (fechasSerie.length > 0
        ? fechasSerie.includes(t.fecha)
        : t.fecha === form.fecha),
  );

  // Sin teléfono no hay a quién avisar: el checkbox queda deshabilitado.
  const telefonoCargado = form.telefono.trim() !== "";
  const clienteValido =
    esTareaTaller || modoCliente === "nuevo" || clienteSeleccionado;
  const servicioValido = form.servicio.trim() !== "";
  const diasValido = editando || rubro !== "profesor" || dias.length > 0;
  const crearCliente =
    modoCliente === "nuevo" &&
    !form.clienteId &&
    (!esTareaTaller || form.clienteNombre.trim() !== "");
  const descripcionCliente = esTareaTaller ? "Cliente (opcional)" : "Cliente";

  function setCampo<K extends keyof FormularioTurno>(
    campo: K,
    valor: FormularioTurno[K],
  ) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  function cambiarTipo(nuevo: TipoTurno) {
    setTipo(nuevo);
    if (nuevo !== "turno") {
      setForm((f) => ({
        ...f,
        servicioId: "",
        precio: "",
        duracion: "",
      }));
    }
  }

  function limpiarCliente() {
    setForm((f) => ({
      ...f,
      clienteId: "",
      clienteNombre: "",
      telefono: "",
    }));
    setBusquedaCliente("");
  }

  function seleccionarCliente(cliente: {
    id: string;
    nombre: string;
    telefono: string | null;
  }) {
    setForm((f) => ({
      ...f,
      clienteId: cliente.id,
      clienteNombre: cliente.nombre,
      telefono: cliente.telefono ?? "",
    }));
    setBusquedaCliente("");
  }

  function seleccionarServicio(servicio: Servicio) {
    setForm((f) => ({
      ...f,
      servicioId: servicio.id,
      servicio: servicio.nombre,
      duracion: String(servicio.duracion_min),
      precio: String(servicio.precio),
    }));
  }

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast(
      editando
        ? "Turno actualizado ✓"
        : state.creados && state.creados > 1
          ? `Se crearon ${state.creados} turnos ✓`
          : "Turno creado ✓",
    );
    onClose();
    if (state.waUrl) window.open(state.waUrl, "_blank");
  }, [state, editando, onToast, onClose]);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[85vh] max-w-[480px] overflow-y-auto p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          {editando ? "✏️ Editar turno" : "📅 Nuevo Turno"}
        </DialogTitle>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="hora" value={form.hora} />
          <input type="hidden" name="forzar" ref={forzarRef} defaultValue="" />
          <input type="hidden" name="cliente_id" value={form.clienteId} />
          <input
            type="hidden"
            name="crear_cliente"
            value={crearCliente ? "1" : ""}
          />
          <input type="hidden" name="tipo" value={tipo} />
          <input type="hidden" name="servicio_id" value={form.servicioId} />
          <input type="hidden" name="precio" value={form.precio} />
          <input type="hidden" name="profesional_id" value={profesionalId} />
          {!editando && rubro === "profesor" && (
            <>
              <input type="hidden" name="dias" value={dias.join(",")} />
              <input
                type="hidden"
                name="hasta_fin_mes"
                value={modoSeries === "fin_mes" ? "1" : ""}
              />
            </>
          )}
          {turno && <input type="hidden" name="turno_id" value={turno.id} />}
          {/* La duración viaja oculta: la del turno editado o la del servicio
              elegido. Sin valor (alta libre) el action aplica su default. */}
          {(form.duracion !== "" || turno) && (
            <input
              type="hidden"
              name="duracion"
              value={form.duracion || String(turno?.duracion ?? 60)}
            />
          )}

          {rubro === "servicio_tecnico" && (
            <div>
              <div className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
                Tipo
              </div>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-5">
                {TIPOS_TURNO.map((valor) => {
                  const activo = tipo === valor;
                  return (
                    <button
                      key={valor}
                      type="button"
                      aria-pressed={activo}
                      onClick={() => cambiarTipo(valor)}
                      className={cn(
                        "flex cursor-pointer flex-col items-center justify-center gap-1 rounded-xl border-2 p-2.5 text-xs font-medium transition",
                        activo
                          ? "border-accent bg-accent/15 text-accent-ink"
                          : "border-border bg-background text-muted-foreground hover:bg-muted/50",
                      )}
                    >
                      <span aria-hidden="true" className="text-lg">
                        {ICONO_TIPO_TURNO[valor]}
                      </span>
                      {ETIQUETAS_TIPO_TURNO[valor]}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Cliente: búsqueda + lista; cliente nuevo sin salir del modal. */}
          <div>
            <div className="mb-2 flex items-center justify-between gap-2">
              <span className="text-xs uppercase tracking-wider text-muted-foreground">
                {descripcionCliente}
              </span>
              {clientes && clientes.length > 0 && modoCliente === "nuevo" && (
                <button
                  type="button"
                  onClick={() => setModoCliente("lista")}
                  className="text-xs text-accent-ink hover:underline"
                >
                  Elegir de la lista
                </button>
              )}
            </div>

            {mostrarClienteSeleccionado ? (
              <>
                <div className="flex items-center justify-between gap-2 rounded-lg border border-accent/30 bg-accent/10 px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {form.clienteNombre || "Cliente seleccionado"}
                    </div>
                    {form.telefono && (
                      <div className="text-xs text-muted-foreground">
                        {form.telefono}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      limpiarCliente();
                      setModoCliente("lista");
                    }}
                    className="shrink-0 text-xs text-muted-foreground hover:underline"
                  >
                    Cambiar
                  </button>
                </div>
                <input
                  type="hidden"
                  name="cliente_nombre"
                  value={form.clienteNombre}
                />
                <input type="hidden" name="telefono" value={form.telefono} />
              </>
            ) : modoCliente === "lista" && clientes && clientes.length > 0 ? (
              <>
                <Input
                  type="search"
                  placeholder="Buscar cliente..."
                  aria-label="Buscar cliente"
                  value={busquedaCliente}
                  onChange={(e) => setBusquedaCliente(e.target.value)}
                />
                <div className="mt-2 max-h-48 overflow-y-auto rounded-lg border border-border">
                  {clientesFiltrados.length === 0 ? (
                    <p className="px-3 py-3 text-sm text-muted-foreground">
                      No hay clientes que coincidan.
                    </p>
                  ) : (
                    clientesFiltrados.map((cliente) => (
                      <button
                        key={cliente.id}
                        type="button"
                        onClick={() => seleccionarCliente(cliente)}
                        className="flex w-full items-center justify-between gap-2 border-b border-border/60 px-3 py-2.5 text-left text-sm last:border-0 hover:bg-muted/50"
                      >
                        <span className="truncate">{cliente.nombre}</span>
                        {cliente.telefono && (
                          <span className="shrink-0 text-xs text-muted-foreground">
                            {cliente.telefono}
                          </span>
                        )}
                      </button>
                    ))
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    limpiarCliente();
                    setModoCliente("nuevo");
                  }}
                  className="mt-2 text-xs font-medium text-accent-ink hover:underline"
                >
                  + Cliente nuevo
                </button>
              </>
            ) : (
              <>
                <Input
                  placeholder="Nombre del cliente"
                  aria-label="Nombre del cliente"
                  name="cliente_nombre"
                  value={form.clienteNombre}
                  onChange={(e) => setCampo("clienteNombre", e.target.value)}
                />
                <Input
                  placeholder="Teléfono (opcional — con teléfono podés avisarle)"
                  aria-label="Teléfono del cliente"
                  name="telefono"
                  value={form.telefono}
                  onChange={(e) => setCampo("telefono", e.target.value)}
                  className="mt-2"
                />
                {clientes && clientes.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setModoCliente("lista")}
                    className="mt-2 text-xs text-accent-ink hover:underline"
                  >
                    Elegir de la lista
                  </button>
                )}
              </>
            )}
          </div>

          <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground has-[:disabled]:cursor-not-allowed has-[:disabled]:opacity-50">
            <input
              type="checkbox"
              name="avisar"
              checked={form.avisar && telefonoCargado}
              disabled={!telefonoCargado}
              onChange={(e) => setCampo("avisar", e.target.checked)}
              className="h-4 w-4 accent-accent"
            />
            Avisar al cliente por WhatsApp
          </label>

          {/* Título de tarea (taller) o servicio del catálogo/texto libre. */}
          <div>
            <div className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
              {esTareaTaller ? "Título de la tarea" : "Servicio"}
            </div>
            {esTareaTaller ? (
              <Input
                placeholder="Título de la tarea (ej: Retiro de notebook)"
                aria-label="Título de la tarea"
                name="servicio"
                value={form.servicio}
                onChange={(e) => setCampo("servicio", e.target.value)}
              />
            ) : serviciosDisponibles ? (
              <>
                <input type="hidden" name="servicio" value={form.servicio} />
                <div className="max-h-48 overflow-y-auto rounded-lg border border-border">
                  {servicios!.map((servicio) => {
                    const activo = form.servicioId === servicio.id;
                    return (
                      <button
                        key={servicio.id}
                        type="button"
                        aria-pressed={activo}
                        onClick={() => seleccionarServicio(servicio)}
                        className={cn(
                          "flex w-full items-center justify-between gap-3 border-b border-border/60 px-3 py-2.5 text-left text-sm last:border-0",
                          activo
                            ? "bg-accent/15 text-accent-ink"
                            : "hover:bg-muted/50",
                        )}
                      >
                        <span className="font-medium">{servicio.nombre}</span>
                        <span className="shrink-0 text-xs text-muted-foreground">
                          {formatARS(servicio.precio)} · {servicio.duracion_min}{" "}
                          min
                        </span>
                      </button>
                    );
                  })}
                </div>
                {servicioSeleccionado && (
                  <p className="mt-1 text-xs text-muted-foreground">
                    {formatARS(servicioSeleccionado.precio)} ·{" "}
                    {servicioSeleccionado.duracion_min} min
                  </p>
                )}
              </>
            ) : (
              <Input
                placeholder="Servicio / clase (ej: Patín)"
                aria-label="Servicio del turno"
                name="servicio"
                value={form.servicio}
                onChange={(e) => setCampo("servicio", e.target.value)}
              />
            )}
          </div>

          {/* Lugar: solo aplica al rubro profesor. En peluquería/taller no se
              muestra; el hidden conserva el valor de un turno editado. */}
          {rubro === "profesor" ? (
            <Input
              placeholder="Lugar (opcional — ej: Sala 2, Centro Natación)"
              name="lugar"
              value={form.lugar}
              onChange={(e) => setCampo("lugar", e.target.value)}
            />
          ) : (
            <input type="hidden" name="lugar" value={form.lugar} />
          )}

          <div>
            <label
              htmlFor="turno-fecha"
              className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
            >
              Fecha
            </label>
            <Input
              id="turno-fecha"
              type="date"
              aria-label="Fecha del turno"
              name="fecha"
              min={editando ? undefined : hoy}
              value={form.fecha}
              onChange={(e) => setCampo("fecha", e.target.value)}
            />
          </div>

          {/* Profesional (Ronda 5): solo se ofrece elegir con 2+ activos. */}
          {mostrarProfesional && (
            <div>
              <label
                htmlFor="turno-profesional"
                className="mb-1 block text-xs uppercase tracking-wider text-muted-foreground"
              >
                Profesional
              </label>
              <select
                id="turno-profesional"
                value={profesionalId}
                onChange={(e) => setProfesionalId(e.target.value)}
                aria-label="Profesional asignado"
                className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="">Cualquiera</option>
                {profesionalesActivos.map((profesional) => (
                  <option key={profesional.id} value={profesional.id}>
                    {profesional.nombre}
                  </option>
                ))}
              </select>
            </div>
          )}

          {/* Hora: botones de franjas según los horarios del negocio; las
              ocupadas y las horas pasadas de hoy quedan deshabilitadas. */}
          <div>
            <div className="mb-2 text-xs uppercase tracking-wider text-muted-foreground">
              Hora
            </div>
            {diaCerrado ? (
              <p className="m-0 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                El negocio no atiende ese día
              </p>
            ) : horas.length === 0 ? (
              <p className="m-0 rounded-lg border border-dashed border-border bg-muted/30 px-3 py-2 text-sm text-muted-foreground">
                No hay horarios disponibles para este servicio.
              </p>
            ) : (
              <div className="grid grid-cols-3 gap-2 sm:grid-cols-5">
                {horas.map((hora) => {
                  const ocupada = slotsOcupados.has(hora);
                  const propia = esFranjaPropia(hora);
                  const inicio = aMinutos(hora);
                  const pasada =
                    esFechaHoy &&
                    !propia &&
                    inicio !== null &&
                    minutosAhora !== null &&
                    inicio <= minutosAhora;
                  const deshabilitada = (ocupada && !propia) || pasada;
                  const activa = form.hora === hora;
                  return (
                    <button
                      key={hora}
                      type="button"
                      disabled={deshabilitada}
                      aria-pressed={activa}
                      onClick={() => setCampo("hora", hora)}
                      className={cn(
                        "cursor-pointer rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                        activa
                          ? "border-accent bg-accent/15 text-accent-ink"
                          : "border-border text-muted-foreground hover:bg-muted/50",
                        deshabilitada &&
                          "cursor-not-allowed border-border/40 bg-muted/40 text-muted-foreground/40 line-through opacity-60 hover:bg-muted/40",
                      )}
                    >
                      {hora}
                    </button>
                  );
                })}
              </div>
            )}
            {motivoHora && (
              <p
                role="status"
                className="mt-1 text-xs text-amber-700 dark:text-amber-400"
              >
                {motivoHora}
              </p>
            )}
          </div>

          {/* Recurrencia semanal (rubro profesor): días + semanas / fin de mes.
              Solo en el alta; editar un turno nunca crea turnos nuevos. */}
          {!editando && rubro === "profesor" && (
            <div className="flex flex-col gap-2">
              <div className="text-xs uppercase tracking-wider text-muted-foreground">
                Días de la clase
              </div>
              <div className="grid grid-cols-6 gap-2">
                {DIAS_SEMANA.map(({ valor, etiqueta, nombre }) => {
                  const activo = dias.includes(valor);
                  return (
                    <button
                      key={valor}
                      type="button"
                      aria-pressed={activo}
                      aria-label={nombre}
                      onClick={() =>
                        setDias((prev) =>
                          activo
                            ? prev.filter((d) => d !== valor)
                            : [...prev, valor].sort((a, b) => a - b),
                        )
                      }
                      className={cn(
                        "cursor-pointer rounded-lg border px-2 py-2 text-xs font-medium transition-colors",
                        activo
                          ? "border-accent bg-accent/15 text-accent-ink"
                          : "border-border text-muted-foreground hover:bg-muted/50",
                      )}
                    >
                      {etiqueta}
                    </button>
                  );
                })}
              </div>
              <Input
                type="number"
                name="repetir"
                min={1}
                max={MAX_REPETICIONES}
                disabled={modoSeries === "fin_mes"}
                aria-label="Repetir cada semana por cuántas semanas"
                value={form.repetir}
                onChange={(e) => setCampo("repetir", e.target.value)}
              />
              <label className="flex cursor-pointer items-center gap-2 text-sm text-muted-foreground">
                <input
                  type="checkbox"
                  checked={modoSeries === "fin_mes"}
                  onChange={(e) =>
                    setModoSeries(e.target.checked ? "fin_mes" : "semanas")
                  }
                  className="h-4 w-4 accent-accent"
                />
                Hasta fin de mes
              </label>
              <p className="m-0 text-xs text-muted-foreground">
                Repetir cada semana · 1 = un solo turno · 4 semanas por defecto
                · máximo {MAX_REPETICIONES}
              </p>
            </div>
          )}
          {superpuesto && (
            <p className="m-0 text-sm text-amber-700 dark:text-amber-400">
              ⚠️ Ya tenés un turno a esa hora
            </p>
          )}
          <Input
            placeholder="Notas (opcional)"
            name="notas"
            value={form.notas}
            onChange={(e) => setCampo("notas", e.target.value)}
          />

          {!state.ok && state.error && (
            <p className="m-0 text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-[10px]"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="accent"
              disabled={
                pending || !clienteValido || !servicioValido || !diasValido
              }
              onClick={prepararEnvio}
              className="rounded-[10px] font-bold"
            >
              {pending
                ? "Guardando..."
                : editando
                  ? "Guardar cambios"
                  : "Guardar"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
