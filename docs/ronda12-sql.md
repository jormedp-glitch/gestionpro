# Ronda 12 — Bloqueo de teléfonos y anulación de reservas en lote — Ejecutado en producción el 01/01/2027

> Este SQL es **aditivo e idempotente**: se puede correr dos veces sin romper
> nada. Ejecutado en producción el 01/01/2027 (verificado el 01/01/2027). Lo
> corre manualmente el dueño en el Sandbox / producción.
>
> - **Qué agrega**: tabla `public.telefonos_bloqueados` (lista propia del
>   negocio, RLS por membresía de `negocio_miembros`) y la nueva versión de
>   `crear_reserva_online` que devuelve `{ ok: false, motivo: 'bloqueado' }`
>   si el teléfono normalizado está bloqueado en ese negocio.
> - **Único cambio en `crear_reserva_online`**: el chequeo de teléfono
>   bloqueado después de resolver el negocio y tomar el lock (por negocio).
>   Misma firma, mismos permisos y el resto de la lógica idéntica a la ronda 11.
> - **RLS intacto**: no se crean ni modifican policies de otras tablas. Las
>   policies de `telefonos_bloqueados` siguen el patrón de `puestos` /
>   `clases_grupales` (exists sobre `negocio_miembros` con `auth.uid()`).
> - **La app**: el panel de Reservas inserta/borra en esta tabla con el
>   cliente de sesión (RLS) y `crear_reserva_online` (service_role) la lee.

---

## 1) SQL aditivo

