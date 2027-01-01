# Ronda 11 — Seguridad de reservas online: rate limit persistente + lock por negocio — Ejecutado en producción el 01/01/2027

> Este SQL es **aditivo e idempotente**: se puede correr dos veces sin romper
> nada. Ejecutado en producción el 01/01/2027 (verificado el 01/01/2027). Lo
> corre manualmente el dueño en el Sandbox / producción.
>
> - **Hallazgos que cubre** (auditoría de reservas online): #2 rate limit por
>   IP en memoria del proceso → tabla + RPC persistentes; #4 race condition de
>   los topes de hora/teléfono → lock por negocio (sin fecha) tomado ANTES de
>   contar.
> - **RLS intacto**: no se crean ni modifican policies. `rate_limite` tiene RLS
>   activado SIN políticas y sin permisos para `anon` ni `authenticated`. Las
>   funciones son `security definer`, `search_path` fijo y solo `service_role`
>   las ejecuta (el servidor, con el cliente service-role).
> - **Firma de `crear_reserva_online` sin cambios**: mismos parámetros, mismo
>   retorno, mismos permisos (revoke de public/anon/authenticated + execute
>   solo a service_role, igual que la ronda 10).
> - **La app llama a `rate_limite_consumir` en cada intento** (crear reserva,
>   disponibilidad, cancelar y página de "Tu turno"). Si el código nuevo se
>   despliega sin este SQL, crear reserva queda rechazando (fail-closed) hasta
>   aplicar la función.
> - **Zona horaria**: `rate_limite_consumir` usa `now()` (timestamptz, sin
>   huso) para alinear la ventana; no hay comparaciones con hora local.

---

## 1) SQL aditivo

```sql
begin;

-- ===========================================================================
-- 1. Tabla del rate limit persistente (Ronda 11)
-- ===========================================================================
-- Una fila por (clave, ventana_fin). La ventana es fija y alineada al reloj
-- (bloques de p_ventana_seg segundos): al cambiar el bloque, la fila nueva
-- arranca en 1 y las viejas se limpian solas.
-- Sin políticas RLS y sin permisos para anon/authenticated: solo la toca la
-- función security definer y, a lo sumo, service_role.
create table if not exists public.rate_limite (
  clave text not null,
  ventana_fin timestamptz not null,
  intentos integer not null default 0,
  primary key (clave, ventana_fin)
);

-- Para la limpieza oportunista de ventanas vencidas.
create index if not exists rate_limite_ventana_fin_idx
  on public.rate_limite (ventana_fin);

alter table public.rate_limite enable row level security;

revoke all on table public.rate_limite from public;
revoke all on table public.rate_limite from anon;
revoke all on table public.rate_limite from authenticated;
grant select, insert, update, delete on table public.rate_limite to service_role;

-- ===========================================================================
-- 2. Consumir un intento (UPSERT atómico por clave + ventana)
-- ===========================================================================
-- Devuelve TRUE si el intento entra en el tope (intentos <= p_max) y FALSE si
-- ya se superó el tope (o si los parámetros son inválidos: fail-closed).
-- La ventana es fija: ventana_fin = próximo múltiplo de p_ventana_seg (epoch).
-- La limpieza de vencidas ocurre con probabilidad baja (~1%) en cada llamada
-- para que la tabla no crezca sin control sin pagar un DELETE por request.
create or replace function public.rate_limite_consumir(
  p_clave text,
  p_ventana_seg int,
  p_max int
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_ahora timestamptz := now();
  v_fin timestamptz;
  v_intentos integer;
begin
  if p_clave is null or length(btrim(p_clave)) = 0
     or p_ventana_seg is null or p_ventana_seg <= 0
     or p_max is null or p_max <= 0 then
    return false;
  end if;

  -- Próximo borde de ventana estrictamente posterior a ahora. Alineado al
  -- epoch: con p_ventana_seg = 600 caen bloques de 10 minutos.
  v_fin := to_timestamp(
    (
      (floor(extract(epoch from v_ahora) / p_ventana_seg) + 1)
      * p_ventana_seg
    )::double precision
  );

  insert into public.rate_limite (clave, ventana_fin, intentos)
  values (p_clave, v_fin, 1)
  on conflict (clave, ventana_fin)
  do update set intentos = public.rate_limite.intentos + 1
  returning intentos into v_intentos;

  -- Limpieza oportunista (~1% de las llamadas) de ventanas ya vencidas.
  if random() < 0.01 then
    delete from public.rate_limite
     where ventana_fin < v_ahora;
  end if;

  return v_intentos <= p_max;
end;
$$;

-- Solo el servidor (service_role) ejecuta la función.
revoke all on function public.rate_limite_consumir(text, integer, integer) from public;
revoke all on function public.rate_limite_consumir(text, integer, integer) from anon;
revoke all on function public.rate_limite_consumir(text, integer, integer) from authenticated;
grant execute on function public.rate_limite_consumir(text, integer, integer) to service_role;

-- ===========================================================================
-- 3. crear_reserva_online (v2): lock por NEGOCIO, no por negocio + fecha
-- ===========================================================================
-- Único cambio respecto de la ronda 10: el pg_advisory_xact_lock se toma
-- sobre el NEGOCIO (hash de 'reserva:' || negocio_id) y se toma ANTES de
-- contar los topes de última hora y por teléfono. Así dos reservas
-- concurrentes en fechas distintas del mismo negocio se serializan y no
-- pueden esquivar los topes.
-- Misma firma, mismos permisos, mismo resto de la lógica (sin cambios).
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

-- Mismos permisos que la ronda 10: solo service_role ejecuta.
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from public;
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from anon;
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from authenticated;
grant execute on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) to service_role;

commit;
```

