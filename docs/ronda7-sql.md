# Ronda 7 — Puestos (sillas / lavatorios) · SQL pendiente (NO ejecutado)

> Todo lo de esta fase está implementado en el frontend y **degrada solo**
> cuando el dato no existe: sin puestos cargados la app se comporta exactamente
> igual que antes. Nada de esto se ejecutó. La base es la de producción; el dueño
> revisa y corre manualmente lo que corresponda.

---

## 1) Puestos del negocio + `servicios.puesto_tipo` + `turnos.puesto_id`

Crea la tabla `public.puestos` (sillas, lavatorios y otros recursos físicos de
peluquería), agrega el tipo de puesto que requiere cada servicio y la referencia
opcional del puesto reservado por un turno. Todo es aditivo e idempotente: no
borra datos ni columnas.

### SQL aditivo

```sql
begin;

create table if not exists public.puestos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  nombre text not null,
  tipo text not null default 'silla',
  activo boolean not null default true,
  created_at timestamptz not null default now(),
  constraint puestos_nombre_no_vacio check (btrim(nombre) <> ''),
  constraint puestos_tipo_check check (tipo in ('silla','lavatorio','otro'))
);

create index if not exists puestos_negocio_idx
  on public.puestos (negocio_id, tipo, activo);

alter table public.servicios
  add column if not exists puesto_tipo text;

do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'servicios_puesto_tipo_check'
  ) then
    alter table public.servicios
      add constraint servicios_puesto_tipo_check
      check (puesto_tipo is null or puesto_tipo in ('silla','lavatorio','otro'));
  end if;
end $$;

alter table public.turnos
  add column if not exists puesto_id uuid
  references public.puestos(id) on delete set null;

create index if not exists turnos_puesto_idx
  on public.turnos (negocio_id, puesto_id, fecha);

alter table public.puestos enable row level security;

drop policy if exists puestos_select on public.puestos;
create policy puestos_select on public.puestos for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = puestos.negocio_id and m.user_id = auth.uid()));
drop policy if exists puestos_insert on public.puestos;
create policy puestos_insert on public.puestos for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = puestos.negocio_id and m.user_id = auth.uid()));
drop policy if exists puestos_update on public.puestos;
create policy puestos_update on public.puestos for update to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = puestos.negocio_id and m.user_id = auth.uid()))
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = puestos.negocio_id and m.user_id = auth.uid()));

revoke all on table public.puestos from anon;
grant select, insert, update, delete on table public.puestos to authenticated;
grant all on table public.puestos to service_role;

commit;
```

### Rollback

```sql
begin;

drop policy if exists puestos_select on public.puestos;
drop policy if exists puestos_insert on public.puestos;
drop policy if exists puestos_update on public.puestos;

drop index if exists public.turnos_puesto_idx;
alter table public.turnos drop column if exists puesto_id;

alter table public.servicios drop constraint if exists servicios_puesto_tipo_check;
alter table public.servicios drop column if exists puesto_tipo;

drop table if exists public.puestos;

commit;
```

### Verificación

```sql
-- puestos: columnas.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'puestos'
order by ordinal_position;

-- puestos: policies (debería listar select / insert / update).
select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'puestos'
order by policyname;

-- puestos: RLS habilitado y tabla existente.
select to_regclass('public.puestos') as tabla,
       relrowsecurity as rls
from pg_class
where oid = to_regclass('public.puestos');

-- servicios.puesto_tipo: columna + constraint.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'servicios'
  and column_name = 'puesto_tipo';

select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.servicios'::regclass
  and conname = 'servicios_puesto_tipo_check';

-- turnos.puesto_id: columna + índice.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'turnos'
  and column_name = 'puesto_id';

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'turnos'
  and indexname = 'turnos_puesto_idx';
```

### Notas

- Solo peluquería usa puestos. El resto de los rubros no los muestra ni los
  reserva; con **0 puestos** la app se comporta exactamente como antes.
- Un horario válido necesita una persona libre **y** —cuando el servicio lo
  pide— un puesto libre de ese tipo. Un servicio sin `puesto_tipo` no consume
  puesto.
- Los turnos viejos con `puesto_id` null **no reservan** un puesto específico:
  siguen ocupando la agenda de la persona, no un recurso físico.
- La app administra puestos con **activar/desactivar** (no expone borrado
  destructivo), así no se rompe ningún turno que los referencie.
- `on delete set null` en `turnos.puesto_id`: si algún día se borra un puesto a
  mano, los turnos no se pierden (quedan sin puesto asignado).
- `servicios.puesto_tipo` es nullable y con check: valores fuera de la lista no
  entran; `null` significa "este servicio no requiere puesto".
