// features/config/components/ReservasOnlineConfig.test.tsx
//
// "Compartir reservas" solo se muestra con el interruptor encendido: link
// copiable, WhatsApp sin destinatario y QR generado con `qrcode`.

import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/features/config/actions/config", () => ({
  guardarReservasOnline: vi.fn(),
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));
vi.mock("qrcode", () => ({
  default: {
    toDataURL: vi.fn().mockResolvedValue("data:image/png;base64,QR"),
  },
}));

import { mensajeCompartirReservas } from "@/lib/domain/mensajes";
import { ReservasOnlineConfig } from "./ReservasOnlineConfig";

describe("ReservasOnlineConfig — Compartir reservas", () => {
  it("con el interruptor apagado NO muestra el bloque de compartir", () => {
    render(
      <ReservasOnlineConfig
        slug="peluqueria-lum"
        activo={false}
        habilitacion={{ ok: true }}
      />,
    );

    expect(screen.queryByText("Compartir reservas")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Copiar link" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("link", { name: "Compartir por WhatsApp" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Descargar QR" }),
    ).not.toBeInTheDocument();
  });

  it("activado: muestra link, botones y QR con el slug del negocio", async () => {
    render(
      <ReservasOnlineConfig
        slug="peluqueria-lum"
        activo
        habilitacion={{ ok: true }}
      />,
    );

    const linkEsperado = `${window.location.origin}/peluqueria-lum/reservar`;
    await waitFor(() =>
      expect(screen.getByText(linkEsperado)).toBeInTheDocument(),
    );
    expect(
      screen.getByRole("heading", { name: "Compartir reservas" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Copiar link" })).toBeEnabled();

    const wa = screen.getByRole("link", {
      name: "Compartir por WhatsApp",
    });
    const mensaje = mensajeCompartirReservas(linkEsperado);
    expect(wa).toHaveAttribute(
      "href",
      `https://wa.me/?text=${encodeURIComponent(mensaje)}`,
    );

    const qr = await screen.findByAltText(
      "Código QR para reservar turno online",
    );
    expect(qr).toHaveAttribute("src", "data:image/png;base64,QR");
    expect(screen.getByRole("button", { name: "Descargar QR" })).toBeEnabled();
    expect(
      screen.getByText(
        "Imprimilo y pegalo en el local, o mandalo por WhatsApp.",
      ),
    ).toBeInTheDocument();
  });
});
