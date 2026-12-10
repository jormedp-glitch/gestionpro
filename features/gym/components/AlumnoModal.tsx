// features/gym/components/AlumnoModal.tsx
//
// Modal de alta y edición de la ficha del alumno (R2, R3, R7, client
// component). El formulario envía los datos a la Server Action `agregarAlumno`
// (alta) o `actualizarAlumno` (edición); al confirmarse cierra el modal y avisa
// con toast. La vista previa del IMC usa el dominio puro (lib/domain/imc) con
// el último peso medido (`ultimoPesoKg`): en esta unidad todavía no hay carga
// de progreso en la UI.

"use client";

import {
  useActionState,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import {
  actualizarAlumno,
  agregarAlumno,
  type GymActionResult,
} from "@/features/gym/actions/alumnos";
import { categoriaImc, imc, type CategoriaImc } from "@/lib/domain/imc";
import { proximoVencimientoPorFrecuencia } from "@/lib/domain/cuotas";
import { hoyArgentina } from "@/lib/domain/formato";
import { telefonoIncompleto } from "@/lib/domain/wa";
import { Button } from "@/lib/ui/button";
import { Dialog, DialogContent, DialogTitle } from "@/lib/ui/dialog";
import { Input } from "@/lib/ui/input";
import type { GymAlumno } from "@/features/gym/data/gym";
import type { Profesional } from "@/features/profesionales/data/profesionales";

interface FormularioAlumno {
  nombre: string;
  telefono: string;
  email: string;
  plan: string;
  cuota: string;
  frecuencia_unidad: string;
  frecuencia_intervalo: string;
  vence: string;
  objetivo: string;
  notas: string;
  altura_cm: string;
  fecha_nac: string;
  profesional_id: string;
  grupo: string;
}

/** Campo con etiqueta visible arriba y asociación htmlFor/id (accesibilidad). */
function Campo({
  etiqueta,
  htmlFor,
  children,
}: {
  etiqueta: string;
  htmlFor: string;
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
    </div>
  );
}

/** Etiqueta en español de la categoría OMS del IMC (R7). */
const ETIQUETA_CATEGORIA: Record<CategoriaImc, string> = {
  bajo: "Bajo",
  normal: "Normal",
  sobrepeso: "Sobrepeso",
  obesidad: "Obesidad",
};

export function AlumnoModal({
  slug,
  alumno,
  ultimoPesoKg,
  profesionales = [],
  gruposDisponibles = [],
  onClose,
  onToast,
}: {
  slug: string;
  alumno?: GymAlumno | null;
  ultimoPesoKg?: number | null;
  /** Equipo del negocio (Ronda 5): profe a cargo. */
  profesionales?: Profesional[];
  /** Grupos/categorías ya usados (datalist). */
  gruposDisponibles?: string[];
  onClose: () => void;
  onToast: (msg: string) => void;
}) {
  const esEdicion = Boolean(alumno);
  const profesActivos = profesionales.filter((p) => p.activo);
  const [state, formAction, pending] = useActionState(
    esEdicion ? actualizarAlumno : agregarAlumno,
    { ok: false } as GymActionResult,
  );
  const [form, setForm] = useState<FormularioAlumno>(() => ({
    nombre: alumno?.cliente?.nombre ?? "",
    telefono: alumno?.cliente?.telefono ?? "",
    email: alumno?.cliente?.email ?? "",
    plan: alumno?.cliente?.plan ?? "",
    cuota: alumno?.cliente?.cuota != null ? String(alumno.cliente.cuota) : "",
    frecuencia_unidad: alumno?.cliente?.frecuencia_unidad ?? "mes",
    frecuencia_intervalo: String(alumno?.cliente?.frecuencia_intervalo ?? 1),
    // Alta: vencimiento inicial = hoy + 1 período (mes por defecto).
    vence:
      alumno?.cliente?.vence ??
      proximoVencimientoPorFrecuencia(null, hoyArgentina(), "mes", 1),
    objetivo: alumno?.objetivo ?? "",
    notas: alumno?.notas ?? "",
    altura_cm: alumno?.altura_cm != null ? String(alumno.altura_cm) : "",
    fecha_nac: alumno?.fecha_nac ?? "",
    profesional_id: alumno?.profesional_id ?? "",
    grupo: alumno?.grupo ?? "",
  }));
  const manejado = useRef(false);

  function setCampo<K extends keyof FormularioAlumno>(
    campo: K,
    valor: FormularioAlumno[K],
  ) {
    setForm((f) => ({ ...f, [campo]: valor }));
  }

  useEffect(() => {
    if (!state.ok) {
      manejado.current = false;
      return;
    }
    if (manejado.current) return;
    manejado.current = true;
    onToast(esEdicion ? "Alumno actualizado ✓" : "Alumno agregado ✓");
    onClose();
  }, [state, esEdicion, onToast, onClose]);

  // Vista previa (R7): sin peso medido no hay IMC; `imc()` además descarta
  // alturas vacías o no positivas (Number("") = 0).
  const valorImc =
    ultimoPesoKg != null ? imc(ultimoPesoKg, Number(form.altura_cm)) : null;

  // Aviso no bloqueante: el teléfono parece incompleto y el WhatsApp puede
  // no llegar. El guardado sigue disponible.
  const telIncompleto = telefonoIncompleto(form.telefono);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-w-[480px] p-7">
        <DialogTitle className="font-serif text-[1.3rem]">
          {esEdicion ? "Editar Alumno" : "+ Nuevo Alumno"}
        </DialogTitle>
        <form action={formAction} className="flex flex-col gap-3">
          <input type="hidden" name="slug" value={slug} />
          {esEdicion && alumno && (
            <input type="hidden" name="cliente_id" value={alumno.cliente_id} />
          )}
          <Campo etiqueta="Nombre" htmlFor="alumno-nombre">
            <Input
              id="alumno-nombre"
              placeholder="Nombre"
              name="nombre"
              required
              value={form.nombre}
              onChange={(e) => setCampo("nombre", e.target.value)}
            />
          </Campo>
          <Campo etiqueta="Teléfono (WhatsApp)" htmlFor="alumno-telefono">
            <Input
              id="alumno-telefono"
              placeholder="Teléfono (WhatsApp)"
              name="telefono"
              value={form.telefono}
              onChange={(e) => setCampo("telefono", e.target.value)}
            />
            {telIncompleto && (
              <p className="m-0 text-xs text-amber-700 dark:text-amber-400">
                Revisá el número: parece incompleto, el WhatsApp puede no llegar
              </p>
            )}
          </Campo>
          <Campo etiqueta="Email" htmlFor="alumno-email">
            <Input
              id="alumno-email"
              placeholder="Email"
              name="email"
              value={form.email}
              onChange={(e) => setCampo("email", e.target.value)}
            />
          </Campo>
          <div className="grid grid-cols-2 gap-2">
            <Campo etiqueta="Plan" htmlFor="alumno-plan">
              <Input
                id="alumno-plan"
                placeholder="Plan (ej: Mensual)"
                name="plan"
                value={form.plan}
                onChange={(e) => setCampo("plan", e.target.value)}
              />
            </Campo>
            <Campo etiqueta="Cuota $" htmlFor="alumno-cuota">
              <Input
                id="alumno-cuota"
                type="number"
                placeholder="Cuota mensual $"
                inputMode="decimal"
                name="cuota"
                value={form.cuota}
                onChange={(e) =>
                  setCampo("cuota", e.target.value.replace(",", "."))
                }
              />
            </Campo>
          </div>
          <div className="flex flex-col gap-1">
            <label
              htmlFor="alumno-frecuencia"
              className="text-xs font-medium text-muted-foreground"
            >
              Frecuencia de cobro
            </label>
            <div className="grid grid-cols-[1fr_auto] gap-2">
              <select
                id="alumno-frecuencia"
                name="frecuencia_unidad"
                aria-label="Unidad de frecuencia"
                value={form.frecuencia_unidad}
                onChange={(e) => setCampo("frecuencia_unidad", e.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="dia">Cada día</option>
                <option value="semana">Cada semana</option>
                <option value="mes">Cada mes</option>
                <option value="anio">Cada año</option>
              </select>
              <Input
                type="number"
                name="frecuencia_intervalo"
                min={1}
                aria-label="Cantidad de frecuencia"
                value={form.frecuencia_intervalo}
                onChange={(e) =>
                  setCampo("frecuencia_intervalo", e.target.value)
                }
                className="w-24"
              />
            </div>
          </div>
          <Campo etiqueta="Vencimiento" htmlFor="alumno-vence">
            <Input
              id="alumno-vence"
              type="date"
              aria-label="Vencimiento inicial"
              name="vence"
              value={form.vence}
              onChange={(e) => setCampo("vence", e.target.value)}
            />
          </Campo>
          <p className="m-0 text-xs text-muted-foreground">
            Plan y cuota precargan el cobro del alumno. Por defecto vence hoy +
            1 período.
          </p>
          {profesActivos.length > 0 && (
            <Campo etiqueta="Profe a cargo" htmlFor="alumno-profe">
              <select
                id="alumno-profe"
                name="profesional_id"
                aria-label="Profe a cargo"
                value={form.profesional_id}
                onChange={(e) => setCampo("profesional_id", e.target.value)}
                className="rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
              >
                <option value="">Sin asignar</option>
                {profesActivos.map((profesional) => (
                  <option key={profesional.id} value={profesional.id}>
                    {profesional.nombre}
                  </option>
                ))}
              </select>
            </Campo>
          )}
          <Campo etiqueta="Grupo / categoría" htmlFor="alumno-grupo">
            <Input
              id="alumno-grupo"
              name="grupo"
              list="alumno-grupos"
              placeholder="Ej: Principiantes"
              value={form.grupo}
              onChange={(e) => setCampo("grupo", e.target.value)}
            />
            <datalist id="alumno-grupos">
              {gruposDisponibles.map((grupo) => (
                <option key={grupo} value={grupo} />
              ))}
            </datalist>
          </Campo>
          <Campo etiqueta="Objetivo" htmlFor="alumno-objetivo">
            <Input
              id="alumno-objetivo"
              placeholder="Objetivo (ej: bajar de peso)"
              name="objetivo"
              value={form.objetivo}
              onChange={(e) => setCampo("objetivo", e.target.value)}
            />
          </Campo>
          <Campo etiqueta="Notas" htmlFor="alumno-notas">
            <Input
              id="alumno-notas"
              placeholder="Notas"
              name="notas"
              value={form.notas}
              onChange={(e) => setCampo("notas", e.target.value)}
            />
          </Campo>
          <Campo etiqueta="Altura (cm)" htmlFor="alumno-altura">
            <Input
              id="alumno-altura"
              placeholder="Altura (cm)"
              name="altura_cm"
              inputMode="decimal"
              value={form.altura_cm}
              // Teclados móviles ofrecen coma decimal: se normaliza a punto para
              // no romper la vista previa del IMC ni la validación del server.
              onChange={(e) =>
                setCampo("altura_cm", e.target.value.replace(",", "."))
              }
            />
          </Campo>
          <Campo etiqueta="Fecha de nacimiento" htmlFor="alumno-fecha-nac">
            <Input
              id="alumno-fecha-nac"
              type="date"
              name="fecha_nac"
              value={form.fecha_nac}
              onChange={(e) => setCampo("fecha_nac", e.target.value)}
            />
          </Campo>

          <p className="m-0 text-sm text-muted-foreground">
            {valorImc != null
              ? `IMC ${valorImc} · ${ETIQUETA_CATEGORIA[categoriaImc(valorImc)]}`
              : "IMC pendiente (sin mediciones)"}
          </p>

          {!state.ok && state.error && (
            <p className="m-0 text-sm text-red-600 dark:text-red-400">
              {state.error}
            </p>
          )}

          <div className="mt-5 flex justify-end gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={onClose}
              className="rounded-[10px]"
            >
              Cancelar
            </Button>
            <Button
              type="submit"
              variant="accent"
              disabled={pending}
              className="rounded-[10px] font-bold"
            >
              {pending ? "Guardando..." : "Guardar"}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
