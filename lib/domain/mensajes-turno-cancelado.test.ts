// lib/domain/mensajes-turno-cancelado.test.ts
//
// Ronda 10: mensaje de WhatsApp prearmado para avisar al cliente que su turno
// fue cancelado (el dueño lo abre desde la agenda al anular).

import { describe, expect, it } from "vitest";
import { mensajeTurnoCancelado } from "./mensajes";

describe("mensajeTurnoCancelado", () => {
  it("incluye negocio, cliente, fecha, hora y profesional si existe", () => {
    const texto = mensajeTurnoCancelado(
      "Pelu Test",
      "Ana",
      "05/10/2026",
      "10:30",
      "Ciro",
    );
    expect(texto).toContain("Hola Ana");
    expect(texto).toContain("*Pelu Test*");
    expect(texto).toContain("05/10/2026");
    expect(texto).toContain("10:30hs");
    expect(texto).toContain("con Ciro");
    expect(texto.toLowerCase()).toContain("cancelado");
  });

  it("sin profesional no agrega 'con ...'", () => {
    const texto = mensajeTurnoCancelado(
      "Pelu Test",
      "Ana",
      "05/10/2026",
      "10:30",
    );
    expect(texto).not.toContain(" con ");
  });
});
