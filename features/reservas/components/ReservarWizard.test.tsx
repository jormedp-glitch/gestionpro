// features/reservas/components/ReservarWizard.test.tsx
//
// Tests de render del paso "Día y hora" (rediseño Ronda 10): esqueleto
// mientras carga, día seleccionado automáticamente con estados de la tira,
// horarios libres agrupados por franja, atajo de primer turno libre y mensaje
// cuando no hay horarios en 30 días.

import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { mockObtenerDisponibilidad, mockCrearReserva, mockPush } = vi.hoisted(
  () => ({
    mockObtenerDisponibilidad: vi.fn(),
    mockCrearReserva: vi.fn(),
    mockPush: vi.fn(),
  }),
);

vi.mock("@/features/reservas/actions/reservas", () => ({
  crearReserva: mockCrearReserva,
  obtenerDisponibilidad: mockObtenerDisponibilidad,
}));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

import { CONFIG_RESERVAS } from "@/lib/domain/reservas";
import type { Horarios } from "@/lib/domain/horarios";
import { ReservarWizard } from "./ReservarWizard";

const HOY = "2026-12-30"; // miércoles
const FECHA_MAX = "2027-01-29";

// Lunes a sábado abiertos 09-20; domingo cerrado.
const HORARIOS: Horarios = {
  dias: {
    "0": { abierto: false },
    "1": { abierto: true, desde: "09:00", hasta: "20:00" },
    "2": { abierto: true, desde: "09:00", hasta: "20:00" },
    "3": { abierto: true, desde: "09:00", hasta: "20:00" },
    "4": { abierto: true, desde: "09:00", hasta: "20:00" },
    "5": { abierto: true, desde: "09:00", hasta: "20:00" },
    "6": { abierto: true, desde: "09:00", hasta: "20:00" },
  },
};

const SERVICIO = {
  id: "s1",
  nombre: "Sesión 1 a 1",
  duracion_min: 60,
  precio: 5000,
};

function renderWizard(turnstileSiteKey: string | null = null) {
  return render(
    <ReservarWizard
      slug="profe-test"
      servicios={[SERVICIO]}
      profesionales={[]}
      config={CONFIG_RESERVAS.profesor}
      horarios={HORARIOS}
      fechaMin={HOY}
      fechaMax={FECHA_MAX}
      turnstileSiteKey={turnstileSiteKey}
    />,
  );
}

async function irADiaYHora(user: ReturnType<typeof userEvent.setup>) {
  await user.click(screen.getByRole("button", { name: /Sesión 1 a 1/ }));
  await user.click(screen.getByRole("button", { name: "Continuar" }));
}

beforeEach(() => {
  vi.clearAllMocks();
  mockCrearReserva.mockResolvedValue({ ok: true });
});

afterEach(() => {
  delete (window as { turnstile?: unknown }).turnstile;
  document.querySelector('script[data-turnstile="api"]')?.remove();
});

