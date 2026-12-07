// features/admin/components/dashboards/DashboardProfesor.tsx
//
// Dashboard del rubro profesor.
//
// Paso 4 (alcance actual): se ve exactamente igual que el resumen genérico
// (mismas tarjetas, próximos 7 días y alertas de cobro), sin métricas nuevas.
// Vive en su propio componente para poder divergir más adelante sin tocar el
// fallback de gimnasio/rubros desconocidos.

"use client";

import { DashboardResumen } from "@/features/admin/components/DashboardResumen";
import type { DashboardResumenProps } from "./types";

export function DashboardProfesor(props: DashboardResumenProps) {
  return <DashboardResumen {...props} />;
}
