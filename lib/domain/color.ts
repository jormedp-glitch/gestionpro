// lib/domain/color.ts
//
// Sistema de color por negocio para las páginas públicas (Ronda 4). Dominio
// puro: parseo de hex, contraste WCAG, texto legible sobre la marca y
// derivaciones (más oscuro para el hero, tinte claro para chips).

/** Violeta por defecto cuando el negocio no cargó color. */
export const COLOR_MARCA_DEFAULT = "#7C3AED";

type RGB = [number, number, number];

/** Parsea #RGB o #RRGGBB; null si no es un hex válido. */
export function parseHex(hex: string): RGB | null {
  const valor = hex.trim();
  const corto = /^#?([0-9a-f])([0-9a-f])([0-9a-f])$/i.exec(valor);
  if (corto) {
    return [
      parseInt(corto[1] + corto[1], 16),
      parseInt(corto[2] + corto[2], 16),
      parseInt(corto[3] + corto[3], 16),
    ];
  }
  const largo = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(valor);
  if (!largo) return null;
  return [
    parseInt(largo[1], 16),
    parseInt(largo[2], 16),
    parseInt(largo[3], 16),
  ];
}

function aHex([r, g, b]: RGB): string {
  const canal = (n: number) =>
    Math.round(Math.min(255, Math.max(0, n)))
      .toString(16)
      .padStart(2, "0");
  return `#${canal(r)}${canal(g)}${canal(b)}`;
}

function canalLuminancia(canal: number): number {
  const s = canal / 255;
  return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
}

function luminancia([r, g, b]: RGB): number {
  return (
    0.2126 * canalLuminancia(r) +
    0.7152 * canalLuminancia(g) +
    0.0722 * canalLuminancia(b)
  );
}

/** Ratio de contraste WCAG entre dos colores (1 a 21). 0 si alguno es inválido. */
export function contraste(hexA: string, hexB: string): number {
  const a = parseHex(hexA);
  const b = parseHex(hexB);
  if (!a || !b) return 0;
  const la = luminancia(a);
  const lb = luminancia(b);
  const claro = Math.max(la, lb);
  const oscuro = Math.min(la, lb);
  return (claro + 0.05) / (oscuro + 0.05);
}

/**
 * Color de texto legible sobre `hex`: blanco o negro, eligiendo el de mayor
 * contraste. Con negro puro el máximo de los dos siempre supera 4.5:1.
 */
export function colorTextoSobre(hex: string): string {
  if (!parseHex(hex)) return "#000000";
  return contraste(hex, "#ffffff") >= contraste(hex, "#000000")
    ? "#ffffff"
    : "#000000";
}

/** Mezcla un color hacia negro (ratio 0..1). Ratio alto = más oscuro. */
export function oscurecerHex(hex: string, ratio: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const r = Math.min(1, Math.max(0, ratio));
  return aHex([rgb[0] * (1 - r), rgb[1] * (1 - r), rgb[2] * (1 - r)]);
}

/** Mezcla un color hacia blanco (ratio 0..1). Ratio alto = más claro. */
export function aclararHex(hex: string, ratio: number): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  const r = Math.min(1, Math.max(0, ratio));
  return aHex([
    rgb[0] + (255 - rgb[0]) * r,
    rgb[1] + (255 - rgb[1]) * r,
    rgb[2] + (255 - rgb[2]) * r,
  ]);
}

/** Color de marca válido o el violeta por defecto. */
export function colorMarca(color: string | null | undefined): string {
  const valor = (color ?? "").trim();
  return parseHex(valor) ? valor.toLowerCase() : COLOR_MARCA_DEFAULT;
}