```sql
begin;

-- ===========================================================================
-- 1. Teléfonos bloqueados por el negocio (Ronda 12)
-- ===========================================================================
-- `telefono` son los 10 dígitos nacionales (mismo criterio que la clave de
-- teléfono de la app: `telefonoClave`). Un teléfono se bloquea por negocio y
-- no afecta a otros negocios.
create table if not exists public.telefonos_bloqueados (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  telefono text not null,
  motivo text,
  created_at timestamptz not null default now(),
  constraint telefonos_bloqueados_telefono_check
    check (telefono ~ '^[0-9]{10}$'),
  unique (negocio_id, telefono)
);

create index if not exists telefonos_bloqueados_negocio_idx
  on public.telefonos_bloqueados (negocio_id);

alter table public.telefonos_bloqueados enable row level security;

-- Policies por membresía (mismo patrón que puestos / clases_grupales):
-- select, insert y delete para miembros del negocio. Sin update (no se edita
-- un bloqueo: se crea o se borra).
drop policy if exists telefonos_bloqueados_select on public.telefonos_bloqueados;
create policy telefonos_bloqueados_select on public.telefonos_bloqueados for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = telefonos_bloqueados.negocio_id and m.user_id = auth.uid()));
drop policy if exists telefonos_bloqueados_insert on public.telefonos_bloqueados;
create policy telefonos_bloqueados_insert on public.telefonos_bloqueados for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = telefonos_bloqueados.negocio_id and m.user_id = auth.uid()));
drop policy if exists telefonos_bloqueados_delete on public.telefonos_bloqueados;
create policy telefonos_bloqueados_delete on public.telefonos_bloqueados for delete to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = telefonos_bloqueados.negocio_id and m.user_id = auth.uid()));

-- Grants: authenticated select/insert/delete, service_role todo, anon nada.
revoke all on table public.telefonos_bloqueados from public;
revoke all on table public.telefonos_bloqueados from anon;
revoke all on table public.telefonos_bloqueados from authenticated;
grant select, insert, delete on table public.telefonos_bloqueados to authenticated;
grant all on table public.telefonos_bloqueados to service_role;

-- ===========================================================================
-- 2. crear_reserva_online (v3): teléfono bloqueado -> motivo 'bloqueado'
-- ===========================================================================
-- Misma función de la ronda 11 con UN solo agregado: después de resolver el
-- negocio (por slug) y de tomar el lock por negocio, si `v_tel10` existe en
-- `telefonos_bloqueados` para ese negocio, devuelve { ok: false, motivo:
-- 'bloqueado' }. El resto de la lógica (topes, horarios, lock, cliente,
-- turno) queda igual. Mismos permisos (solo service_role).
create or replace function public.crear_reserva_online(
  p_slug text,
  p_servicio_id uuid,
  p_fecha date,
  p_hora time,
  p_profesional_id uuid,
  p_cliente_nombre text,
  p_telefono text
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  -- Topes antiabuso (espejo de lib/domain/reservas.ts; fáciles de cambiar acá).
  c_anticipacion constant interval := interval '2 hours';
  c_dias_max constant integer := 30;
  c_max_turnos_por_telefono constant integer := 3;
  c_max_reservas_online_hora constant integer := 20;

  v_negocio_id uuid;
  v_rubro text;
  v_config jsonb;
  v_cfg jsonb;
  v_servicio_nombre text;
  v_servicio_precio numeric;
  v_servicio_duracion integer;
  v_servicio_puesto text;
  v_ahora timestamp;
  v_inicio timestamp;
  v_horario jsonb;
  v_inicio_min integer;
  v_fin_min integer;
  v_desde integer;
  v_hasta integer;
  v_duracion integer;
  v_nombre text;
  v_tel text;
  v_tel10 text;
  v_telefono text;
  v_cantidad integer;
  v_hay_profesionales boolean;
  v_hay_puestos boolean;
  v_eval jsonb;
  v_prof uuid;
  v_puesto uuid;
  v_cliente_id uuid;
  v_token uuid := gen_random_uuid();
begin
  if p_slug is null or p_servicio_id is null
     or p_fecha is null or p_hora is null then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;

  -- Nombre: 2..80 caracteres (trim).
  v_nombre := btrim(coalesce(p_cliente_nombre, ''));
  if length(v_nombre) < 2 or length(v_nombre) > 80 then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;

  -- Teléfono argentino: 10 dígitos nacionales. Recortes en orden: 54 (país),
  -- 0 inicial (trunk), prefijo "15" (área de 3 dígitos = dígitos 4-5 de 12;
  -- área de 4 = dígitos 5-6 de 12) y 9 móvil inicial (11 dígitos).
  v_tel := regexp_replace(coalesce(p_telefono, ''), '[^0-9]', '', 'g');
  if left(v_tel, 2) = '54' and length(v_tel) > 2 then
    v_tel := substr(v_tel, 3);
  end if;
  if left(v_tel, 1) = '0' then
    v_tel := substr(v_tel, 2);
  end if;
  if length(v_tel) = 12 and substr(v_tel, 4, 2) = '15' then
    -- Área de 3 dígitos: "381 15 5123456" -> "3815123456".
    v_tel := substr(v_tel, 1, 3) || substr(v_tel, 6);
  elsif length(v_tel) = 12 and substr(v_tel, 5, 2) = '15' then
    -- Área de 4 dígitos: "3865 15 123456" -> "3865123456".
    v_tel := substr(v_tel, 1, 4) || substr(v_tel, 7);
  end if;
  if length(v_tel) = 11 and left(v_tel, 1) = '9' then
    v_tel := substr(v_tel, 2);
  end if;
  if v_tel !~ '^[0-9]{10}$' or left(v_tel, 1) = '0' then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;
  v_tel10 := v_tel;
  v_telefono := '54' || v_tel10;

  -- Negocio por slug (entrada de la capability).
  select n.id
    into v_negocio_id
    from public.negocios n
   where n.slug = p_slug
   limit 1;
  if v_negocio_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  -- Ronda 11: LOCK por NEGOCIO (sin fecha), ANTES de leer config/servicio y
  -- ANTES de contar los topes de última hora y por teléfono. Serializa todas
  -- las reservas online del negocio, así los topes no se esquivan con
  -- concurrencia en fechas distintas.
  perform pg_advisory_xact_lock(
    hashtextextended('reserva:' || v_negocio_id::text, 0::bigint)
  );

  -- Ronda 12: teléfono bloqueado por el negocio (lista propia). Se controla
  -- bajo el lock, antes de los topes; el motivo que ve el cliente es genérico.
  if exists (
    select 1
    from public.telefonos_bloqueados tb
    where tb.negocio_id = v_negocio_id
      and tb.telefono = v_tel10
  ) then
    return jsonb_build_object('ok', false, 'motivo', 'bloqueado');
  end if;

  -- Releer negocio bajo el lock (config vigente).
  select n.rubro, coalesce(n.config, '{}'::jsonb)
    into v_rubro, v_config
    from public.negocios n
   where n.id = v_negocio_id;

  v_cfg := public.reserva_config_rubro(v_rubro);
  if v_cfg is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;
  -- Interruptor apagado por defecto. La action de Config debe guardar un
  -- booleano JSON real (true/false), NUNCA texto ("true").
  if coalesce((v_config -> 'reservas_online') = 'true'::jsonb, false) is not true then
    return jsonb_build_object('ok', false, 'motivo', 'apagada');
  end if;

  select s.nombre,
         s.precio,
         s.duracion_min,
         case when s.puesto_tipo in ('silla', 'lavatorio', 'otro')
           then s.puesto_tipo else null end
    into v_servicio_nombre, v_servicio_precio,
         v_servicio_duracion, v_servicio_puesto
    from public.servicios s
   where s.id = p_servicio_id
     and s.negocio_id = v_negocio_id
     and s.activo = true;
  if v_servicio_nombre is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  -- Ventana en hora de Tucumán (anticipación 2 h, máximo 30 días).
  v_ahora := now() at time zone 'America/Argentina/Tucuman';
  if p_fecha < v_ahora::date
     or p_fecha > v_ahora::date + c_dias_max then
    return jsonb_build_object('ok', false, 'motivo', 'fuera_de_rango');
  end if;
  v_inicio := p_fecha + p_hora;
  if v_inicio < v_ahora + c_anticipacion then
    return jsonb_build_object('ok', false, 'motivo', 'anticipacion');
  end if;

  -- Horario de atención del día.
  v_horario := public.reserva_horario_dia(v_config, p_fecha);
  if coalesce((v_horario ->> 'abierto')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'motivo', 'fuera_de_horario');
  end if;
  v_desde := (v_horario ->> 'desde')::int;
  v_hasta := (v_horario ->> 'hasta')::int;
  v_duracion := greatest(1, coalesce(v_servicio_duracion, 60));
  v_inicio_min := public.reserva_minutos_de_hora(p_hora);
  v_fin_min := v_inicio_min + v_duracion;
  if v_inicio_min < v_desde or v_fin_min > v_hasta then
    return jsonb_build_object('ok', false, 'motivo', 'fuera_de_horario');
  end if;
  if jsonb_typeof(v_horario -> 'corte') = 'object'
     and v_inicio_min < (v_horario -> 'corte' ->> 'hasta')::int
     and v_fin_min > (v_horario -> 'corte' ->> 'desde')::int then
    return jsonb_build_object('ok', false, 'motivo', 'fuera_de_horario');
  end if;

  -- Antiabuso en la base: tope de 20 reservas online por negocio en 1 hora.
  select count(*)
    into v_cantidad
    from public.turnos t
   where t.negocio_id = v_negocio_id
     and t.origen = 'online'
     and t.created_at > now() - interval '1 hour';
  if v_cantidad >= c_max_reservas_online_hora then
    return jsonb_build_object('ok', false, 'motivo', 'demasiadas');
  end if;

  -- Antiabuso en la base: tope de 3 turnos futuros activos por teléfono.
  select count(*)
    into v_cantidad
    from public.turnos t
   where t.negocio_id = v_negocio_id
     and coalesce(t.estado, '') <> 'cancelado'
     and (t.fecha + t.hora) >= v_ahora
     and right(regexp_replace(coalesce(t.telefono, ''), '[^0-9]', '', 'g'), 10)
         = v_tel10;
  if v_cantidad >= c_max_turnos_por_telefono then
    return jsonb_build_object('ok', false, 'motivo', 'tope_telefono');
  end if;

  select exists (
    select 1 from public.profesionales p
    where p.negocio_id = v_negocio_id and p.activo = true
  ) into v_hay_profesionales;
  select exists (
    select 1 from public.puestos pu
    where pu.negocio_id = v_negocio_id and pu.activo = true
  ) into v_hay_puestos;

  -- Revisa TODAS las fuentes de bloqueo y elige recurso/puesto.
  v_eval := public.reserva_evaluar_slot(
    v_negocio_id,
    p_fecha,
    p_hora,
    v_duracion,
    p_profesional_id,
    v_hay_profesionales,
    coalesce((v_cfg ->> 'usa_puestos')::boolean, false),
    v_hay_puestos,
    v_servicio_puesto,
    coalesce((v_cfg ->> 'bloquea_clases')::boolean, false)
  );
  if coalesce((v_eval ->> 'libre')::boolean, false) is not true then
    return jsonb_build_object('ok', false, 'motivo', 'ocupado');
  end if;
  v_prof := nullif(v_eval ->> 'profesional_id', '')::uuid;
  v_puesto := nullif(v_eval ->> 'puesto_id', '')::uuid;

  -- Cliente: si el teléfono ya existe en el negocio se REUTILIZA sin tocar
  -- nombre ni otros datos; si no existe se crea uno nuevo.
  select c.id
    into v_cliente_id
    from public.clientes c
   where c.negocio_id = v_negocio_id
     and right(regexp_replace(coalesce(c.telefono, ''), '[^0-9]', '', 'g'), 10)
         = v_tel10
   order by c.created_at asc nulls last
   limit 1;
  if v_cliente_id is null then
    insert into public.clientes (negocio_id, nombre, telefono, estado)
    values (v_negocio_id, v_nombre, v_telefono, 'activo')
    returning id into v_cliente_id;
  end if;

  -- Turno confirmado con origen 'online' y token público propio.
  insert into public.turnos (
    negocio_id,
    cliente_id,
    cliente_nombre,
    telefono,
    servicio,
    servicio_id,
    precio,
    fecha,
    hora,
    duracion,
    estado,
    notas,
    origen,
    acceso_token,
    profesional_id,
    puesto_id
  ) values (
    v_negocio_id,
    v_cliente_id,
    v_nombre,
    v_telefono,
    v_servicio_nombre,
    p_servicio_id,
    v_servicio_precio,
    p_fecha,
    p_hora,
    v_duracion,
    'confirmado',
    '',
    'online',
    v_token,
    v_prof,
    v_puesto
  );

  return jsonb_build_object(
    'ok', true,
    'acceso_token', v_token,
    'fecha', p_fecha,
    'hora', to_char(p_hora, 'HH24:MI'),
    'duracion_min', v_duracion,
    'servicio', v_servicio_nombre,
    'profesional_id', v_prof,
    'slug', p_slug
  );
end;
$$;

-- Mismos permisos que la ronda 11: solo service_role ejecuta.
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from public;
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from anon;
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from authenticated;
grant execute on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) to service_role;

commit;
```

