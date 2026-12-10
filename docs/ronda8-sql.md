# Ronda 8 — Clases grupales + congelamiento · SQL pendiente (NO ejecutado)

> Todo lo de esta ronda está implementado en el frontend y **degrada solo**:
> sin clases cargadas la app se comporta exactamente igual que antes. Nada de
> esto se ejecutó. La base es la de producción; el dueño revisa y corre
> manualmente lo que corresponda.

---

## 1) Clases grupales, inscripciones, asistencias y congelamiento de cuota

Crea las tablas de clases grupales (`clases_grupales`), sus inscriptos
(`clase_inscripciones`) y la asistencia por fecha (`clase_asistencias`), más la
RPC atómica de inscripción. Agrega también las piezas del congelamiento de cuota
(`gym_alumnos.congelado_desde` y el historial `cuota_congelamientos`). Todo es
aditivo e idempotente: no borra datos ni columnas.

### SQL aditivo

```sql
begin;

create table if not exists public.clases_grupales (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  nombre text not null,
  grupo text,
  dia_semana integer not null,
  hora time not null,
  duracion_min integer not null default 60,
  cupo integer not null default 10,
  profesional_id uuid references public.profesionales(id) on delete set null,
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  constraint clases_grupales_nombre_no_vacio check (btrim(nombre) <> ''),
  constraint clases_grupales_dia_check check (dia_semana between 0 and 6),
  constraint clases_grupales_duracion_check check (duracion_min > 0),
  constraint clases_grupales_cupo_check check (cupo > 0)
);
create index if not exists clases_grupales_negocio_idx
  on public.clases_grupales (negocio_id, dia_semana, hora);

create table if not exists public.clase_inscripciones (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  clase_id uuid not null references public.clases_grupales(id) on delete cascade,
  alumno_id uuid not null references public.gym_alumnos(cliente_id) on delete cascade,
  created_at timestamptz not null default now(),
  constraint clase_inscripciones_unica unique (clase_id, alumno_id)
);
create index if not exists clase_inscripciones_clase_idx on public.clase_inscripciones (clase_id);
create index if not exists clase_inscripciones_alumno_idx on public.clase_inscripciones (negocio_id, alumno_id);

create table if not exists public.clase_asistencias (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  clase_id uuid not null references public.clases_grupales(id) on delete cascade,
  alumno_id uuid not null references public.gym_alumnos(cliente_id) on delete cascade,
  fecha date not null,
  presente boolean not null default false,
  created_at timestamptz not null default now(),
  constraint clase_asistencias_unica unique (clase_id, alumno_id, fecha)
);
create index if not exists clase_asistencias_fecha_idx on public.clase_asistencias (negocio_id, fecha);

alter table public.clases_grupales enable row level security;
alter table public.clase_inscripciones enable row level security;
alter table public.clase_asistencias enable row level security;

drop policy if exists clases_grupales_select on public.clases_grupales;
create policy clases_grupales_select on public.clases_grupales for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = clases_grupales.negocio_id and m.user_id = auth.uid()));
drop policy if exists clases_grupales_insert on public.clases_grupales;
create policy clases_grupales_insert on public.clases_grupales for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = clases_grupales.negocio_id and m.user_id = auth.uid()));
drop policy if exists clases_grupales_update on public.clases_grupales;
create policy clases_grupales_update on public.clases_grupales for update to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = clases_grupales.negocio_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = clases_grupales.negocio_id and m.user_id = auth.uid()));

drop policy if exists clase_inscripciones_select on public.clase_inscripciones;
create policy clase_inscripciones_select on public.clase_inscripciones for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_inscripciones.negocio_id and m.user_id = auth.uid()));
drop policy if exists clase_inscripciones_insert on public.clase_inscripciones;
create policy clase_inscripciones_insert on public.clase_inscripciones for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_inscripciones.negocio_id and m.user_id = auth.uid()));
drop policy if exists clase_inscripciones_delete on public.clase_inscripciones;
create policy clase_inscripciones_delete on public.clase_inscripciones for delete to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_inscripciones.negocio_id and m.user_id = auth.uid()));

drop policy if exists clase_asistencias_select on public.clase_asistencias;
create policy clase_asistencias_select on public.clase_asistencias for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_asistencias.negocio_id and m.user_id = auth.uid()));
drop policy if exists clase_asistencias_insert on public.clase_asistencias;
create policy clase_asistencias_insert on public.clase_asistencias for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_asistencias.negocio_id and m.user_id = auth.uid()));
drop policy if exists clase_asistencias_update on public.clase_asistencias;
create policy clase_asistencias_update on public.clase_asistencias for update to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_asistencias.negocio_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = clase_asistencias.negocio_id and m.user_id = auth.uid()));

revoke all on table public.clases_grupales, public.clase_inscripciones, public.clase_asistencias from anon;
grant select, insert, update, delete on table public.clases_grupales, public.clase_inscripciones, public.clase_asistencias to authenticated;
grant all on table public.clases_grupales, public.clase_inscripciones, public.clase_asistencias to service_role;

alter table public.gym_alumnos add column if not exists congelado_desde date;

create table if not exists public.cuota_congelamientos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  alumno_id uuid not null references public.gym_alumnos(cliente_id) on delete cascade,
  desde date not null,
  hasta date not null,
  dias integer not null,
  created_at timestamptz not null default now(),
  constraint cuota_congelamientos_dias_check check (dias >= 0)
);
create index if not exists cuota_congelamientos_alumno_idx on public.cuota_congelamientos (negocio_id, alumno_id);

alter table public.cuota_congelamientos enable row level security;
drop policy if exists cuota_congelamientos_select on public.cuota_congelamientos;
create policy cuota_congelamientos_select on public.cuota_congelamientos for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = cuota_congelamientos.negocio_id and m.user_id = auth.uid()));
drop policy if exists cuota_congelamientos_insert on public.cuota_congelamientos;
create policy cuota_congelamientos_insert on public.cuota_congelamientos for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = cuota_congelamientos.negocio_id and m.user_id = auth.uid()));
revoke all on table public.cuota_congelamientos from anon;
grant select, insert, update, delete on table public.cuota_congelamientos to authenticated;
grant all on table public.cuota_congelamientos to service_role;

create or replace function public.inscribir_clase(
  p_negocio_id uuid,
  p_clase_id uuid,
  p_alumno_id uuid
) returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_cupo integer;
  v_negocio uuid;
  v_count integer;
begin
  if not exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = p_negocio_id and m.user_id = auth.uid()
  ) then
    return 'no_autorizado';
  end if;
  if not exists (
    select 1 from public.gym_alumnos a
    where a.cliente_id = p_alumno_id and a.negocio_id = p_negocio_id
  ) then
    return 'no_encontrada';
  end if;
  select cupo, negocio_id into v_cupo, v_negocio
  from public.clases_grupales
  where id = p_clase_id
  for update;
  if not found or v_negocio <> p_negocio_id then
    return 'no_encontrada';
  end if;
  if exists (
    select 1 from public.clase_inscripciones
    where clase_id = p_clase_id and alumno_id = p_alumno_id
  ) then
    return 'duplicado';
  end if;
  select count(*) into v_count
  from public.clase_inscripciones
  where clase_id = p_clase_id;
  if v_count >= v_cupo then
    return 'lleno';
  end if;
  insert into public.clase_inscripciones (negocio_id, clase_id, alumno_id)
  values (p_negocio_id, p_clase_id, p_alumno_id);
  return 'ok';
exception when unique_violation then
  return 'duplicado';
end;
$$;

revoke execute on function public.inscribir_clase(uuid, uuid, uuid) from anon;
grant execute on function public.inscribir_clase(uuid, uuid, uuid) to authenticated;
grant execute on function public.inscribir_clase(uuid, uuid, uuid) to service_role;

commit;
```

