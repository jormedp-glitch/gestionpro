// lib/domain/faq.ts
//
// Preguntas frecuentes de las páginas públicas (taller y portal del alumno).
// Textos genéricos y editables en un solo lugar. Si el negocio cargó alias o
// WhatsApp en su config, las respuestas los mencionan; si no, quedan genéricas.

import type { ConfigNegocio } from "./config-negocio";

export interface PreguntaFrecuente {
  pregunta: string;
  respuesta: string;
}

function mencionarAlias(base: string, alias?: string | null): string {
  return alias?.trim()
    ? `${base} Podés transferir al alias: ${alias.trim()}.`
    : base;
}

function mencionarWhatsapp(base: string, whatsapp?: string | null): string {
  return whatsapp?.trim()
    ? `${base} Podés escribirnos por WhatsApp al ${whatsapp.trim()}.`
    : base;
}

/** 4 preguntas del seguimiento del taller. */
export function preguntasFrecuentesTaller(
  config: ConfigNegocio | null,
): PreguntaFrecuente[] {
  return [
    {
      pregunta: "¿Cuánto tarda?",
      respuesta:
        "El tiempo depende del diagnóstico y de la disponibilidad de repuestos. Apenas tengamos novedades te avisamos por este seguimiento.",
    },
    {
      pregunta: "¿Por qué no cambió el estado?",
      respuesta:
        "El estado se actualiza a medida que avanza el trabajo. Si pasó un tiempo sin cambios, escribinos y te contamos en qué está.",
    },
    {
      pregunta: "¿Cómo pago?",
      respuesta: mencionarAlias(
        "Podés pagar en efectivo o por transferencia.",
        config?.alias,
      ),
    },
    {
      pregunta: "¿Hay garantía?",
      respuesta: mencionarWhatsapp(
        "Sí, el trabajo tiene garantía. Si aparece un problema, escribinos y lo revisamos.",
        config?.whatsapp,
      ),
    },
  ];
}

/** 3 preguntas del portal del alumno. */
export function preguntasFrecuentesPortal(
  config: ConfigNegocio | null,
): PreguntaFrecuente[] {
  return [
    {
      pregunta: "¿Cómo pago?",
      respuesta: mencionarAlias(
        "Podés pagar tu cuota por transferencia o directo con tu profe.",
        config?.alias,
      ),
    },
    {
      pregunta: "¿Puedo cambiar de plan?",
      respuesta: mencionarWhatsapp(
        "Sí, hablá con tu profe y vemos el plan que mejor te queda.",
        config?.whatsapp,
      ),
    },
    {
      pregunta: "¿Cómo aviso que falto?",
      respuesta: mencionarWhatsapp(
        "Escribinos con anticipación y lo tenemos en cuenta.",
        config?.whatsapp,
      ),
    },
  ];
}
