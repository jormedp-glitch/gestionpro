// lib/domain/compartir-reservas.test.ts
//
// "Compartir reservas" (Configuración → Reservas online): armado del link
// público, mensaje de WhatsApp con el link y deep link sin destinatario.

import { describe, expect, it } from "vitest";
import { mensajeCompartirReservas } from "./mensajes";
import { esRutaPublica, rutaReservasPublica } from "./rutas-publicas";
import { buildWhatsAppShareLink } from "./wa";

describe("rutaReservasPublica", () => {
  it("arma /[slug]/reservar con el slug del negocio", () => {
    expect(rutaReservasPublica("peluqueria-lum")).toBe(
      "/peluqueria-lum/reservar",
    );
    expect(rutaReservasPublica("qa-ana-profe")).toBe("/qa-ana-profe/reservar");
    expect(esRutaPublica(rutaReservasPublica("peluqueria-lum"))).toBe(true);
  });
});

describe("mensajeCompartirReservas", () => {
  it("incluye el link de reservas en el texto de WhatsApp", () => {
    const link = `https://gestionpro.example${rutaReservasPublica("peluqueria-lum")}`;
    const mensaje = mensajeCompartirReservas(link);
    expect(mensaje).toBe(
      `¡Ya podés reservar tu turno online! Entrá a este link, elegí servicio, día y horario, y te confirmamos al instante: ${link}`,
    );
    expect(mensaje).toContain(link);
  });
});

describe("buildWhatsAppShareLink", () => {
  it("arma wa.me sin número destino y con el mensaje codificado", () => {
    const mensaje = mensajeCompartirReservas(
      "https://gestionpro.example/peluqueria-lum/reservar",
    );
    const url = buildWhatsAppShareLink(mensaje);
    expect(url).toBe(`https://wa.me/?text=${encodeURIComponent(mensaje)}`);
    expect(url.startsWith("https://wa.me/?text=")).toBe(true);
    // Sin número destino: el dueño elige el contacto en WhatsApp.
    expect(url).not.toMatch(/wa\.me\/\d/);
  });
});
