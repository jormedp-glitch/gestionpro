// features/config/components/ConfigNegocio.tsx
//
// Pantalla de configuración pública del negocio (solo owner). Mobile-first:
// una columna, labels visibles y textos en español rioplatense. Guarda en
// `negocios.config` vía Server Action; si la columna no existe todavía, la
// acción devuelve un mensaje claro con el SQL pendiente.

"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { useActionState } from "react";
import {
  guardarConfig,
  type ConfigActionResult,
} from "@/features/config/actions/config";
import { SubirArchivo } from "@/features/media/components/SubirArchivo";
import {
  esColorHex,
  type ConfigNegocio as ConfigNegocioData,
} from "@/lib/domain/config-negocio";
import { telefonoIncompleto } from "@/lib/domain/wa";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { Input } from "@/lib/ui/input";
import { toast, Toaster } from "@/lib/ui/toast";

function Campo({
  etiqueta,
  htmlFor,
  ayuda,
  children,
}: {
  etiqueta: string;
  htmlFor: string;
  ayuda?: string;
  children: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-1">
      <label
        htmlFor={htmlFor}
        className="text-xs font-medium text-muted-foreground"
      >
        {etiqueta}
      </label>
      {children}
      {ayuda && <p className="m-0 text-xs text-muted-foreground">{ayuda}</p>}
    </div>
  );
}

export function ConfigNegocio({
  slug,
  config,
}: {
  slug: string;
  config: ConfigNegocioData | null;
}) {
  const [state, formAction, pending] = useActionState(guardarConfig, {
    ok: false,
  } as ConfigActionResult);
  const [form, setForm] = useState<ConfigNegocioData>(
    config ?? {
      whatsapp: "",
      alias: "",
      titular: "",
      logoUrl: "",
      color: "",
      direccion: "",
      portadaUrl: "",
    },
  );
  const manejado = useRef(false);

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    toast("Configuración guardada ✓", { duration: 3000 });
  }, [state]);

  function setCampo<K extends keyof ConfigNegocioData>(
    campo: K,
    valor: ConfigNegocioData[K],
  ) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  const telIncompleto = telefonoIncompleto(form.whatsapp);
  const aliasConEspacios = form.alias !== "" && /\s/.test(form.alias);
  const colorInvalido = form.color !== "" && !esColorHex(form.color);

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <h1 className="mb-1 font-serif text-[1.6rem]">⚙️ Configuración</h1>
      <p className="mb-5 text-sm text-muted-foreground">
        Estos datos se muestran a tus clientes en el portal y el seguimiento.
      </p>

      <Card className="p-4 sm:p-6">
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="slug" value={slug} />

          <div>
            <h2 className="m-0 font-serif text-[1.3rem]">
              🏪 Datos del negocio
            </h2>
            <p className="m-0 mt-1 text-sm text-muted-foreground">
              Contacto, transferencias, logo, portada y color de tu negocio.
            </p>
          </div>

          <Campo
            etiqueta="WhatsApp del negocio"
            htmlFor="config-whatsapp"
            ayuda="Con este número los clientes te escriben desde el portal y el seguimiento."
          >
            <Input
              id="config-whatsapp"
              name="whatsapp"
              placeholder="11 5555-1234"
              inputMode="tel"
              value={form.whatsapp}
              onChange={(e) => setCampo("whatsapp", e.target.value)}
            />
            {telIncompleto && (
              <p className="m-0 text-xs text-amber-700 dark:text-amber-400">
                Revisá el número: parece incompleto.
              </p>
            )}
          </Campo>

          <Campo
            etiqueta="Alias / CBU"
            htmlFor="config-alias"
            ayuda="Para que te transfieran. Sin espacios."
          >
            <Input
              id="config-alias"
              name="alias"
              placeholder="mi.negocio.mp"
              value={form.alias}
              onChange={(e) => setCampo("alias", e.target.value)}
            />
            {aliasConEspacios && (
              <p className="m-0 text-xs text-red-600 dark:text-red-400">
                El alias/CBU no puede tener espacios.
              </p>
            )}
          </Campo>

          <Campo
            etiqueta="Nombre del titular"
            htmlFor="config-titular"
            ayuda="Titular de la cuenta a la que transfieren."
          >
            <Input
              id="config-titular"
              name="titular"
              placeholder="Ana Pérez"
              value={form.titular}
              onChange={(e) => setCampo("titular", e.target.value)}
            />
          </Campo>

          <Campo
            etiqueta="Dirección"
            htmlFor="config-direccion"
            ayuda="Se incluye en los recordatorios de turno por WhatsApp."
          >
            <Input
              id="config-direccion"
              name="direccion"
              placeholder="San Martín 123"
              value={form.direccion}
              onChange={(e) => setCampo("direccion", e.target.value)}
            />
          </Campo>

          <Campo
            etiqueta="Logo (URL)"
            htmlFor="config-logo"
            ayuda="Pegá la URL pública de una imagen (https://...)."
          >
            <Input
              id="config-logo"
              name="logoUrl"
              placeholder="https://..."
              value={form.logoUrl}
              onChange={(e) => setCampo("logoUrl", e.target.value)}
            />
            <SubirArchivo
              slug={slug}
              categoria="imagen"
              valor={form.logoUrl}
              onCambio={(url) => setCampo("logoUrl", url)}
              etiqueta="logo"
            />
          </Campo>

          <Campo
            etiqueta="Imagen de portada (URL)"
            htmlFor="config-portada"
            ayuda="Opcional. Se muestra como cabecera del portal. Debe ser https://."
          >
            <Input
              id="config-portada"
              name="portadaUrl"
              placeholder="https://..."
              value={form.portadaUrl}
              onChange={(e) => setCampo("portadaUrl", e.target.value)}
            />
            <SubirArchivo
              slug={slug}
              categoria="imagen"
              valor={form.portadaUrl}
              onCambio={(url) => setCampo("portadaUrl", url)}
              etiqueta="portada"
            />
          </Campo>

          <Campo
            etiqueta="Color principal"
            htmlFor="config-color"
            ayuda="Se usa en el encabezado del portal. Formato #RRGGBB."
          >
            <div className="flex items-center gap-2">
              <input
                type="color"
                aria-label="Elegir color"
                value={esColorHex(form.color) ? form.color : "#A78BFA"}
                onChange={(e) => setCampo("color", e.target.value)}
                className="h-9 w-12 cursor-pointer rounded-md border border-input bg-background"
              />
              <Input
                id="config-color"
                name="color"
                placeholder="#A78BFA"
                value={form.color}
                onChange={(e) => setCampo("color", e.target.value)}
                className="flex-1"
              />
            </div>
            {colorInvalido && (
              <p className="m-0 text-xs text-red-600 dark:text-red-400">
                Usá un hex válido (ej: #A78BFA).
              </p>
            )}
          </Campo>

          {!state.ok && state.error && (
            <p
              role="alert"
              className="m-0 text-sm text-red-600 dark:text-red-400"
            >
              {state.error}
            </p>
          )}

          <div className="mt-2 flex justify-end">
            <Button
              type="submit"
              variant="accent"
              disabled={pending}
              className="rounded-[10px] font-bold"
            >
              {pending ? "Guardando..." : "Guardar datos del negocio"}
            </Button>
          </div>
        </form>
      </Card>

      <Toaster />
    </div>
  );
}