---

## 2) Rollback

> **ADVERTENCIA: DESTRUCTIVO. Nunca correr en producción.** Borra la tabla del
> rate limit (se pierden los contadores en curso) y la función. Con el código de
> la ronda 11 desplegado, crear reserva queda rechazando (fail-closed) hasta
> restaurar la función o volver el código a la ronda 10.
>
> La firma y los permisos de `crear_reserva_online` no cambian con la ronda 11.
> Para volver al lock por negocio + fecha de la ronda 10, re-ejecutar la
> definición de `crear_reserva_online` de `docs/ronda10-sql.md` (sección 4).

```sql
begin;

-- ATENCIÓN: DESTRUCTIVO. Solo para entornos de prueba / decisión explícita.
drop function if exists public.rate_limite_consumir(text, int, int);
drop table if exists public.rate_limite;

commit;
```

---

## 3) Verificación

Consultas de **solo lectura**. Valores esperados en los comentarios.

```sql
-- 1) Tabla: columnas y PK (clave, ventana_fin).
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'rate_limite'
order by ordinal_position;
-- esperado: clave text NO / ventana_fin timestamptz NO / intentos integer NO

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'rate_limite'
order by indexname;
-- esperado: rate_limite_pkey (clave, ventana_fin) + rate_limite_ventana_fin_idx

-- 2) RLS activo y sin políticas.
select c.relname, c.relrowsecurity, c.relforcerowsecurity
from pg_class c
join pg_namespace n on n.oid = c.relnamespace
where n.nspname = 'public'
  and c.relname = 'rate_limite';
-- esperado: relrowsecurity = true

select count(*) as policies_rate_limite
from pg_policy
where polrelid = 'public.rate_limite'::regclass;
-- esperado: 0

-- 3) Sin permisos para anon ni authenticated sobre la tabla.
select
  has_table_privilege('anon', 'public.rate_limite', 'select') as anon_select,
  has_table_privilege('anon', 'public.rate_limite', 'insert') as anon_insert,
  has_table_privilege('anon', 'public.rate_limite', 'update') as anon_update,
  has_table_privilege('anon', 'public.rate_limite', 'delete') as anon_delete,
  has_table_privilege('authenticated', 'public.rate_limite', 'select') as auth_select,
  has_table_privilege('authenticated', 'public.rate_limite', 'insert') as auth_insert,
  has_table_privilege('authenticated', 'public.rate_limite', 'update') as auth_update,
  has_table_privilege('authenticated', 'public.rate_limite', 'delete') as auth_delete,
  has_table_privilege('service_role', 'public.rate_limite', 'select') as service_select;
-- esperado: los ocho de anon/authenticated en false; service_select = true

-- 4) Función rate_limite_consumir: existe, security definer, search_path fijo.
select p.oid::regprocedure as firma,
       p.prosecdef as security_definer,
       p.proconfig as config_funcion,
       pg_get_userbyid(p.proowner) as duenio
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'rate_limite_consumir';
-- esperado: 1 fila; security_definer = true; config_funcion incluye search_path=public

-- 5) Solo service_role ejecuta rate_limite_consumir.
select
  has_function_privilege('anon', 'public.rate_limite_consumir(text, integer, integer)', 'execute') as anon_exec,
  has_function_privilege('authenticated', 'public.rate_limite_consumir(text, integer, integer)', 'execute') as auth_exec,
  has_function_privilege('service_role', 'public.rate_limite_consumir(text, integer, integer)', 'execute') as service_exec;
-- esperado: false, false, true

-- 6) crear_reserva_online conserva firma y permisos (solo service_role).
select p.oid::regprocedure as firma,
       p.prosecdef as security_definer,
       has_function_privilege('anon', p.oid, 'execute') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'execute') as auth_exec,
       has_function_privilege('service_role', p.oid, 'execute') as service_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'crear_reserva_online';
-- esperado: 1 fila; firma = crear_reserva_online(text,uuid,date,time without time zone,uuid,text,text)
--           security_definer = true; anon_exec/auth_exec = false; service_exec = true

-- 7) La definición de crear_reserva_online usa el lock por negocio y ya no el
--    lock viejo por negocio + fecha.
select pg_get_functiondef(p.oid) like '%''reserva:''%' as lock_por_negocio,
       pg_get_functiondef(p.oid) not like '%''reserva_online:''%' as sin_lock_viejo
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname = 'crear_reserva_online';
-- esperado: true, true

-- 8) Referencia: cuántas filas hay en la tabla (informativo).
select count(*) as filas_rate_limite from public.rate_limite;
```