### Rollback

```sql
begin;

revoke execute on function public.inscribir_clase(uuid, uuid, uuid) from authenticated;
revoke execute on function public.inscribir_clase(uuid, uuid, uuid) from service_role;
drop function if exists public.inscribir_clase(uuid, uuid, uuid);

drop policy if exists cuota_congelamientos_select on public.cuota_congelamientos;
drop policy if exists cuota_congelamientos_insert on public.cuota_congelamientos;
drop table if exists public.cuota_congelamientos;

alter table public.gym_alumnos drop column if exists congelado_desde;

drop policy if exists clase_asistencias_select on public.clase_asistencias;
drop policy if exists clase_asistencias_insert on public.clase_asistencias;
drop policy if exists clase_asistencias_update on public.clase_asistencias;
drop table if exists public.clase_asistencias;

drop policy if exists clase_inscripciones_select on public.clase_inscripciones;
drop policy if exists clase_inscripciones_insert on public.clase_inscripciones;
drop policy if exists clase_inscripciones_delete on public.clase_inscripciones;
drop table if exists public.clase_inscripciones;

drop policy if exists clases_grupales_select on public.clases_grupales;
drop policy if exists clases_grupales_insert on public.clases_grupales;
drop policy if exists clases_grupales_update on public.clases_grupales;
drop table if exists public.clases_grupales;

commit;
```

