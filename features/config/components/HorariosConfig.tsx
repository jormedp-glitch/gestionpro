// features/config/components/HorariosConfig.tsx
//
// Pantalla "Horarios de atención" (solo owner; la page exige requireOwner).
// Una fila por día (lunes a domingo): interruptor Abierto/Cerrado, Desde/Hasta
// de a 30 min y corte opcional. Guarda en `negocios.config.horarios` vía
// Server Action, que mergea la clave sin borrar el resto de la config.
// Mobile-first, consistente con el resto de Configuración.

"use client";

import { useEffect, useRef, useState } from "react";
import { useActionState } from "react";
import {
  guardarHorarios,
  type ConfigActionResult,
} from "@/features/config/actions/config";
import type {
  ClaveDia,
  HorarioCorte,
  HorarioDia,
  Horarios,
} from "@/lib/domain/horarios";
import { Button } from "@/lib/ui/button";
import { Card } from "@/lib/ui/card";
import { toast, Toaster } from "@/lib/ui/toast";
import { cn } from "@/lib/ui/utils";

/** Días en orden de pantalla: lunes a domingo. */
const DIAS_UI: ReadonlyArray<{ clave: ClaveDia; nombre: string }> = [
  { clave: "1", nombre: "Lunes" },
  { clave: "2", nombre: "Martes" },
  { clave: "3", nombre: "Miércoles" },
  { clave: "4", nombre: "Jueves" },
  { clave: "5", nombre: "Viernes" },
  { clave: "6", nombre: "Sábado" },
  { clave: "0", nombre: "Domingo" },
];

/** Opciones de hora cada 30 minutos (00:00 a 23:30). */
const HORAS_OPCIONES: readonly string[] = Array.from(
  { length: 48 },
  (_, indice) => {
    const minutos = indice * 30;
    const horas = Math.floor(minutos / 60);
    const resto = minutos % 60;
    return `${String(horas).padStart(2, "0")}:${String(resto).padStart(2, "0")}`;
  },
);

const DIA_DEFAULT: DiaEditable = {
  abierto: true,
  desde: "08:00",
  hasta: "20:00",
};

/** Estado editable por día (siempre con horas para poder reabrir el día). */
interface DiaEditable {
  abierto: boolean;
  desde: string;
  hasta: string;
  corte?: HorarioCorte;
}

type DiasEditable = Record<ClaveDia, DiaEditable>;

/**
 * Corte utilizable: HH:MM en ambos extremos y desde < hasta. Un corte vacío,
 * incompleto o en 00:00 (datos viejos/inválidos) se trata como "sin corte" para
 * no mostrar selectores vacíos ni dejar el checkbox tildado sin sentido.
 */
function corteValido(
  corte: HorarioCorte | undefined | null,
): HorarioCorte | undefined {
  if (!corte || typeof corte !== "object") return undefined;
  const desde = typeof corte.desde === "string" ? corte.desde.trim() : "";
  const hasta = typeof corte.hasta === "string" ? corte.hasta.trim() : "";
  if (!/^\d{2}:\d{2}$/.test(desde) || !/^\d{2}:\d{2}$/.test(hasta)) {
    return undefined;
  }
  if (desde >= hasta) return undefined;
  return { desde, hasta };
}

function clonarDia(dia: DiaEditable): DiaEditable {
  const corte = corteValido(dia.corte);
  return {
    abierto: dia.abierto,
    desde: dia.desde,
    hasta: dia.hasta,
    ...(corte ? { corte } : {}),
  };
}

function estadoInicial(horarios?: Horarios | null): DiasEditable {
  const dias = {} as DiasEditable;
  for (const { clave } of DIAS_UI) {
    const guardado = horarios?.dias?.[clave];
    if (!guardado) {
      dias[clave] = clonarDia({ ...DIA_DEFAULT });
      continue;
    }
    const corte = corteValido(guardado.corte);
    dias[clave] = {
      abierto: guardado.abierto,
      desde: guardado.desde ?? DIA_DEFAULT.desde,
      hasta: guardado.hasta ?? DIA_DEFAULT.hasta,
      ...(corte ? { corte } : {}),
    };
  }
  return dias;
}

/** Serializa el estado al modelo de config (día cerrado = { abierto: false }). */
function aHorarios(dias: DiasEditable): Horarios {
  const serializados = {} as Record<ClaveDia, HorarioDia>;
  for (const { clave } of DIAS_UI) {
    const dia = dias[clave];
    if (!dia.abierto) {
      serializados[clave] = { abierto: false };
      continue;
    }
    const corte = corteValido(dia.corte);
    serializados[clave] = {
      abierto: true,
      desde: dia.desde,
      hasta: dia.hasta,
      ...(corte ? { corte } : {}),
    };
  }
  return { dias: serializados };
}

function SelectorHora({
  etiqueta,
  valor,
  onCambio,
}: {
  etiqueta: string;
  valor: string;
  onCambio: (valor: string) => void;
}) {
  return (
    <label className="flex items-center gap-1 text-xs text-muted-foreground">
      {etiqueta}
      <select
        aria-label={etiqueta}
        value={valor}
        onChange={(e) => onCambio(e.target.value)}
        className="rounded-md border border-input bg-background px-2 py-1 text-sm text-foreground shadow-sm focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 focus-visible:outline-none"
      >
        {HORAS_OPCIONES.map((hora) => (
          <option key={hora} value={hora}>
            {hora}
          </option>
        ))}
      </select>
    </label>
  );
}

