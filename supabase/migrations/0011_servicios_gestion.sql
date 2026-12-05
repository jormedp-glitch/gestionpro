-- 0011_servicios_gestion.sql
-- Catalogo de servicios por negocio + defaults por rubro, y vinculos para
-- cobrar en contexto (turno/equipo). Migracion aditiva e idempotente.
--
-- Rubros con catalogo: peluqueria y servicio_tecnico. Profesor/gimnasio usan
-- gym_rutinas + membresia, no servicios.
--
-- Aplicar con un rol privilegiado (SQL Editor / psql). No hay DROP de datos:
-- solo columnas nuevas, una tabla nueva, policies y backfill idempotente.

begin;

-- 1) Catalogo de servicios -----------------------------------------------------
create table if not exists public.servicios (
  id           uuid primary key default gen_random_uuid(),
  negocio_id   uuid not null references public.negocios(id) on delete cascade,
  nombre       text not null,
  precio       numeric(10,2) not null default 0,
  duracion_min integer not null default 30,
  activo       boolean not null default true,
  orden        integer not null default 0,
  created_at   timestamptz not null default now(),
  constraint servicios_nombre_no_vacio check (btrim(nombre) <> ''),
  constraint servicios_precio_no_negativo check (precio >= 0),
  constraint servicios_duracion_positiva check (duracion_min > 0)
);

create unique index if not exists servicios_negocio_nombre_key
  on public.servicios (negocio_id, lower(btrim(nombre)));

create index if not exists servicios_negocio_orden_idx
  on public.servicios (negocio_id, orden);

-- 2) Vinculos de cobro en contexto --------------------------------------------
alter table public.turnos add column if not exists servicio_id uuid
  references public.servicios(id) on delete set null;
alter table public.turnos add column if not exists precio numeric(10,2);

alter table public.equipos add column if not exists servicio_id uuid
  references public.servicios(id) on delete set null;

alter table public.cobros add column if not exists turno_id uuid
  references public.turnos(id) on delete set null;
alter table public.cobros add column if not exists equipo_id uuid
  references public.equipos(id) on delete set null;

-- Permite cobros de mostrador (sin cliente registrado) ligados a turno/equipo.
alter table public.cobros alter column cliente_id drop not null;

-- 3) Frecuencia de membresia (profesor/gimnasio) ------------------------------
alter table public.clientes add column if not exists frecuencia_unidad text not null default 'mes';
alter table public.clientes add column if not exists frecuencia_intervalo integer not null default 1;

alter table public.clientes drop constraint if exists clientes_frecuencia_unidad_check;
alter table public.clientes add constraint clientes_frecuencia_unidad_check
  check (frecuencia_unidad in ('dia', 'semana', 'mes', 'anio'));

alter table public.clientes drop constraint if exists clientes_frecuencia_intervalo_check;
alter table public.clientes add constraint clientes_frecuencia_intervalo_check
  check (frecuencia_intervalo > 0);

-- 4) RLS + grants del catalogo ------------------------------------------------
alter table public.servicios enable row level security;

drop policy if exists servicios_select on public.servicios;
create policy servicios_select on public.servicios
  for select to authenticated
  using (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = servicios.negocio_id and m.user_id = auth.uid()
  ));

drop policy if exists servicios_insert on public.servicios;
create policy servicios_insert on public.servicios
  for insert to authenticated
  with check (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = servicios.negocio_id and m.user_id = auth.uid()
  ));

drop policy if exists servicios_update on public.servicios;
create policy servicios_update on public.servicios
  for update to authenticated
  using (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = servicios.negocio_id and m.user_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = servicios.negocio_id and m.user_id = auth.uid()
  ));

drop policy if exists servicios_delete on public.servicios;
create policy servicios_delete on public.servicios
  for delete to authenticated
  using (exists (
    select 1 from public.negocio_miembros m
    where m.negocio_id = servicios.negocio_id and m.user_id = auth.uid()
  ));

