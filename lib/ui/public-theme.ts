// lib/ui/public-theme.ts
//
// Tema forzado CLARO para las páginas públicas sin login (reservas, Tu turno,
// seguimiento, portal del alumno). El sitio tiene modo oscuro automático por
// `prefers-color-scheme: dark` en globals.css: las páginas públicas usan
// tarjetas y fondos claros fijos, así que en modo oscuro heredaban texto claro
// sobre blanco. Este objeto fija `color-scheme: light` + tokens claros en el
// contenedor raíz de cada página pública, sin tocar el modo oscuro del panel
// del dueño (que sí está diseñado con tokens y variantes `dark:`).
//
// Usar SIEMPRE junto a una clase de texto explícita (p. ej. `text-neutral-900`
// o `text-slate-900`) en el contenedor raíz.

import type { CSSProperties } from "react";

export const ESTILO_PAGINA_PUBLICA = {
  colorScheme: "light",
  color: "#171717",
  "--background": "#ffffff",
  "--foreground": "#171717",
  "--card": "#ffffff",
  "--card-foreground": "#171717",
  "--muted": "#f4f4f5",
  "--muted-foreground": "#6b6b74",
  "--border": "#e4e4e7",
  "--input": "#e4e4e7",
  "--ring": "#18181b",
  "--primary": "#18181b",
  "--primary-foreground": "#fafafa",
  "--destructive": "#dc2626",
  "--destructive-foreground": "#fafafa",
  "--accent-ink": "color-mix(in oklab, var(--accent) 62%, #171717)",
} as unknown as CSSProperties;
