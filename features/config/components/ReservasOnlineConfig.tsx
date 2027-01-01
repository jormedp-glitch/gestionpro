// features/config/components/ReservasOnlineConfig.tsx
//
// Interruptor "Reservas online" en Config (Ronda 10, solo owner; la page
// exige requireOwner). Apagado por defecto. No se puede encender si faltan
// horarios de atención configurados o no hay al menos un servicio activo: se
// muestra el motivo. Guarda booleano JSON real (true/false) en
// `negocios.config.reservas_online` vía Server Action.
//
// Con el interruptor activado muestra "Compartir reservas": copiar link,
// compartir por WhatsApp y QR descargable (generado en el navegador con
// `qrcode`, sin servicios externos).

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import { useRouter } from "next/navigation";
import {
  guardarReservasOnline,
  type ConfigActionResult,
} from "@/features/config/actions/config";
import {
  desbloquearTelefono,
  type BloqueoActionResult,
} from "@/features/reservas/actions/bloqueados";
import type { TelefonoBloqueado } from "@/features/reservas/data/bloqueados";
import type { ResultadoHabilitacionReservas } from "@/lib/domain/reservas";
import { mensajeCompartirReservas } from "@/lib/domain/mensajes";
import { rutaReservasPublica } from "@/lib/domain/rutas-publicas";
import { buildWhatsAppShareLink } from "@/lib/domain/wa";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { cn } from "@/lib/ui/utils";

function CompartirReservas({ slug }: { slug: string }) {
  const [origen, setOrigen] = useState("");
  const [copiado, setCopiado] = useState(false);
  const [qrDataUrl, setQrDataUrl] = useState("");
  const linkRef = useRef<HTMLSpanElement>(null);
  const timeoutRef = useRef<number | null>(null);

  useEffect(() => {
    setOrigen(window.location.origin);
    return () => {
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
    };
  }, []);

  const link = origen ? `${origen}${rutaReservasPublica(slug)}` : "";
  const mensaje = link ? mensajeCompartirReservas(link) : "";
  const waUrl = mensaje ? buildWhatsAppShareLink(mensaje) : undefined;

  useEffect(() => {
    if (!link) return;
    let vigente = true;
    import("qrcode")
      .then((mod) =>
        mod.default.toDataURL(link, {
          width: 1024,
          margin: 4,
          color: { dark: "#000000", light: "#FFFFFF" },
        }),
      )
      .then((dataUrl) => {
        if (vigente) setQrDataUrl(dataUrl);
      })
      .catch((error) => {
        console.error("[ReservasOnlineConfig] QR:", error);
      });
    return () => {
      vigente = false;
    };
  }, [link]);

  async function copiarLink() {
    if (!link) return;
    try {
      if (!navigator.clipboard?.writeText) {
        throw new Error("Clipboard no disponible");
      }
      await navigator.clipboard.writeText(link);
      setCopiado(true);
      if (timeoutRef.current !== null) {
        window.clearTimeout(timeoutRef.current);
      }
      timeoutRef.current = window.setTimeout(() => setCopiado(false), 2000);
    } catch {
      // Fallback: seleccionar el texto del link para copiarlo a mano.
      const nodo = linkRef.current;
      if (!nodo) return;
      const rango = document.createRange();
      rango.selectNodeContents(nodo);
      const seleccion = window.getSelection();
      seleccion?.removeAllRanges();
      seleccion?.addRange(rango);
    }
  }

  function descargarQr() {
    if (!qrDataUrl) return;
    const enlace = document.createElement("a");
    enlace.href = qrDataUrl;
    enlace.download = `qr-reservas-${slug}.png`;
    document.body.appendChild(enlace);
    enlace.click();
    enlace.remove();
  }

  return (
    <section
      className="mt-5 border-t border-border pt-4"
      aria-labelledby="compartir-reservas-titulo"
    >
      <h3
        id="compartir-reservas-titulo"
        className="m-0 font-serif text-[1.1rem]"
      >
        Compartir reservas
      </h3>
      <p className="m-0 mt-1 text-sm text-muted-foreground">
        Pasale el link a tus clientes para que reserven solos.
      </p>

      <p className="mt-3 break-all rounded-lg border border-border bg-muted/40 px-3 py-2 text-xs text-muted-foreground">
        <span ref={linkRef}>{link}</span>
      </p>

      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
        <Button
          type="button"
          variant="outline"
          onClick={copiarLink}
          disabled={!link}
          className="min-h-11 rounded-[10px] font-bold"
        >
          {copiado ? "¡Link copiado!" : "Copiar link"}
        </Button>
        <a
          href={waUrl}
          target="_blank"
          rel="noreferrer"
          aria-disabled={!waUrl}
          className={cn(
            "inline-flex min-h-11 items-center justify-center rounded-[10px] border border-green-500/30 bg-green-500/10 px-4 text-sm font-bold text-green-700 no-underline transition-colors hover:bg-green-500/20 dark:text-green-400",
            !waUrl && "pointer-events-none opacity-50",
          )}
        >
          Compartir por WhatsApp
        </a>
        <Button
          type="button"
          variant="outline"
          onClick={descargarQr}
          disabled={!qrDataUrl}
          className="min-h-11 rounded-[10px] font-bold"
        >
          Descargar QR
        </Button>
      </div>

      <div className="mt-4 flex flex-col items-center gap-2">
        {qrDataUrl ? (
          <img
            src={qrDataUrl}
            alt="Código QR para reservar turno online"
            width={180}
            height={180}
            className="size-[180px] rounded-xl border border-border bg-white p-2"
          />
        ) : (
          <div
            className="size-[180px] animate-pulse rounded-xl border border-dashed border-border bg-muted/40"
            aria-hidden="true"
          />
        )}
        <p className="m-0 text-center text-xs text-muted-foreground">
          Imprimilo y pegalo en el local, o mandalo por WhatsApp.
        </p>
      </div>
    </section>
  );
}

