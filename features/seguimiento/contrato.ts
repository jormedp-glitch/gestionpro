// features/seguimiento/contrato.ts
//
// Contrato de lectura del seguimiento público (allowlist de la RPC
// `obtener_seguimiento_publico`, migración 0002). Sin Next ni Supabase para
// poder testearse y compartirse entre el page server y el componente.

import type { ConfigNegocio } from "@/lib/domain/config-negocio";

export interface HistorialPublico {
  estado_nuevo: string;
  fecha: string;
  comentario: string | null;
}

export interface SeguimientoPublico {
  estado: string;
  numero_orden: string;
  categoria: string;
  marca: string | null;
  modelo: string | null;
  problema_reportado: string;
  fecha_ingreso: string;
  fecha_estimada_entrega: string | null;
  fecha_entrega: string | null;
  presupuesto: number | null;
  precio_final: number | null;
  cliente_nombre: string | null;
  negocio_nombre: string | null;
  historial: HistorialPublico[];
}

/** Datos extra token-validados (server-only): cobros + config pública. */
export interface SeguimientoExtra {
  configPublica: ConfigNegocio | null;
  negocioNombre: string;
  estado: string;
  cobros: Array<{ monto: number }>;
  /** Nombre del técnico asignado (solo nombre, campo seguro). */
  tecnicoNombre: string | null;
  /** Foto del técnico asignado (solo URL, campo seguro). */
  tecnicoFotoUrl: string | null;
  /** Fotos del equipo (solo url + tipo: ingreso/reparado). */
  fotos: Array<{ url: string; tipo: string }>;
}
