// features/admin/components/dashboards/DashboardPeluqueria.tsx
//
// Dashboard del rubro peluquería (Paso 3, alcance reducido).
//
// Solo tarjetas: turnos de hoy, ocupación de la semana, ingreso del mes y
// ticket promedio. Sin "Alertas de cobro" (heredada del gimnasio) y sin las
// secciones que dependen de que el turno guarde el cliente:
//
//   PENDIENTE (hasta arreglar el guardado de cliente en la agenda):
//   - Turnos de mañana para recordar por WhatsApp.
//   - Clientes que no vuelven (última visita > 45 días) con WhatsApp.
//
// Cálculos: `hoy` llega en zona America/Argentina/Buenos_Aires; la semana es
// lunes a domingo (lib/domain/agenda) y la ocupación usa la constante de
// horario de abajo. No hay queries propias: los turnos ya vienen del Server
// Component scopeados por negocio.

"use client";

import { diasDeLaSemana } from "@/lib/domain/agenda";
import { formatARS, formatFecha } from "@/lib/domain/formato";
import { Card } from "@/lib/ui/card";
import { cn } from "@/lib/ui/utils";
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

/** Día de la semana (0=domingo) de una fecha YYYY-MM-DD. */
function diaDeSemana(fecha: string): number {
  const [anio, mes, dia] = fecha.split("-").map(Number);
  return new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
}

export function DashboardPeluqueria({
  turnos,
  ingresoMes,
  hoy,
}: {
  turnos: Turno[];
  ingresoMes: number;
  hoy: string;
}) {
  const mesActual = hoy.slice(0, 7);
  const semana = diasDeLaSemana(hoy);
  const fechasSemana = new Set(semana.map((d) => d.fecha));

  // Turnos de hoy: un turno cancelado no ocupa lugar.
  const turnosHoy = turnos.filter(
    (t) => t.fecha === hoy && t.estado !== "cancelado",
  );

  // Ocupación de la semana visible (lunes a domingo), sin cancelados y solo
  // en días abiertos: un turno de domingo no suma porque no hay minutos
  // disponibles ese día (si no, la ocupación podría pasar de 100%). Un turno
  // sin duración cae al default histórico de 60 minutos.
  const turnosSemana = turnos.filter(
    (t) =>
      fechasSemana.has(t.fecha) &&
      t.estado !== "cancelado" &&
      HORARIO_PELUQUERIA.dias.includes(diaDeSemana(t.fecha)),
  );
  const minutosOcupados = turnosSemana.reduce(
    (total, t) => total + Number(t.duracion ?? 60),
    0,
  );
  const diasAbiertos = semana.filter((d) =>
    HORARIO_PELUQUERIA.dias.includes(diaDeSemana(d.fecha)),
  ).length;
  const minutosDisponibles =
    diasAbiertos *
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
        Ocupación calculada con horario {HORARIO_PELUQUERIA.apertura} a{" "}
        {HORARIO_PELUQUERIA.cierre} hs, lunes a sábado.
      </p>
    </div>
  );
}