revoke all on table public.servicios from anon;
revoke all on table public.servicios from authenticated;
revoke all on table public.servicios from service_role;
grant select, insert, update, delete on table public.servicios to authenticated;
grant select, insert, update, delete on table public.servicios to service_role;

-- 5) Defaults por rubro -------------------------------------------------------
-- Carga idempotente: si el servicio ya existe (mismo nombre), no lo duplica.
-- Los precios son valores de arranque editables desde el catalogo del negocio.
create or replace function public.seed_servicios_default(p_negocio_id uuid, p_rubro text)
returns void
language plpgsql
set search_path = public
as $$
begin
  if p_rubro = 'peluqueria' then
    insert into public.servicios (negocio_id, nombre, precio, duracion_min, orden)
    select p_negocio_id, v.nombre, v.precio, v.duracion, v.orden
    from (values
      ('Lavado',  5000::numeric,  15, 1),
      ('Corte',   12000::numeric, 30, 2),
      ('Barba',   6000::numeric,  20, 3),
      ('Color',   30000::numeric, 90, 4),
      ('Peinado', 10000::numeric, 45, 5)
    ) as v(nombre, precio, duracion, orden)
    where not exists (
      select 1 from public.servicios s
      where s.negocio_id = p_negocio_id
        and lower(btrim(s.nombre)) = lower(v.nombre)
    );
  elsif p_rubro = 'servicio_tecnico' then
    insert into public.servicios (negocio_id, nombre, precio, duracion_min, orden)
    select p_negocio_id, v.nombre, v.precio, v.duracion, v.orden
    from (values
      ('Mantenimiento',      20000::numeric, 60, 1),
      ('Reparación',         35000::numeric, 60, 2),
      ('Cambio de pantalla', 80000::numeric, 90, 3),
      ('Limpieza',           12000::numeric, 30, 4)
    ) as v(nombre, precio, duracion, orden)
    where not exists (
      select 1 from public.servicios s
      where s.negocio_id = p_negocio_id
        and lower(btrim(s.nombre)) = lower(v.nombre)
    );
  end if;
end;
$$;

revoke all on function public.seed_servicios_default(uuid, text) from public;
revoke execute on function public.seed_servicios_default(uuid, text) from anon;
revoke execute on function public.seed_servicios_default(uuid, text) from authenticated;
grant execute on function public.seed_servicios_default(uuid, text) to service_role;

-- 6) Alta de negocio: sembrar defaults ----------------------------------------
create or replace function public.crear_negocio_con_owner(
  p_nombre     text,
  p_slug       text,
  p_rubro      text,
  p_disciplina text default null
)
returns public.negocios
language plpgsql
security definer
set search_path = public
as $$
declare
  v_negocio public.negocios;
begin
  if auth.uid() is null then
    raise exception 'Se requiere una sesión iniciada';
  end if;

  insert into public.negocios (nombre, slug, rubro, disciplina)
  values (p_nombre, p_slug, p_rubro, nullif(btrim(p_disciplina), ''))
  returning * into v_negocio;

  insert into public.negocio_miembros (negocio_id, user_id, rol)
  values (v_negocio.id, auth.uid(), 'owner');

  perform public.seed_servicios_default(v_negocio.id, p_rubro);

  return v_negocio;
end;
$$;

revoke all on function public.crear_negocio_con_owner(text, text, text, text) from public;
revoke execute on function public.crear_negocio_con_owner(text, text, text, text) from anon;
grant execute on function public.crear_negocio_con_owner(text, text, text, text) to authenticated;

-- 7) Backfill para negocios existentes ----------------------------------------
do $$
declare
  r record;
begin
  for r in
    select id, rubro
    from public.negocios
    where rubro in ('peluqueria', 'servicio_tecnico')
  loop
    perform public.seed_servicios_default(r.id, r.rubro);
  end loop;
end;
$$;

commit;

-- Verificacion (deberia listar los defaults por negocio)
select n.slug, s.nombre, s.precio, s.duracion_min, s.orden
from public.servicios s
join public.negocios n on n.id = s.negocio_id
order by n.slug, s.orden;
