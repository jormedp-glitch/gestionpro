// features/admin/components/dashboards/DashboardReparaciones.tsx
//
// Dashboard del rubro servicio_tecnico (Paso 2).
//
// Responde la pregunta del dueño del taller: "¿Qué tengo, qué está trabado y
// cuánta plata tengo parada?". Todo se calcula en el cliente a partir de los
// equipos ya leídos en el Server Component (con join de cliente) y de los
// pasajes a "listo_para_retirar" del historial. Sin queries propias y sin
// columnas nuevas: usa el esquema real (equipos + reparaciones_historial).
//
// Fechas: `hoy` llega en zona America/Argentina/Buenos_Aires y los timestamps
// del historial se convierten con `fechaArgentina`; la aritmética de días es
// sobre strings YYYY-MM-DD (lib/domain/agenda).

"use client";

import { diasEntreFechas, sumarDias } from "@/lib/domain/agenda";
import { fechaArgentina, formatARS, formatFecha } from "@/lib/domain/formato";
import { ESTADOS } from "@/lib/domain/estados-reparacion";
import type { EstadoReparacion } from "@/lib/domain/estados-reparacion";
import {
  mensajeRecordatorioRetiro,
  mensajeSaldoPendiente,
} from "@/lib/domain/mensajes";
import { calcularSaldoReparacion } from "@/lib/domain/reparaciones-cobro";
import { buildWhatsAppLink } from "@/lib/domain/wa";
import { Badge } from "@/lib/ui/badge";
import { Card } from "@/lib/ui/card";
import { EmptyState } from "@/lib/ui/empty-state";
import { cn } from "@/lib/ui/utils";
import type {
  EquipoConCliente,
  HistorialReparacion,
} from "@/features/reparaciones/data/reparaciones";
import type { Cobro } from "@/features/cobros/data/cobros";

/** Días que un equipo puede quedar listo antes de reclamarlo. */
const DIAS_LISTO_SIN_RETIRAR = 7;

/** Ventana de entregas prometidas que muestra el dashboard. */
const DIAS_ENTREGAS = 7;

/** Etapas visibles del flujo del taller (Recibido → Diagnóstico → Reparación → Listo). */
const ETAPAS_TALLER: EstadoReparacion[] = [
  "recibido",
  "en_diagnostico",
  "en_reparacion",
  "listo_para_retirar",
];

/** Nombre visible del equipo: categoría + marca + modelo (sin duplicar vacíos). */
function nombreEquipo(equipo: EquipoConCliente): string {
  return (
    [equipo.categoria, equipo.marca, equipo.modelo].filter(Boolean).join(" ") ||
    "Equipo"
  );
}

/** Info canónica del estado (etiqueta + color) desde el dominio. */
function estadoInfo(valor: string) {
  return ESTADOS.find((e) => e.valor === valor);
}

