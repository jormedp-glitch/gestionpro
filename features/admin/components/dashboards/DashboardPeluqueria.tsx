// features/admin/components/dashboards/DashboardPeluqueria.tsx
//
// Dashboard del rubro peluquería. Tarjetas: turnos de hoy, ocupación de la
// semana, ingreso del mes y ticket promedio. Paso E: turnos de mañana para
// recordar por WhatsApp y clientes que no vuelven (última visita > 45 días).
//
// Fechas en America/Argentina/Buenos_Aires (`hoy` viene del server); la
// ocupación usa la constante de horario de abajo. Los turnos con cliente_id
// nulo se toleran: se muestran por cliente_nombre/telefono y se ignoran para
// "clientes que no vuelven" (no se pueden atribuir a un cliente).

"use client";

import { useState } from "react";
import {
  diaDeSemana,
  diasDeLaSemana,
  diasEntreFechas,
  sumarDias,
} from "@/lib/domain/agenda";
import {
  esDiaCerrado,
  minutosDisponiblesDelDia,
  resumenHorarios,
  type Horarios,
} from "@/lib/domain/horarios";
import { formatARS, formatFecha, formatHora } from "@/lib/domain/formato";
import {
  mensajeReactivacion,
  mensajeTurnoConfirmado,
} from "@/lib/domain/mensajes";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { sinCerrar } from "@/lib/domain/turnos";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { cn } from "@/lib/ui/utils";
import type { Cliente } from "@/features/clientes/data/clientes";
import type { Turno } from "@/features/turnos/data/turnos";

/**
 * Horario laboral de la peluquería: ÚNICO lugar a cambiar si el negocio
 * trabaja otro horario. `dias` usa getUTCDay() (0=domingo, 1=lunes...).
 */
const HORARIO_PELUQUERIA = {
  apertura: 9,
  cierre: 19,
  dias: [1, 2, 3, 4, 5, 6] as number[],
};

/** Días sin visita a partir de los cuales se considera "no vuelve". */
const DIAS_SIN_VOLVER = 45;