---

## 2) Rollback

> **ADVERTENCIA: DESTRUCTIVO. Nunca correr en producción.** Borra la tabla de
> teléfonos bloqueados (se pierden los bloqueos cargados) y deja
> `crear_reserva_online` sin el chequeo de bloqueo hasta restaurar la versión
> de la ronda 11. La app de la ronda 12 lee/escribe esa tabla: sin ella, el
> panel de Reservas y Configuración fallan al listar/bloquear.

```sql
begin;

-- ATENCIÓN: DESTRUCTIVO. Solo para entornos de prueba / decisión explícita.
drop table if exists public.telefonos_bloqueados;

-- Para volver a la versión exacta de la ronda 11 de crear_reserva_online
-- (sin el chequeo de bloqueo), re-ejecutar su definición de
-- docs/ronda11-sql.md (sección 3).

commit;
```

---

## 3) Verificación

Consultas de **solo lectura**. Valores esperados en los comentarios.

```sql
-- 1) Tabla: columnas y constraints (telefono 10 dígitos; unique negocio+telefono).
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'telefonos_bloqueados'
order by ordinal_position;
-- esperado: id uuid / negocio_id uuid NO / telefono text NO / motivo text NULL / created_at timestamptz NO

select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.telefonos_bloqueados'::regclass
order by conname;
-- esperado: primary key (id), unique (negocio_id, telefono), check ^[0-9]{10}$, fk negocio_id on delete cascade

-- 2) RLS activo.
select c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'telefonos_bloqueados';
-- esperado: relrowsecurity = true

-- 3) Policies: select / insert / delete por membresía (3 filas).
select policyname, cmd, roles
from pg_policies
where schemaname = 'public'
  and tablename = 'telefonos_bloqueados'
order by policyname;
-- esperado: telefonos_bloqueados_delete (DELETE), _insert (INSERT), _select (SELECT), todas {authenticated}

-- 4) Grants de tabla: anon nada; authenticated select/insert/delete; service_role todo.
select
  has_table_privilege('anon', 'public.telefonos_bloqueados', 'select') as anon_select,
  has_table_privilege('anon', 'public.telefonos_bloqueados', 'insert') as anon_insert,
  has_table_privilege('anon', 'public.telefonos_bloqueados', 'update') as anon_update,
  has_table_privilege('anon', 'public.telefonos_bloqueados', 'delete') as anon_delete,
  has_table_privilege('authenticated', 'public.telefonos_bloqueados', 'select') as auth_select,
  has_table_privilege('authenticated', 'public.telefonos_bloqueados', 'insert') as auth_insert,
  has_table_privilege('authenticated', 'public.telefonos_bloqueados', 'update') as auth_update,
  has_table_privilege('authenticated', 'public.telefonos_bloqueados', 'delete') as auth_delete,
  has_table_privilege('service_role', 'public.telefonos_bloqueados', 'select') as service_select;
-- esperado: anon_* en false; auth_select/auth_insert/auth_delete true; auth_update false; service_select true

-- 5) crear_reserva_online: conserva firma y permisos (solo service_role).
select p.oid::regprocedure as firma,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       has_function_privilege('service_role', p.oid, 'execute') as service_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'crear_reserva_online';
-- esperado: 1 fila; firma = crear_reserva_online(text,uuid,date,time without time zone,uuid,text,text);
--           security_definer = true; anon_exec/auth_exec = false; service_exec = true

-- 6) La definición incluye el chequeo de teléfono bloqueado y el lock por negocio.
select pg_get_functiondef(p.oid) like '%public.telefonos_bloqueados%' as chequea_bloqueados,
       pg_get_functiondef(p.oid) like '%''motivo'', ''bloqueado''%' as devuelve_bloqueado,
       pg_get_functiondef(p.oid) like '%''reserva:''%' as lock_por_negocio
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'crear_reserva_online';
-- esperado: true, true, true

-- 7) Referencia: cuántos bloqueos hay (informativo).
select count(*) as filas_telefonos_bloqueados from public.telefonos_bloqueados;
```
