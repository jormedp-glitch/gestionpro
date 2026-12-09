// features/admin/components/dashboards/types.ts
//
// Props compartidas por los dashboards por rubro mientras reusan el resumen
// genérico (Paso 1). En los pasos 2/3 cada dashboard define su propio contrato
// de datos; este tipo queda solo para los que replican la vista actual.

import type { Cliente } from "@/features/clientes/data/clientes";
import type { Turno } from "@/features/turnos/data/turnos";

export interface DashboardResumenProps {
  clientes: Cliente[];
  turnosHoy: Turno[];
  /** Turnos de los próximos 7 días, ya filtrados y ordenados. */
  turnosSemana: Turno[];
  activos: number;
  ingresoMes: number;
  gastosMes: number;
  hoy: string;
  negocioNombre: string;
  onNuevoTurno: () => void;
  /** Turnos confirmados ya vencidos sin resolver (alerta del dashboard). */
  turnosSinCerrar?: number;
  /** Si viene, la alerta de "sin cerrar" enlaza a la Agenda. */
  onIrAgenda?: () => void;
}