export function HorariosConfig({
  slug,
  horarios,
}: {
  slug: string;
  horarios?: Horarios | null;
}) {
  const [state, formAction, pending] = useActionState(guardarHorarios, {
    ok: false,
  } as ConfigActionResult);
  const [dias, setDias] = useState<DiasEditable>(() => estadoInicial(horarios));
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

  function actualizarDia(clave: ClaveDia, cambio: Partial<DiaEditable>) {
    setDias((prev) => ({ ...prev, [clave]: { ...prev[clave], ...cambio } }));
  }

  function cambiarCorte(clave: ClaveDia, activo: boolean) {
    setDias((prev) => {
      const actual = prev[clave];
      if (activo) {
        const corte = corteValido(actual.corte);
        return {
          ...prev,
          [clave]: {
            ...actual,
            corte: corte ?? { desde: "13:00", hasta: "15:00" },
          },
        };
      }
      const sinCorte: DiaEditable = {
        abierto: actual.abierto,
        desde: actual.desde,
        hasta: actual.hasta,
      };
      return { ...prev, [clave]: sinCorte };
    });
  }

  function actualizarCorte(clave: ClaveDia, cambio: Partial<HorarioCorte>) {
    setDias((prev) => {
      const actual = prev[clave];
      const corte = corteValido(actual.corte) ?? {
        desde: "13:00",
        hasta: "15:00",
      };
      return {
        ...prev,
        [clave]: { ...actual, corte: { ...corte, ...cambio } },
      };
    });
  }

  function copiarLunesAHabiles() {
    setDias((prev) => {
      const copia = clonarDia(prev["1"]);
      return {
        ...prev,
        "2": clonarDia(copia),
        "3": clonarDia(copia),
        "4": clonarDia(copia),
        "5": clonarDia(copia),
      };
    });
  }

  function cerrarDomingos() {
    setDias((prev) => ({
      ...prev,
      "0": { ...prev["0"], abierto: false },
    }));
  }

  return (
    <div className="mx-auto max-w-2xl px-4 py-6">
      <Card className="p-4 sm:p-6">
        <form action={formAction} className="flex flex-col gap-4">
          <input type="hidden" name="slug" value={slug} />
          <input
            type="hidden"
            name="horarios"
            value={JSON.stringify(aHorarios(dias))}
          />

          <div>
            <h2 className="m-0 font-serif text-[1.3rem]">
              🕐 Horarios de atención
            </h2>
            <p className="m-0 mt-1 text-sm text-muted-foreground">
              Definí en qué días y horarios atendés. Los turnos se ofrecen solo
              dentro de esta franja.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={copiarLunesAHabiles}
            >
              Copiar lunes a todos los días hábiles
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={cerrarDomingos}
            >
              Cerrar domingos
            </Button>
          </div>

          <div className="flex flex-col gap-3">
            {DIAS_UI.map(({ clave, nombre }) => {
              const dia = dias[clave];
              const corte = corteValido(dia.corte);
              return (
                <div
                  key={clave}
                  className="rounded-xl border border-border p-3"
                >
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="w-20 text-sm font-medium">{nombre}</span>
                    <button
                      type="button"
                      aria-pressed={dia.abierto}
                      aria-label={`${nombre}: ${dia.abierto ? "Abierto" : "Cerrado"}`}
                      onClick={() =>
                        actualizarDia(clave, { abierto: !dia.abierto })
                      }
                      className={cn(
                        "cursor-pointer rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                        dia.abierto
                          ? "border-emerald-400/40 bg-emerald-400/15 text-emerald-700 dark:text-emerald-400"
                          : "border-border bg-muted text-muted-foreground",
                      )}
                    >
                      {dia.abierto ? "Abierto" : "Cerrado"}
                    </button>

                    {dia.abierto && (
                      <>
                        <SelectorHora
                          etiqueta={`${nombre} desde`}
                          valor={dia.desde}
                          onCambio={(valor) =>
                            actualizarDia(clave, { desde: valor })
                          }
                        />
                        <SelectorHora
                          etiqueta={`${nombre} hasta`}
                          valor={dia.hasta}
                          onCambio={(valor) =>
                            actualizarDia(clave, { hasta: valor })
                          }
                        />
                      </>
                    )}
                  </div>

                  {dia.abierto && (
                    <div className="mt-2 flex flex-wrap items-center gap-2">
                      <label className="flex cursor-pointer items-center gap-2 text-xs text-muted-foreground">
                        <input
                          type="checkbox"
                          checked={Boolean(corte)}
                          onChange={(e) =>
                            cambiarCorte(clave, e.target.checked)
                          }
                          className="h-4 w-4 accent-accent"
                        />
                        Cortar al mediodía
                      </label>
                      {corte && (
                        <>
                          <SelectorHora
                            etiqueta={`${nombre} corte desde`}
                            valor={corte.desde}
                            onCambio={(valor) =>
                              actualizarCorte(clave, { desde: valor })
                            }
                          />
                          <SelectorHora
                            etiqueta={`${nombre} corte hasta`}
                            valor={corte.hasta}
                            onCambio={(valor) =>
                              actualizarCorte(clave, { hasta: valor })
                            }
                          />
                        </>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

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
              {pending ? "Guardando..." : "Guardar horarios"}
            </Button>
          </div>
        </form>
      </Card>
      <Toaster />
    </div>
  );
}