function BotonDesbloquear({
  slug,
  id,
  onDone,
}: {
  slug: string;
  id: string;
  onDone: () => void;
}) {
  const [state, formAction, pending] = useActionState(desbloquearTelefono, {
    ok: false,
  } as BloqueoActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onDone();
  }, [state, onDone]);

  return (
    <form action={formAction}>
      <input type="hidden" name="slug" value={slug} />
      <input type="hidden" name="id" value={id} />
      <button
        type="submit"
        disabled={pending}
        className="min-h-9 cursor-pointer rounded-lg border border-border bg-background px-3 text-xs font-medium text-foreground transition-colors hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none disabled:cursor-not-allowed disabled:opacity-40"
      >
        {pending ? "Desbloqueando…" : "Desbloquear"}
      </button>
    </form>
  );
}

function TelefonosBloqueados({
  slug,
  telefonos,
}: {
  slug: string;
  telefonos: TelefonoBloqueado[];
}) {
  const router = useRouter();
  return (
    <section
      className="mt-5 border-t border-border pt-4"
      aria-labelledby="telefonos-bloqueados-titulo"
    >
      <h3
        id="telefonos-bloqueados-titulo"
        className="m-0 font-serif text-[1.1rem]"
      >
        Teléfonos bloqueados
      </h3>
      <p className="m-0 mt-1 text-sm text-muted-foreground">
        Estos teléfonos no pueden hacer reservas online en este negocio.
      </p>
      <ul className="mt-3 flex list-none flex-col gap-2 p-0">
        {telefonos.map((item) => (
          <li
            key={item.id}
            className="flex items-center justify-between gap-3 rounded-lg border border-border px-3 py-2"
          >
            <span className="text-sm font-medium">{item.telefono}</span>
            <BotonDesbloquear
              slug={slug}
              id={item.id}
              onDone={() => router.refresh()}
            />
          </li>
        ))}
      </ul>
    </section>
  );
}

export function ReservasOnlineConfig({
  slug,
  activo,
  habilitacion,
  telefonosBloqueados = [],
}: {
  slug: string;
  activo: boolean;
  habilitacion: ResultadoHabilitacionReservas;
  /** Teléfonos bloqueados del negocio (Ronda 12). */
  telefonosBloqueados?: TelefonoBloqueado[];
}) {
  const router = useRouter();
  const [state, formAction, pending] = useActionState(guardarReservasOnline, {
    ok: false,
  } as ConfigActionResult);
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    router.refresh();
  }, [state, router]);

  const puedeEncender = habilitacion.ok;
  const bloqueado = !activo && !puedeEncender;

  return (
    <div className="mx-auto max-w-2xl px-4 pb-6">
      <Card className="p-4 sm:p-6">
        <div className="mb-1 flex flex-wrap items-center gap-2">
          <h2 className="m-0 font-serif text-[1.3rem]">📅 Reservas online</h2>
          <span
            className={cn(
              "rounded-full px-2 py-0.5 text-xs font-medium",
              activo
                ? "bg-emerald-500/15 text-emerald-700 dark:text-emerald-400"
                : "bg-muted text-muted-foreground",
            )}
          >
            {activo ? "Activado" : "Desactivado"}
          </span>
        </div>
        <p className="m-0 mt-1 text-sm text-muted-foreground">
          Tus clientes reservan solos desde tu página pública. Apagado por
          defecto: mientras no lo actives, nadie puede reservar.
        </p>

        <form action={formAction} className="mt-4">
          <input type="hidden" name="slug" value={slug} />
          <input type="hidden" name="activar" value={activo ? "0" : "1"} />
          <Button
            type="submit"
            variant={activo ? "outline" : "accent"}
            disabled={pending || bloqueado}
            className="rounded-[10px] font-bold"
          >
            {pending
              ? "Guardando…"
              : activo
                ? "Apagar reservas online"
                : "Activar reservas online"}
          </Button>
        </form>

        {bloqueado && !habilitacion.ok && (
          <p
            role="status"
            className="m-0 mt-3 rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-2 text-sm text-amber-700 dark:text-amber-400"
          >
            Para activar las reservas online: {habilitacion.mensaje}
          </p>
        )}
        {activo && (
          <p className="m-0 mt-3 text-xs text-muted-foreground">
            Tus clientes entran desde <code>{rutaReservasPublica(slug)}</code>.
          </p>
        )}
        {activo && <CompartirReservas slug={slug} />}
        {telefonosBloqueados.length > 0 && (
          <TelefonosBloqueados slug={slug} telefonos={telefonosBloqueados} />
        )}
        {state.error && (
          <p
            role="alert"
            className="m-0 mt-3 text-sm text-red-600 dark:text-red-400"
          >
            {state.error}
          </p>
        )}
      </Card>
    </div>
  );
}