### Verificación

```sql
-- clases_grupales: columnas.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'clases_grupales'
order by ordinal_position;

-- clases_grupales: constraints (nombre/día/duración/cupo).
select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.clases_grupales'::regclass
order by conname;

-- clases_grupales: índice por negocio/día/hora.
select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'clases_grupales'
  and indexname = 'clases_grupales_negocio_idx';

-- clase_inscripciones / clase_asistencias: tablas y unique de negocio.
select to_regclass('public.clase_inscripciones') as inscripciones,
       to_regclass('public.clase_asistencias') as asistencias;

select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid in (
  'public.clase_inscripciones'::regclass,
  'public.clase_asistencias'::regclass
)
and contype = 'u'
order by conname;

-- Policies de las tres tablas (debería listar select/insert/update/delete).
select tablename, policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename in ('clases_grupales', 'clase_inscripciones', 'clase_asistencias')
order by tablename, policyname;

-- RLS habilitado en las tres tablas.
select c.relname as tabla, c.relrowsecurity as rls
from pg_class c
where c.oid in (
  to_regclass('public.clases_grupales'),
  to_regclass('public.clase_inscripciones'),
  to_regclass('public.clase_asistencias')
)
order by c.relname;

-- RPC inscribir_clase: existencia + grants.
select proname, pg_get_function_identity_arguments(oid) as argumentos
from pg_proc
where proname = 'inscribir_clase'
  and pronamespace = 'public'::regnamespace;

select grantee, privilege_type
from information_schema.role_routine_grants
where routine_schema = 'public'
  and routine_name = 'inscribir_clase'
order by grantee, privilege_type;

-- gym_alumnos.congelado_desde: columna nueva.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'gym_alumnos'
  and column_name = 'congelado_desde';

-- cuota_congelamientos: columnas, policies, RLS e índice.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public' and table_name = 'cuota_congelamientos'
order by ordinal_position;

select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'cuota_congelamientos'
order by policyname;

select c.relname as tabla, c.relrowsecurity as rls
from pg_class c
where c.oid = to_regclass('public.cuota_congelamientos');

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'cuota_congelamientos'
  and indexname = 'cuota_congelamientos_alumno_idx';
```

### Notas

- La inscripción es **atómica**: la RPC toca la fila de la clase con
  `for update` antes de contar, así dos altas simultáneas nunca sobrevenden el
  cupo (la segunda ve el cupo ya consumido).
- `alumno_id` referencia `gym_alumnos(cliente_id)`: un inscripto es siempre un
  alumno del negocio; al borrar el alumno caen sus inscripciones y asistencias
  (`on delete cascade`). La RPC además valida que el alumno pertenezca al
  negocio (si no, devuelve `'no_encontrada'`).
- Si la RPC gana la carrera y el `unique (clase_id, alumno_id)` salta, el
  `exception when unique_violation` devuelve `'duplicado'` en vez de error.
- Las clases se administran con **activar/desactivar** (no se borran desde la
  app), así no se rompen inscripciones ni asistencias existentes.
- Con **0 clases** cargadas la app se comporta exactamente como antes.
- Las columnas del congelamiento (`gym_alumnos.congelado_desde` y
  `cuota_congelamientos`) las consumen las acciones Congelar/Descongelar, el
  bloqueo de cobro de cuota ("Descongelá primero") y el portal del alumno.
- `cuota_congelamientos.dias` guarda los días efectivamente congelados para
  poder extender el vencimiento sin recálculos ambiguos.
