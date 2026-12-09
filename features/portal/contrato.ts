// features/portal/contrato.ts
//
// Contrato del portal público del alumno (R13–R15): tipos del jsonb que
// devuelve `obtener_portal_alumno` (allowlist exacta de la migración 0007) y
// validaciones puras de las Server Actions. Módulo sin imports de Next ni de
// Supabase para que sea testeable en vitest.

import { z } from "zod";
import { diasEntreFechas } from "@/lib/domain/agenda";
import { formatFecha } from "@/lib/domain/formato";

// --- Contrato de lectura (obtener_portal_alumno) ---------------------------

/** Actividad de una sesión (gym_rutina_ejercicios + gym_ejercicios). */
export interface PortalActividad {
  id: string;
  nombre: string;
  grupo_muscular: string | null;
  url_video: string | null;
  series: number | null;
  repeticiones: string | null;
  descanso_seg: number | null;
  notas: string | null;
  orden: number;
}

export interface PortalSesion {
  numero_sesion: number;
  actividades: PortalActividad[];
}

export interface PortalAsignacion {
  id: string;
  rutina: { id: string; nombre: string };
  sesiones_total: number;
  sesion_actual: number;
  fecha_inicio: string;
  sesiones: PortalSesion[];
}

export interface PortalCompletado {
  rutina_ejercicio_id: string;
  fecha: string;
}

export interface PortalProgreso {
  id: string;
  fecha: string;
  peso: number;
  cintura: number | null;
  cadera: number | null;
  porcentaje_grasa: number | null;
  pecho_cm: number | null;
  bicep_cm: number | null;
  metrica1_nombre: string | null;
  metrica1_valor: number | null;
  metrica2_nombre: string | null;
  metrica2_valor: number | null;
  notas: string | null;
}

export interface PortalPago {
  id: string;
  fecha: string;
  monto: number;
  concepto: string | null;
  medio_pago: string;
}

/**
 * Estado de cuenta del alumno (cuota y vencimiento). Opcional a propósito: la
 * RPC `obtener_portal_alumno` histórica NO lo devuelve todavía (ver
 * docs/ronda2-sql.md). El frontend lo muestra solo si viene; si falta, no se
 * rompe ni inventa datos.
 */
export interface PortalCuenta {
  cuota: number | null;
  vence: string | null;
  frecuencia_unidad?: string | null;
  frecuencia_intervalo?: number | null;
}

/** Payload del RPC de lectura; token desconocido → `null` (sin oráculo). */
export interface PortalAlumno {
  alumno: { nombre: string; objetivo: string | null; altura_cm: number | null };
  profe: { nombre: string };
  negocio: { nombre: string; rubro: string };
  asignacion: PortalAsignacion | null;
  completados: PortalCompletado[];
  progreso: PortalProgreso[];
  pagos: PortalPago[];
  /** Solo presente cuando la RPC ya devuelve vence/cuota. */
  cuenta?: PortalCuenta | null;
}

/**
 * Frase destacada del portal según la situación de la cuota. Null cuando no
 * hay vencimiento (no se muestra frase). El alias se suma solo si vencida.
 */
export function fraseCuotaPortal(
  cuenta: PortalCuenta | null | undefined,
  hoy: string,
  alias?: string | null,
): string | null {
  if (!cuenta?.vence) return null;
  const fecha = formatFecha(cuenta.vence);
  // `vence - hoy`: positivo = faltan días, negativo = vencida.
  const dias = diasEntreFechas(hoy, cuenta.vence);
  if (dias < 0) {
    const atraso = Math.abs(dias);
    const base = `Tu cuota venció hace ${atraso} ${atraso === 1 ? "día" : "días"}.`;
    return alias?.trim()
      ? `${base} Podés pagar con este alias: ${alias.trim()}.`
      : base;
  }
  if (dias === 0) return `Tu cuota vence hoy (${fecha}).`;
  if (dias <= 7) {
    return `Tu cuota vence en ${dias} ${dias === 1 ? "día" : "días"} (${fecha}).`;
  }
  return `Estás al día. Tu cuota vence el ${fecha}.`;
}

/**
 * Resumen de la cuota para el portal: null si no hay `vence` (datos viejos).
 * `vencida` compara strings YYYY-MM-DD contra `hoy` (vencimiento anterior a
 * hoy). La etiqueta y la fecha ya vienen listas para renderizar.
 */
export function resumenCuotaPortal(
  cuenta: PortalCuenta | null | undefined,
  hoy: string,
): {
  vencida: boolean;
  /** Días de atraso (0 si no está vencida). */
  diasVencida: number;
  etiqueta: string;
  fecha: string;
  cuota: number;
} | null {
  if (!cuenta?.vence) return null;
  // `hoy - vence`: positivo = pasaron días desde el vencimiento.
  const diasVencida = diasEntreFechas(cuenta.vence, hoy);
  const vencida = diasVencida > 0;
  return {
    vencida,
    diasVencida: vencida ? diasVencida : 0,
    etiqueta: "Tu cuota vence el",
    fecha: formatFecha(cuenta.vence),
    cuota: Number(cuenta.cuota ?? 0),
  };
}

/** Retorno de los mutadores: `no_disponible` | `plan_completo` | ok. */
export interface PortalMutacion {
  ok: boolean;
  motivo?: "no_disponible" | "plan_completo";
  completado?: boolean;
  fecha?: string;
  sesion_actual?: number;
  sesiones_total?: number;
}

// --- Validaciones puras ----------------------------------------------------

/** Formato UUID canónico: el token es la capacidad del portal (AD-2). */
export const TOKEN_UUID_REGEX =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** true solo para un UUID canónico (token del portal o id de actividad). */
export function esTokenUuid(valor: string): boolean {
  return TOKEN_UUID_REGEX.test(valor);
}

const uuid = z.string().regex(TOKEN_UUID_REGEX, "Token inválido.");
const fecha = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Fecha inválida.");

/**
 * Formulario de marcar/desmarcar. La fecha la aporta el navegador del alumno
 * (día local de entrenamiento, no el UTC del server) y el RPC la persiste.
 */
export const completadoPortalSchema = z.object({
  slug: z.string().min(1),
  token: uuid,
  rutina_ejercicio_id: uuid,
  fecha,
});

/** Formulario de avance de sesión: solo slug + token. */
export const tokenPortalSchema = z.object({
  slug: z.string().min(1),
  token: uuid,
});