export function DashboardReparaciones({
  slug,
  equipos,
  historialListos,
  cobros,
  ingresoMes,
  hoy,
}: {
  slug: string;
  equipos: EquipoConCliente[];
  historialListos: HistorialReparacion[];
  /** Cobros del negocio: base del saldo por equipo y del ingreso real. */
  cobros: Cobro[];
  ingresoMes: number;
  hoy: string;
}) {
  // Última fecha en que cada equipo pasó a "listo para retirar". El historial
  // viene ordenado desc: la primera aparición por equipo es la más reciente.
  const fechaListoPorEquipo = new Map<string, string>();
  for (const h of historialListos) {
    if (!h.equipo_id || fechaListoPorEquipo.has(h.equipo_id)) continue;
    const fecha = fechaArgentina(h.fecha);
    if (fecha) fechaListoPorEquipo.set(h.equipo_id, fecha);
  }

  const enTaller = equipos.filter((e) => e.estado !== "entregado");
  const listos = equipos.filter((e) => e.estado === "listo_para_retirar");
  const presupuestosPendientes = equipos.filter(
    (e) =>
      e.estado === "presupuesto_enviado" || e.estado === "esperando_aprobacion",
  );

  // Días esperando de cada equipo listo. Fallback: fecha de ingreso (equipos
  // viejos sin historial de estados).
  const listosConDias = listos
    .map((equipo) => {
      const fecha =
        fechaListoPorEquipo.get(equipo.id) ||
        fechaArgentina(equipo.fecha_ingreso);
      const dias = fecha ? Math.max(0, diasEntreFechas(fecha, hoy)) : 0;
      return { equipo, dias };
    })
    .sort((a, b) => b.dias - a.dias);

  const diasMasViejo = listosConDias[0]?.dias ?? null;
  const listosParaReclamar = listosConDias.filter(
    (l) => l.dias > DIAS_LISTO_SIN_RETIRAR,
  );

  const finEntregas = sumarDias(hoy, DIAS_ENTREGAS - 1);
  const entregasPrometidas = equipos
    .filter(
      (e) =>
        e.estado !== "entregado" &&
        e.fecha_estimada_entrega != null &&
        e.fecha_estimada_entrega >= hoy &&
        e.fecha_estimada_entrega <= finEntregas,
    )
    .sort((a, b) =>
      (a.fecha_estimada_entrega ?? "").localeCompare(
        b.fecha_estimada_entrega ?? "",
      ),
    );

  // Entregados con saldo pendiente: saldo = presupuesto − Σ cobros del equipo
  // (todos scopeados al negocio). Se muestran de más viejo a más nuevo.
  const cobrosPorEquipo = new Map<string, number>();
  for (const cobro of cobros) {
    if (!cobro.equipo_id) continue;
    cobrosPorEquipo.set(
      cobro.equipo_id,
      (cobrosPorEquipo.get(cobro.equipo_id) ?? 0) + Number(cobro.monto || 0),
    );
  }
  const entregadosConSaldo = equipos
    .filter((e) => e.estado === "entregado")
    .map((equipo) => {
      const { saldo } = calcularSaldoReparacion({
        presupuesto: equipo.presupuesto,
        cobros: [{ monto: cobrosPorEquipo.get(equipo.id) ?? 0 }],
      });
      const fecha = fechaArgentina(
        equipo.fecha_entrega || equipo.fecha_ingreso,
      );
      const dias = fecha ? Math.max(0, diasEntreFechas(fecha, hoy)) : 0;
      return { equipo, saldo, dias };
    })
    .filter((item) => item.saldo > 0)
    .sort((a, b) => b.dias - a.dias);

  const kpis: Array<{
    valor: string;
    icono: string;
    etiqueta: string;
    color: string;
    detalle?: string;
  }> = [
    {
      valor: String(enTaller.length),
      icono: "🔧",
      etiqueta: "Equipos en taller",
      color: "text-accent-ink",
    },
    {
      valor: String(listos.length),
      icono: "📦",
      etiqueta: "Listos sin retirar",
      color: "text-emerald-700 dark:text-emerald-400",
      detalle:
        diasMasViejo != null
          ? `Más viejo: ${diasMasViejo} ${diasMasViejo === 1 ? "día" : "días"}`
          : undefined,
    },
    {
      valor: String(presupuestosPendientes.length),
      icono: "⏳",
      etiqueta: "Presupuestos sin respuesta",
      color: "text-amber-700 dark:text-amber-400",
    },
    {
      valor: formatARS(ingresoMes),
      icono: "💰",
      etiqueta: "Ingreso mes",
      color: "text-blue-600 dark:text-blue-400",
    },
  ];

  return (
    <div>
      <h1 className="mb-5 font-serif text-[1.6rem]">
        Resumen — {formatFecha(hoy)}
      </h1>

      {/* KPIs: 2 columnas en celular, 4 en desktop. */}
      <div className="mb-5 grid grid-cols-2 gap-3 sm:grid-cols-4 sm:gap-4">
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

      {/* Equipos por estado: contadores clickeables a la lista filtrada. */}
      <Card className="mb-5 p-4 sm:p-6">
        <div className="mb-3 flex items-center justify-between gap-3">
          <div className="text-xs uppercase tracking-wider text-muted-foreground">
            🔧 Equipos por estado
          </div>
          <a
            href={`/${slug}/reparaciones`}
            className="shrink-0 text-xs text-accent-ink hover:underline"
          >
            Ver todas →
          </a>
        </div>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {ETAPAS_TALLER.map((etapa) => {
            const info = estadoInfo(etapa);
            const cantidad = equipos.filter((e) => e.estado === etapa).length;
            const etiqueta = info?.etiqueta ?? etapa;
            return (
              <a
                key={etapa}
                href={`/${slug}/reparaciones?estado=${etapa}`}
                aria-label={`Ver ${cantidad} equipo${cantidad === 1 ? "" : "s"} en ${etiqueta}`}
                className={cn(
                  "rounded-xl border-2 border-transparent p-3 text-center transition hover:shadow-md",
                  info?.color,
                )}
              >
                <div className="text-2xl font-bold">{cantidad}</div>
                <div className="mt-1 text-xs leading-tight">{etiqueta}</div>
              </a>
            );
          })}
        </div>
      </Card>

      {/* Entregas prometidas: reemplaza a "Próximos 7 días" de turnos. */}
      <Card className="mb-5 p-4 sm:p-6">
        <div className="mb-3 text-xs uppercase tracking-wider text-muted-foreground">
          📅 Entregas prometidas — próximos {DIAS_ENTREGAS} días
        </div>
        {entregasPrometidas.length === 0 ? (
          <EmptyState title="No hay entregas prometidas 👌" />
        ) : (
          <div>
            {entregasPrometidas.map((equipo) => {
              const info = estadoInfo(equipo.estado);
              return (
                <div
                  key={equipo.id}
                  className="flex items-start justify-between gap-3 border-b border-border/60 py-2.5 last:border-0"
                >
                  <div className="min-w-0">
                    <div className="font-medium">
                      <span className="mr-2 font-bold text-accent-ink">
                        📅{" "}
                        {equipo.fecha_estimada_entrega
                          ? formatFecha(equipo.fecha_estimada_entrega)
                          : "Sin fecha"}
                      </span>
                      {equipo.clientes?.nombre || "Sin cliente"}
                    </div>
                    <div className="truncate text-sm text-muted-foreground">
                      {nombreEquipo(equipo)} · N° {equipo.numero_orden}
                    </div>
                  </div>
                  <Badge
                    className={cn("shrink-0 border-transparent", info?.color)}
                  >
                    {info?.etiqueta ?? equipo.estado}
                  </Badge>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Listos sin retirar: reclamar con WhatsApp. */}
      <Card className="mb-5 p-4 sm:p-6">
        <div className="mb-3 text-xs uppercase tracking-wider text-muted-foreground">
          🔔 Listos sin retirar hace más de {DIAS_LISTO_SIN_RETIRAR} días
        </div>
        {listosParaReclamar.length === 0 ? (
          <EmptyState
            title={`No hay equipos listos hace más de ${DIAS_LISTO_SIN_RETIRAR} días 👌`}
          />
        ) : (
          <div>
            {listosParaReclamar.map(({ equipo, dias }) => {
              const telefono = equipo.clientes?.telefono;
              const nombre = equipo.clientes?.nombre || "cliente";
              return (
                <div
                  key={equipo.id}
                  className="flex items-start justify-between gap-3 border-b border-border/60 py-2.5 last:border-0"
                >
                  <div className="min-w-0">
                    <div className="font-medium">
                      {nombre} · {nombreEquipo(equipo)}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      N° {equipo.numero_orden} · esperando hace{" "}
                      <span className="font-semibold text-red-600 dark:text-red-400">
                        {dias} {dias === 1 ? "día" : "días"}
                      </span>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={`/${slug}/reparaciones/${equipo.id}`}
                      className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                    >
                      Ver
                    </a>
                    {telefono && (
                      <button
                        type="button"
                        aria-label={`Recordar retiro de ${nombre} por WhatsApp`}
                        onClick={() =>
                          window.open(
                            buildWhatsAppLink(
                              telefono,
                              mensajeRecordatorioRetiro(
                                nombre,
                                nombreEquipo(equipo),
                                dias,
                              ),
                            ),
                            "_blank",
                          )
                        }
                        className="cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                      >
                        📲 Recordar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {/* Entregados con saldo pendiente: cobrar/reclamar el saldo restante. */}
      <Card className="p-4 sm:p-6">
        <div className="mb-3 text-xs uppercase tracking-wider text-muted-foreground">
          💸 Entregados con saldo pendiente
        </div>
        {entregadosConSaldo.length === 0 ? (
          <EmptyState title="No hay entregados con saldo pendiente 👌" />
        ) : (
          <div>
            {entregadosConSaldo.map(({ equipo, saldo, dias }) => {
              const telefono = equipo.clientes?.telefono;
              const nombre = equipo.clientes?.nombre || "cliente";
              return (
                <div
                  key={equipo.id}
                  className="flex items-start justify-between gap-3 border-b border-border/60 py-2.5 last:border-0"
                >
                  <div className="min-w-0">
                    <div className="font-medium">
                      {nombre} · {nombreEquipo(equipo)}
                    </div>
                    <div className="text-sm text-muted-foreground">
                      N° {equipo.numero_orden} · saldo{" "}
                      <span className="font-semibold text-orange-700 dark:text-orange-400">
                        {formatARS(saldo)}
                      </span>
                    </div>
                    <div className="text-xs text-muted-foreground">
                      {dias === 0
                        ? "Entregado hoy"
                        : `Hace ${dias} ${dias === 1 ? "día" : "días"} de la entrega`}
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <a
                      href={`/${slug}/reparaciones/${equipo.id}`}
                      className="text-xs text-muted-foreground underline-offset-2 hover:underline"
                    >
                      Ver
                    </a>
                    {telefono && (
                      <button
                        type="button"
                        aria-label={`Reclamar saldo de ${nombre} por WhatsApp`}
                        onClick={() =>
                          window.open(
                            buildWhatsAppLink(
                              telefono,
                              mensajeSaldoPendiente(
                                nombre,
                                nombreEquipo(equipo),
                                saldo,
                              ),
                            ),
                            "_blank",
                          )
                        }
                        className="cursor-pointer rounded-lg border border-green-500/25 bg-green-500/10 px-2.5 py-1 text-xs text-green-700 dark:text-green-500"
                      >
                        📲 Reclamar
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </Card>
    </div>
  );
}