export function DashboardPeluqueria({
  slug,
  turnos,
  ingresoMes,
  hoy,
  ahora,
  clientes,
  negocioNombre,
  horarios,
}: {
  slug: string;
  turnos: Turno[];
  ingresoMes: number;
  hoy: string;
  /** Hora actual en hora argentina (HH:MM) para detectar turnos sin cerrar. */
  ahora: string;
  clientes: Cliente[];
  negocioNombre: string;
  /** Horarios de atención (Ronda 9): si existen, pisan la constante histórica. */
  horarios?: Horarios | null;
}) {
  const [verTodosInactivos, setVerTodosInactivos] = useState(false);
  const mesActual = hoy.slice(0, 7);
  const semana = diasDeLaSemana(hoy);
  const fechasSemana = new Set(semana.map((d) => d.fecha));

  // Turnos de hoy: un turno cancelado o no asistido no ocupa lugar.
  const turnosHoy = turnos.filter(
    (t) =>
      t.fecha === hoy && t.estado !== "cancelado" && t.estado !== "no_asistio",
  );

  // Turnos confirmados ya vencidos sin resolver: plata sin cerrar.
  const turnosSinCerrar = turnos.filter((t) => sinCerrar(t, hoy, ahora)).length;

  // Día abierto según la configuración del negocio o, si no hay horarios
  // cargados, la constante histórica (lunes a sábado).
  function diaAbierto(fecha: string): boolean {
    if (horarios) return !esDiaCerrado(horarios, fecha);
    const dia = diaDeSemana(fecha);
    return dia !== null && HORARIO_PELUQUERIA.dias.includes(dia);
  }

  // Ocupación de la semana visible (lunes a domingo), sin cancelados y solo
  // en días abiertos: un turno de un día cerrado no suma porque no hay minutos
  // disponibles ese día (si no, la ocupación podría pasar de 100%). Un turno
  // sin duración cae al default histórico de 60 minutos.
  const turnosSemana = turnos.filter(
    (t) =>
      fechasSemana.has(t.fecha) &&
      t.estado !== "cancelado" &&
      diaAbierto(t.fecha),
  );
  const minutosOcupados = turnosSemana.reduce(
    (total, t) => total + Number(t.duracion ?? 60),
    0,
  );
  const minutosDisponibles = horarios
    ? semana.reduce((total, d) => {
        const dia = diaDeSemana(d.fecha);
        if (dia === null) return total;
        return total + (minutosDisponiblesDelDia(horarios, dia) ?? 0);
      }, 0)
    : semana.filter((d) => diaAbierto(d.fecha)).length *
      (HORARIO_PELUQUERIA.cierre - HORARIO_PELUQUERIA.apertura) *
      60;
  const ocupacion =
    minutosDisponibles > 0
      ? Math.round((minutosOcupados / minutosDisponibles) * 100)
      : 0;

  // Ticket promedio: ingreso del mes / visitas completadas del mes.
  const visitasMes = turnos.filter(
    (t) => t.fecha.startsWith(mesActual) && t.estado === "completado",
  ).length;
  const ticketPromedio = visitasMes > 0 ? ingresoMes / visitasMes : 0;

  const manana = sumarDias(hoy, 1);
  const turnosManana = turnos
    .filter(
      (t) =>
        t.fecha === manana &&
        t.estado !== "cancelado" &&
        t.estado !== "no_asistio",
    )
    .sort((a, b) => a.hora.localeCompare(b.hora));

  // Última visita completada por cliente. Los turnos con cliente_id nulo se
  // ignoran: no se pueden atribuir a un cliente sin registro.
  const ultimaVisitaPorCliente = new Map<string, string>();
  for (const turno of turnos) {
    if (
      !turno.cliente_id ||
      turno.estado !== "completado" ||
      turno.fecha >= hoy
    ) {
      continue;
    }
    const previa = ultimaVisitaPorCliente.get(turno.cliente_id);
    if (!previa || turno.fecha > previa) {
      ultimaVisitaPorCliente.set(turno.cliente_id, turno.fecha);
    }
  }

  const inactivos = clientes
    .map((cliente) => {
      const ultima = ultimaVisitaPorCliente.get(cliente.id);
      if (!ultima) return null;
      const dias = diasEntreFechas(ultima, hoy);
      if (dias <= DIAS_SIN_VOLVER) return null;
      return { cliente, ultima, dias };
    })
    .filter(
      (item): item is { cliente: Cliente; ultima: string; dias: number } =>
        item !== null,
    )
    .sort((a, b) => b.dias - a.dias);
  const inactivosVisibles = verTodosInactivos
    ? inactivos
    : inactivos.slice(0, 5);

  function avisarTurno(turno: Turno) {
    if (!turno.telefono) return;
    window.open(
      buildWhatsAppLink(
        turno.telefono,
        mensajeTurnoConfirmado(
          negocioNombre,
          turno.cliente_nombre || "cliente",
          formatFecha(turno.fecha),
          formatHora(turno.hora),
        ),
      ),
      "_blank",
    );
  }

  function reactivar(cliente: Cliente) {
    if (!cliente.telefono) return;
    window.open(
      buildWhatsAppLink(
        cliente.telefono,
        mensajeReactivacion(negocioNombre, cliente.nombre),
      ),
      "_blank",
    );
  }

  const kpis: Array<{
    valor: string;
    icono: string;
    etiqueta: string;
    color: string;
    detalle?: string;
  }> = [
    {
      valor: String(turnosHoy.length),
      icono: "📅",
      etiqueta: "Turnos hoy",
      color: "text-accent-ink",
    },
    {
      valor: `${ocupacion}%`,
      icono: "📊",
      etiqueta: "Ocupación de la semana",
      color:
        ocupacion >= 80
          ? "text-emerald-700 dark:text-emerald-400"
          : ocupacion >= 50
            ? "text-amber-700 dark:text-amber-400"
            : "text-blue-600 dark:text-blue-400",
      detalle: `${minutosOcupados} / ${minutosDisponibles} min`,
    },
    {
      valor: formatARS(ingresoMes),
      icono: "💰",
      etiqueta: "Ingreso mes",
      color: "text-blue-600 dark:text-blue-400",
    },
    {
      valor: formatARS(ticketPromedio),
      icono: "🎫",
      etiqueta: "Ticket promedio",
      color: "text-accent-ink",
      detalle:
        visitasMes > 0
          ? `${visitasMes} ${visitasMes === 1 ? "visita" : "visitas"}`
          : "Sin visitas completadas",
    },
  ];

  return (
    <div>
      <h1 className="mb-5 font-serif text-[1.6rem]">
        Resumen — {formatFecha(hoy)}
      </h1>

      {turnosSinCerrar > 0 && (
        <a
          href={`/${slug}/gestion`}
          className="mb-4 block rounded-xl border border-amber-400/30 bg-amber-400/10 px-4 py-3 text-sm font-medium text-amber-700 no-underline dark:text-amber-400"
        >
          ⚠️ {turnosSinCerrar} {turnosSinCerrar === 1 ? "turno" : "turnos"} sin
          cerrar · cerralos en Turnos y cobros
        </a>
      )}

      {/* KPIs: 2 columnas en celular, 4 en desktop. */}
      <div className="mb-4 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
        {kpis.map(({ valor, icono, etiqueta, color, detalle }) => (
          <Card key={etiqueta} className="p-4 text-center sm:p-5">
            <div className="mb-1 text-xl sm:text-2xl">{icono}</div>
            <div
              className={cn(
                "font-serif text-[1.25rem] font-bold sm:text-[1.4rem]",
                color,
              )}
            >
              {valor}
            </div>
            <div className="mt-0.5 text-[0.7rem] leading-tight text-muted-foreground sm:text-xs">
              {etiqueta}
            </div>
            {detalle && (
              <div className="mt-1 text-[0.65rem] font-medium text-muted-foreground sm:text-[0.7rem]">
                {detalle}
              </div>
            )}
          </Card>
        ))}
      </div>

      <p className="text-xs text-muted-foreground">
        {horarios
          ? `Ocupación calculada con el horario de atención configurado: ${resumenHorarios(horarios)}.`
          : `Ocupación calculada con horario ${HORARIO_PELUQUERIA.apertura} a ${HORARIO_PELUQUERIA.cierre} hs, lunes a sábado.`}
      </p>

      <Card className="mt-5 p-4 sm:p-6">
        <div className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
          📅 Turnos de mañana para recordar
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          {formatFecha(manana)}
        </p>
        {turnosManana.length === 0 ? (
          <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-center text-sm text-muted-foreground">
            No hay turnos para mañana 👌
          </p>
        ) : (
          <div>
            {turnosManana.map((turno) => (
              <div
                key={turno.id}
                className="flex flex-col gap-2 border-b border-border/60 py-2.5 last:border-0 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0">
                  <div className="text-sm font-medium">
                    <span className="mr-2 font-bold text-accent-ink">
                      {formatHora(turno.hora)}
                    </span>
                    {turno.cliente_nombre || "Cliente"} · {turno.servicio}
                    {turno.origen === "online" && (
                      <span className="ml-2 rounded-full bg-sky-500/15 px-2 py-0.5 text-[0.65rem] font-medium text-sky-700 dark:text-sky-400">
                        Online
                      </span>
                    )}
                  </div>
                  {turno.telefono && (
                    <div className="text-xs text-muted-foreground">
                      {turno.telefono}
                    </div>
                  )}
                </div>
                {turno.telefono && (
                  <button
                    type="button"
                    aria-label="Avisar por WhatsApp"
                    onClick={() => avisarTurno(turno)}
                    className="shrink-0 cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                  >
                    📲 Avisar por WhatsApp
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card className="mt-5 p-4 sm:p-6">
        <div className="mb-1 text-xs uppercase tracking-wider text-muted-foreground">
          💌 Clientes que no vuelven
        </div>
        <p className="mb-3 text-xs text-muted-foreground">
          Última visita hace más de {DIAS_SIN_VOLVER} días
        </p>
        {inactivos.length === 0 ? (
          <p className="rounded-lg border border-dashed bg-muted/30 px-4 py-4 text-center text-sm text-muted-foreground">
            No hay clientes para recontactar 👌
          </p>
        ) : (
          <>
            <div>
              {inactivosVisibles.map(({ cliente, ultima, dias }) => (
                <div
                  key={cliente.id}
                  className="flex flex-col gap-2 border-b border-border/60 py-2.5 last:border-0 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="truncate text-sm font-medium">
                      {cliente.nombre}
                    </div>
                    <div className="text-xs text-muted-foreground">
                      Última visita: {formatFecha(ultima)} · hace {dias} días
                    </div>
                    {cliente.telefono && (
                      <div className="text-xs text-muted-foreground">
                        {cliente.telefono}
                      </div>
                    )}
                  </div>
                  {cliente.telefono && (
                    <button
                      type="button"
                      aria-label="Avisar por WhatsApp"
                      onClick={() => reactivar(cliente)}
                      className="shrink-0 cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                    >
                      📲 Avisar por WhatsApp
                    </button>
                  )}
                </div>
              ))}
            </div>
            {inactivos.length > 5 && (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setVerTodosInactivos((valor) => !valor)}
                className="mt-3 w-full sm:w-auto"
              >
                {verTodosInactivos
                  ? "Ver menos"
                  : `Ver más (${inactivos.length - 5})`}
              </Button>
            )}
          </>
        )}
      </Card>
    </div>
  );
}
