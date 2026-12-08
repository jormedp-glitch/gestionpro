# Fase 3 — Plan y SQL propuesto (NO ejecutado)

> Este documento es una propuesta. **No se ejecutó ningún SQL ni migración** en
> Supabase; la base de producción no fue modificada. Cualquier cambio de esquema
> debe revisarse y aprobarse antes de correrse.

Contexto: GestiónPro (Next.js 16 App Router, Supabase). Todas las consultas y
escrituras siguen las reglas del proyecto: filtro por `negocio_id`, fechas de
"hoy" con `hoyArgentina()`, acciones con zod → `requireNegocio` → supabase
server → `revalidatePath`.

---

## a) Comprobante de ingreso imprimible del taller

**Objetivo:** página imprimible con N° de orden, cliente, equipo, falla,
accesorios, link y código de seguimiento.

**Plan (sin cambios de base):**

1. Crear `app/[slug]/reparaciones/[id]/comprobante/page.tsx` como Server
   Component.
2. Reutilizar `getEquipoDetalle(negocio.id, id)` y `requireNegocio(slug)`. Si no
   existe el equipo → `notFound()`.
3. Renderizar un comprobante con:
   - negocio, N° de orden, fecha de ingreso;
   - cliente (nombre y teléfono);
   - equipo (categoría, marca, modelo, serie);
   - problema reportado y accesorios;
   - link público de seguimiento + `acceso_token` (código).
4. Agregar un botón "Imprimir" en el detalle que abra la página y dispare
   `window.print()`.
5. CSS de impresión: clase contenedora con `print:` de Tailwind (ocultar nav y
   botones, blanco y negro, márgenes). No requiere dependencias nuevas.
6. No cambia datos ni RLS: solo lectura.

**Riesgos:** el link de seguimiento ya usa `linkDeApp()` y el token; no exponer
el token en logs. No indexar la página (es privada, dentro del shell o con
`requireNegocio`).

---

## b) Garantía en taller + reingreso vinculado

**Objetivo:** campo `garantia_hasta`, marca "En garantía" en lista/detalle y
opción de reingreso vinculado al equipo original.

**Plan:**

1. Migración SQL (propuesta, no ejecutar):
   - `equipos.garantia_hasta date` (nullable).
   - `equipos.equipo_origen_id uuid` para vincular un reingreso con el equipo
     original (nullable, `ON DELETE SET NULL`).
2. Nuevo campo en el alta/edición de reparación (fecha de garantía).
3. Dominio: helper `estaEnGarantia(garantiaHasta, hoy)` en
   `lib/domain/reparaciones-garantia.ts` con tests.
4. Lista: badge "En garantía" cuando `garantia_hasta >= hoy`.
5. Detalle: mostrar garantía y botón "Reingreso por garantía" que abre el alta
   con el equipo original precargado y `equipo_origen_id`.
6. Server Action `crearReingreso` o extender `crearReparacion` con
   `equipo_origen_id`; validar que el equipo origen sea del negocio.
7. Al reingresar, marcar el vínculo en ambos lados (sin cascade destructivo).

**SQL propuesto:**

```sql
-- Revisar antes de ejecutar. Aplicar con el patrón de migraciones del repo.
alter table public.equipos
  add column if not exists garantia_hasta date;

alter table public.equipos
  add column if not exists equipo_origen_id uuid
  references public.equipos(id) on delete set null;

create index if not exists idx_equipos_garantia
  on public.equipos (negocio_id, garantia_hasta)
  where garantia_hasta is not null;

create index if not exists idx_equipos_origen
  on public.equipos (negocio_id, equipo_origen_id)
  where equipo_origen_id is not null;
```

**Notas:** las policies RLS existentes de `equipos` cubren las columnas nuevas
(son a nivel fila). No hace falta tocar RLS.

---

## c) Ganancia por reparación

**Objetivo:** ver en el detalle la ganancia: total de repuestos (costo vs
cobrado) + mano de obra.

**Plan (sin cambios de base):**

1. Dominio: `lib/domain/reparaciones-ganancia.ts` con:
   - `costoRepuestos = Σ (costo × cantidad)`;
   - `cobradoRepuestos = Σ (precio_cobrado × cantidad)`;
   - `manoDeObra = presupuesto - cobradoRepuestos` (o un campo explícito si se
     decide separarlo);
   - `ganancia = cobradoRepuestos + manoDeObra - costoRepuestos`.
2. Tests unitarios con casos: sin repuestos, con repuestos, presupuesto 0 y
   sobreprecio.
3. Detalle: tarjeta "Ganancia" con desglose y total. Solo lectura (no toca
   `cobros` ni el estado).
4. Si se quiere persistir la mano de obra, evaluar una columna
   `equipos.mano_obra numeric` en una fase posterior (no incluida acá). Por
   ahora se deriva del presupuesto.

**Riesgo:** aclarar en la UI que la ganancia es estimada sobre el presupuesto y
los repuestos cargados; no reemplaza la Caja.

---

## d) Paginación / filtrado por fecha en servidor

**Objetivo:** evitar el corte de Supabase en 1000 filas para turnos, cobros y
equipos.

**Plan:**

1. Cambiar las funciones de datos para aceptar parámetros opcionales:
   - `getTurnosDeNegocio(negocioId, { desde?, hasta?, page?, pageSize? })`;
   - `getCobrosDeNegocio(negocioId, { desde?, hasta?, page?, pageSize? })`;
   - `getEquiposDeNegocio(negocioId, { estado?, page?, pageSize? })`.
2. Usar `.order(...)` + `.range(from, to)` en Supabase y devolver
   `{ data, count }` con `{ count: "exact" }` cuando haga falta el total.
3. Mantener un límite conservador por página (p. ej. 50–100) y un selector de
   rango de fechas en las vistas.
4. Los dashboards que hoy necesitan el total del mes deben usar consultas
   agregadas o acotadas por fecha (no traer toda la historia).
5. Tests de las funciones de datos con el mock actual y de los componentes que
   consumen la página.

**SQL propuesto (índices de apoyo):**

```sql
create index if not exists idx_turnos_negocio_fecha_hora
  on public.turnos (negocio_id, fecha, hora);

create index if not exists idx_cobros_negocio_fecha
  on public.cobros (negocio_id, fecha desc);

create index if not exists idx_equipos_negocio_created
  on public.equipos (negocio_id, created_at desc);
```

**Nota:** verificar si ya existen índices equivalentes (p. ej.
`idx_turnos_negocio_fecha`). Si existen, crear solo los que falten.

---

## e) Teléfono / serie en la búsqueda del taller

**Estado: implementado en Fase 1.** La búsqueda de `ReparacionesLista` ahora
incluye teléfono del cliente, modelo y número de serie además de N° de orden,
cliente y marca. No requiere cambios de base ni plan adicional.
