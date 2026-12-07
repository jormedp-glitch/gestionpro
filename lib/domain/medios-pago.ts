// lib/domain/medios-pago.ts
//
// Única fuente de los medios de pago aceptados por la app. La base ya tiene
// `cobros.medio_pago` y se agregó `gastos.medio_pago`; "tarjeta" está permitida
// en ambos CHECK. Los formularios y las actions importan de acá para no
// duplicar listas ni etiquetas.

export const MEDIOS_PAGO = [
  "efectivo",
  "transferencia",
  "mercadopago",
  "tarjeta",
  "otro",
] as const;

export type MedioPago = (typeof MEDIOS_PAGO)[number];

/** Los 4 medios que ofrece la Caja al cargar un gasto (sin "otro"). */
export const MEDIOS_PAGO_CARGA = [
  "efectivo",
  "transferencia",
  "mercadopago",
  "tarjeta",
] as const satisfies readonly MedioPago[];

export const ETIQUETAS_MEDIO_PAGO: Record<MedioPago, string> = {
  efectivo: "Efectivo",
  transferencia: "Transferencia",
  mercadopago: "Mercado Pago",
  tarjeta: "Tarjeta",
  otro: "Otro",
};

export const ICONO_MEDIO_PAGO: Record<MedioPago, string> = {
  efectivo: "💵",
  transferencia: "🏦",
  mercadopago: "📱",
  tarjeta: "💳",
  otro: "🧾",
};

/** Etiqueta visible del medio de pago; desconocido → capitalizado. */
export function etiquetaMedioPago(medio: string | null | undefined): string {
  if (!medio) return "";
  return (
    ETIQUETAS_MEDIO_PAGO[medio as MedioPago] ??
    medio.charAt(0).toUpperCase() + medio.slice(1)
  );
}

/** True si el string es uno de los medios de pago canónicos. */
export function esMedioPago(valor: string): valor is MedioPago {
  return (MEDIOS_PAGO as readonly string[]).includes(valor);
}
