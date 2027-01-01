// features/reservas/components/TurnstileWidget.tsx
//
// Widget de Cloudflare Turnstile para el paso "Tus datos" del wizard público
// (Ronda 12). Render explícito con tema claro fijo (no depende del modo oscuro
// del dispositivo). Carga el script oficial una sola vez y avisa al padre:
// token listo, token vencido (se pide reset) o error (script bloqueado, etc.).

"use client";

import { useEffect, useRef } from "react";

type TurnstileApi = {
  render: (elemento: HTMLElement, opciones: Record<string, unknown>) => string;
  reset: (id?: string) => void;
  remove: (id?: string) => void;
};

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

const TURNSTILE_SCRIPT =
  "https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit";

/** Un solo widget por montaje (`key` distinto = challenge nuevo). */
export function TurnstileWidget({
  siteKey,
  onToken,
  onExpire,
  onError,
}: {
  siteKey: string;
  /** Token nuevo (o "" cuando vence/falla). */
  onToken: (token: string) => void;
  /** El token expiró: el padre debe pedir un challenge nuevo. */
  onExpire?: () => void;
  /** No se pudo cargar/correr el widget (script bloqueado, error de red). */
  onError?: () => void;
}) {
  const contenedorRef = useRef<HTMLDivElement | null>(null);
  const widgetRef = useRef<string | null>(null);
  const callbacksRef = useRef({ onToken, onExpire, onError });

  // Mantiene los callbacks al día sin escribirlos en el render.
  useEffect(() => {
    callbacksRef.current = { onToken, onExpire, onError };
  }, [onToken, onExpire, onError]);

  useEffect(() => {
    let vigente = true;

    const quitarWidget = () => {
      if (widgetRef.current !== null) {
        window.turnstile?.remove(widgetRef.current);
        widgetRef.current = null;
      }
    };

    const montarWidget = () => {
      if (!vigente || widgetRef.current !== null) return;
      const contenedor = contenedorRef.current;
      const api = window.turnstile;
      if (!contenedor || !api) return;
      widgetRef.current = api.render(contenedor, {
        sitekey: siteKey,
        // Tema claro fijo: el widget queda legible aunque el dispositivo esté
        // en modo oscuro (la página pública también fuerza light).
        theme: "light",
        callback: (token: string) => {
          if (vigente) callbacksRef.current.onToken(token);
        },
        "expired-callback": () => {
          if (!vigente) return;
          callbacksRef.current.onToken("");
          callbacksRef.current.onExpire?.();
        },
        "error-callback": () => {
          if (!vigente) return;
          callbacksRef.current.onToken("");
          callbacksRef.current.onError?.();
        },
      });
    };

    if (window.turnstile) {
      montarWidget();
      return () => {
        vigente = false;
        quitarWidget();
      };
    }

    const selector = 'script[data-turnstile="api"]';
    let script = document.querySelector<HTMLScriptElement>(selector);
    if (!script) {
      script = document.createElement("script");
      script.src = TURNSTILE_SCRIPT;
      script.async = true;
      script.defer = true;
      script.dataset.turnstile = "api";
      document.head.appendChild(script);
    }

    const alCargar = () => montarWidget();
    const alFallar = () => {
      if (vigente) {
        callbacksRef.current.onToken("");
        callbacksRef.current.onError?.();
      }
    };
    script.addEventListener("load", alCargar);
    script.addEventListener("error", alFallar);

    return () => {
      vigente = false;
      script?.removeEventListener("load", alCargar);
      script?.removeEventListener("error", alFallar);
      quitarWidget();
    };
  }, [siteKey]);

  return <div ref={contenedorRef} data-testid="turnstile-widget" />;
}
