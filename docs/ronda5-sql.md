# Ronda 5 — Profesionales (equipo) · SQL pendiente (NO ejecutado)

> Todo lo de esta ronda está implementado en el frontend y **degrada solo**
> (oculta el bloque) cuando el dato no existe. Nada de esto se ejecutó. La base
> es la de producción; el dueño revisa y corre manualmente lo que corresponda.

---

## 1) Profesionales y asignaciones (turnos / equipos / gym_alumnos)

Crea la tabla `public.profesionales` (equipo del negocio: peluqueros/as,
técnicos/as o profes) y agrega la columna opcional que la referencia en turnos,
equipos y alumnos. Todo es aditivo e idempotente: no borra datos ni columnas.

### SQL aditivo

```sql
begin;

create table if not exists public.profesionales (
  id          uuid primary key default gen_random_uuid(),
  negocio_id  uuid not null references public.negocios(id) on delete cascade,
  nombre      text not null,
  activo      boolean not null default true,
  foto_url    text,
  created_at  timestamptz not null default now(),
  constraint profesionales_nombre_no_vacio check (btrim(nombre) <> '')
);

create index if not exists profesionales_negocio_idx
  on public.profesionales (negocio_id, activo);

alter table public.turnos
  add column if not exists profesional_id uuid
  references public.profesionales(id) on delete set null;

alter table public.equipos
  add column if not exists tecnico_id uuid
  references public.profesionales(id) on delete set null;

alter table public.gym_alumnos
  add column if not exists profesional_id uuid
  references public.profesionales(id) on delete set null;

alter table public.gym_alumnos
  add column if not exists grupo text;

create index if not exists turnos_profesional_idx
  on public.turnos (negocio_id, profesional_id, fecha);
create index if not exists equipos_tecnico_idx
  on public.equipos (negocio_id, tecnico_id);
create index if not exists gym_alumnos_profesional_idx
  on public.gym_alumnos (negocio_id, profesional_id);

alter table public.profesionales enable row level security;

drop policy if exists profesionales_select on public.profesionales;
create policy profesionales_select on public.profesionales
  for select to authenticated
  using (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = profesionales.negocio_id and m.user_id = auth.uid()
  ));

drop policy if exists profesionales_insert on public.profesionales;
create policy profesionales_insert on public.profesionales
  for insert to authenticated
  with check (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = profesionales.negocio_id and m.user_id = auth.uid()
  ));

drop policy if exists profesionales_update on public.profesionales;
create policy profesionales_update on public.profesionales
  for update to authenticated
  using (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = profesionales.negocio_id and m.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = profesionales.negocio_id and m.user_id = auth.uid()
  ));

revoke all on table public.profesionales from anon;
grant select, insert, update on table public.profesionales to authenticated;

commit;
```

### Rollback

```sql
begin;

drop policy if exists profesionales_select on public.profesionales;
drop policy if exists profesionales_insert on public.profesionales;
drop policy if exists profesionales_update on public.profesionales;

drop index if exists public.turnos_profesional_idx;
drop index if exists public.equipos_tecnico_idx;
drop index if exists public.gym_alumnos_profesional_idx;

alter table public.turnos drop column if exists profesional_id;
alter table public.equipos drop column if exists tecnico_id;
alter table public.gym_alumnos drop column if exists profesional_id;
alter table public.gym_alumnos drop column if exists grupo;

drop table if exists public.profesionales;

commit;
```

### Verificación

```sql
-- Columnas nuevas (debería listar profesional_id / tecnico_id / grupo).
select table_name, column_name, data_type
from information_schema.columns
where table_schema = 'public'
  and (
    (table_name = 'turnos' and column_name = 'profesional_id')
    or (table_name = 'equipos' and column_name = 'tecnico_id')
    or (table_name = 'gym_alumnos' and column_name in ('profesional_id', 'grupo'))
  )
order by table_name, column_name;

-- Policies de la tabla nueva (debería listar select / insert / update).
select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'profesionales'
order by policyname;

-- La tabla existe y quedó con RLS habilitado.
select to_regclass('public.profesionales') as tabla,
       relrowsecurity as rls
from pg_class
where oid = to_regclass('public.profesionales');
```

### Notas

- No se borra `equipos.tecnico_asignado` (legacy); el display cae a él si
  `tecnico_id` es null.
- La app no expone DELETE de profesionales: solo alta, editar nombre y
  activar/desactivar (así "nunca se borra si tiene asignaciones" se cumple por
  diseño).
- Las páginas públicas muestran "Te atiende"/"Tu profe" vía helpers server-only
  (service role) validando token + slug + negocio; solo nombres (campos
  seguros), nunca teléfonos ni notas.
- `turnos.tipo`/`serie_id` siguen viviendo solo en código (fuera de alcance de
  esta fase).