describe("ReservarWizard — paso Día y hora", () => {
  it("mientras carga muestra esqueleto en la tira de días", async () => {
    mockObtenerDisponibilidad.mockImplementation(() => new Promise(() => {}));
    const user = userEvent.setup();
    renderWizard();

    await irADiaYHora(user);

    // Días base-aptos de la semana (mié 30 a sáb 02): los pasados y el
    // domingo cerrado no se consultan.
    expect(await screen.findAllByLabelText("Cargando día")).toHaveLength(6);
  });

  it("día seleccionado automáticamente: estados, horarios agrupados, atajo y barra fija", async () => {
    mockObtenerDisponibilidad.mockImplementation(
      async (entrada: { fecha: string }) => {
        if (entrada.fecha === "2026-12-31") {
          return {
            ok: true,
            horarios: [
              { hora: "09:00", libre: true },
              { hora: "11:30", libre: true },
              { hora: "14:30", libre: true },
              { hora: "20:00", libre: true },
              { hora: "10:00", libre: false },
            ],
          };
        }
        return { ok: true, horarios: [] };
      },
    );
    const user = userEvent.setup();
    renderWizard();

    await irADiaYHora(user);

    // Se selecciona solo el primer día con horarios libres (jue 31/12).
    const jueves = await screen.findByRole("button", {
      name: "jue 31/12, seleccionado",
    });
    expect(jueves).toHaveAttribute("aria-pressed", "true");

    // La tira arranca en hoy: no muestra días pasados.
    expect(
      screen.queryByRole("button", { name: /28\/12/ }),
    ).not.toBeInTheDocument();
    // Estados de la tira con motivo.
    expect(
      screen.getByRole("button", { name: "mié 30/12, completo" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "dom 03/01, cerrado" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Semana anterior" }),
    ).toBeDisabled();
    expect(
      screen.getByRole("button", { name: "Semana siguiente" }),
    ).toBeEnabled();
    // La ventana cruza diciembre y enero.
    expect(screen.getByText("Dic 2026 – Ene 2027")).toBeInTheDocument();

    // Horarios: solo libres, agrupados por franja y en formato 24 hs.
    expect(screen.getByText("Mañana")).toBeInTheDocument();
    expect(screen.getByText("Tarde")).toBeInTheDocument();
    expect(screen.getByText("Noche")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "09:00 hs" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "11:30 hs" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "14:30 hs" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "20:00 hs" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "10:00 hs" }),
    ).not.toBeInTheDocument();

    // Barra resumen fija: sin hora elegida, Continuar deshabilitado.
    expect(
      screen.getByText("jue 31/12 · Elegí un horario"),
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();

    // Atajo "Primer turno libre" selecciona día y hora con un toque.
    const atajo = screen.getByRole("button", {
      name: /Primer turno libre: jue 31\/12 a las 09:00/,
    });
    await user.click(atajo);
    expect(screen.getByRole("button", { name: "09:00 hs" })).toHaveAttribute(
      "aria-pressed",
      "true",
    );
    expect(screen.getByText("jue 31/12 a las 09:00")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuar" })).toBeEnabled();

    // Elegir otro horario actualiza la barra y permite continuar a datos.
    await user.click(screen.getByRole("button", { name: "14:30 hs" }));
    expect(screen.getByText("jue 31/12 a las 14:30")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Continuar" }));

    expect(
      screen.getByRole("heading", { name: "Tus datos" }),
    ).toBeInTheDocument();
    expect(document.querySelector('input[name="fecha"]')).toHaveValue(
      "2026-12-31",
    );
    expect(document.querySelector('input[name="hora"]')).toHaveValue("14:30");
  });

  it("sin horarios en los próximos 30 días muestra el mensaje claro", async () => {
    mockObtenerDisponibilidad.mockResolvedValue({
      ok: true,
      horarios: [],
    });
    const user = userEvent.setup();
    renderWizard();

    await irADiaYHora(user);

    await waitFor(
      () =>
        expect(
          screen.getByText(
            "Por ahora no hay horarios disponibles. Probá más adelante o consultá directo con el local.",
          ),
        ).toBeInTheDocument(),
      { timeout: 3000 },
    );
    expect(screen.getByRole("button", { name: "Continuar" })).toBeDisabled();
  });
});

async function irATusDatos(user: ReturnType<typeof userEvent.setup>) {
  mockObtenerDisponibilidad.mockImplementation(
    async (entrada: { fecha: string }) => {
      if (entrada.fecha === "2026-12-31") {
        return { ok: true, horarios: [{ hora: "09:00", libre: true }] };
      }
      return { ok: true, horarios: [] };
    },
  );
  await user.click(screen.getByRole("button", { name: /Sesión 1 a 1/ }));
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  await screen.findByRole("button", { name: "jue 31/12, seleccionado" });
  await user.click(await screen.findByRole("button", { name: "09:00 hs" }));
  await user.click(screen.getByRole("button", { name: "Continuar" }));
  expect(
    screen.getByRole("heading", { name: "Tus datos" }),
  ).toBeInTheDocument();
}

function instalarTurnstileFalso() {
  let opciones: Record<string, unknown> | null = null;
  const renderMock = vi.fn(
    (_elemento: HTMLElement, opts: Record<string, unknown>) => {
      opciones = opts;
      return "widget-1";
    },
  );
  const resetMock = vi.fn();
  const removeMock = vi.fn();
  (window as { turnstile?: unknown }).turnstile = {
    render: renderMock,
    reset: resetMock,
    remove: removeMock,
  };
  return { renderMock, resetMock, removeMock, opciones: () => opciones };
}

describe("ReservarWizard — Turnstile (Ronda 12)", () => {
  it("sin site key (modo desactivado): no muestra widget y Confirmar reserva queda habilitado", async () => {
    const user = userEvent.setup();
    renderWizard();

    await irATusDatos(user);

    expect(screen.queryByTestId("turnstile-widget")).not.toBeInTheDocument();
    expect(document.querySelector('input[name="turnstile_token"]')).toBeNull();
    expect(
      screen.getByRole("button", { name: "Confirmar reserva" }),
    ).toBeEnabled();
  });

  it("con site key: botón deshabilitado hasta el token; el token viaja en el form", async () => {
    const turnstile = instalarTurnstileFalso();
    mockCrearReserva.mockResolvedValue({ ok: true, token: "tok-1" });
    const user = userEvent.setup();
    renderWizard("site-key-test");

    await irATusDatos(user);

    expect(turnstile.renderMock).toHaveBeenCalledTimes(1);
    expect(turnstile.renderMock.mock.calls[0][1]).toMatchObject({
      sitekey: "site-key-test",
      theme: "light",
    });
    const boton = screen.getByRole("button", { name: "Confirmar reserva" });
    expect(boton).toBeDisabled();

    act(() => {
      (turnstile.opciones() as { callback: (token: string) => void }).callback(
        "token-xyz",
      );
    });

    expect(boton).toBeEnabled();
    expect(document.querySelector('input[name="turnstile_token"]')).toHaveValue(
      "token-xyz",
    );

    await act(async () => {
      boton
        .closest("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });
    await waitFor(() => expect(mockCrearReserva).toHaveBeenCalled());
    const [, formData] = mockCrearReserva.mock.calls[0] as [unknown, FormData];
    expect(formData.get("turnstile_token")).toBe("token-xyz");
    await waitFor(() =>
      expect(mockPush).toHaveBeenCalledWith("/profe-test/turno/tok-1"),
    );
  });

  it("si el token expira: se limpia, el botón se deshabilita y pide un widget nuevo", async () => {
    const turnstile = instalarTurnstileFalso();
    const user = userEvent.setup();
    renderWizard("site-key-test");
    await irATusDatos(user);

    act(() => {
      (turnstile.opciones() as { callback: (token: string) => void }).callback(
        "token-1",
      );
    });
    expect(
      screen.getByRole("button", { name: "Confirmar reserva" }),
    ).toBeEnabled();

    act(() => {
      (turnstile.opciones() as { "expired-callback": () => void })[
        "expired-callback"
      ]();
    });

    expect(
      screen.getByRole("button", { name: "Confirmar reserva" }),
    ).toBeDisabled();
    expect(turnstile.removeMock).toHaveBeenCalledWith("widget-1");
    await waitFor(() => expect(turnstile.renderMock).toHaveBeenCalledTimes(2));
  });

  it("si el script no carga (bloqueado): mensaje claro y botón deshabilitado", async () => {
    const user = userEvent.setup();
    renderWizard("site-key-test");
    await irATusDatos(user);

    const script = document.querySelector('script[data-turnstile="api"]');
    expect(script).not.toBeNull();
    expect(script).toHaveAttribute(
      "src",
      "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit",
    );
    act(() => {
      script?.dispatchEvent(new Event("error"));
    });

    expect(screen.getByRole("alert")).toHaveTextContent(
      "No se pudo cargar la verificación anti-robot. Desactivá el bloqueador de anuncios y recargá la página.",
    );
    expect(
      screen.getByRole("button", { name: "Confirmar reserva" }),
    ).toBeDisabled();
  });

  it("si el servidor rechaza la verificación: muestra el error y resetea el widget", async () => {
    const turnstile = instalarTurnstileFalso();
    mockCrearReserva.mockResolvedValue({
      ok: false,
      motivo: "verificacion",
      error:
        "No pudimos verificar que sos una persona. Recargá la página y probá de nuevo.",
    });
    const user = userEvent.setup();
    renderWizard("site-key-test");
    await irATusDatos(user);

    act(() => {
      (turnstile.opciones() as { callback: (token: string) => void }).callback(
        "token-viejo",
      );
    });
    await act(async () => {
      screen
        .getByRole("button", { name: "Confirmar reserva" })
        .closest("form")
        ?.dispatchEvent(
          new Event("submit", { bubbles: true, cancelable: true }),
        );
    });

    await waitFor(() => expect(mockCrearReserva).toHaveBeenCalled());
    await waitFor(() => expect(turnstile.renderMock).toHaveBeenCalledTimes(2));
    expect(
      screen.getByRole("button", { name: "Confirmar reserva" }),
    ).toBeDisabled();
    expect(
      screen.getByText(/No pudimos verificar que sos una persona/),
    ).toBeInTheDocument();
  });
});
