# Ronda 10 — Reservas online (peluquería y profe) — Ejecutado en producción el 31/12/2026

> Este SQL es **aditivo e idempotente**. Ejecutado en producción el 31/12/2026
> (verificado el 31/12/2026). Lo corre manualmente el dueño en el Sandbox /
> producción.
>
> - **Todas las queries filtran por `negocio_id`** (salvo resolver el slug o
>   buscar un turno por su `acceso_token`, que son la entrada de la capability).
> - **RLS intacto**: no se crean ni modifican policies. Las funciones públicas
>   son `security definer` y solo se ejecutan desde el servidor (server actions
>   con el cliente service-role).
> - **Zona horaria**: toda comparación de fecha/hora usa
>   `now() at time zone 'America/Argentina/Tucuman'` — nunca la hora del
>   servidor (UTC).
> - **Paridad con la app**: `reserva_evaluar_slot` y `reserva_recurso_bloqueado`
>   replican `lib/domain/turnos.ts`, `lib/domain/puestos.ts` y
>   `lib/domain/reservas.ts` (duración 60 por defecto, ignora
>   `estado = 'cancelado'`, turno legacy con `profesional_id` null bloquea a
>   todos, puesto solo se consume si el servicio tiene `puesto_tipo` y hay
>   puestos activos, clases grupales activas bloquean por todos sus días). **Si
>   cambia una, cambia la otra.**
> - **Deuda conocida (flujo manual)**: `crearTurno` / `actualizarTurno` siguen
>   sin lock y sin chequeo de clases grupales. El alta manual solo hereda
>   `origen = 'manual'` por default. La reserva online sí pasa por el lock
>   (`pg_advisory_xact_lock` por negocio + fecha, tomado ANTES de elegir
>   recurso) y por todas las fuentes de bloqueo.
> - **Interruptor `config.reservas_online`**: se lee con
>   `coalesce((config -> 'reservas_online') = 'true'::jsonb, false)`, así un
>   valor no booleano nunca tira error. La action de Config debe guardar un
>   **booleano JSON real** (`true` / `false`), NUNCA texto (`"true"`).

---

## 1) SQL aditivo

```sql
begin;

-- ===========================================================================
-- 1. Marca de origen del turno
-- ===========================================================================
-- 'manual' = agenda/alta del negocio (default, flujo actual sin cambios);
-- 'online' = reserva pública (página /[slug]/reservar).
alter table public.turnos
  add column if not exists origen text not null default 'manual';

do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.turnos'::regclass
      and conname = 'turnos_origen_check'
  ) then
    alter table public.turnos
      add constraint turnos_origen_check
      check (origen in ('manual', 'online'));
  end if;
end;
$$;

-- Contador "Reservas nuevas" y tope de 20 reservas online por hora por negocio.
create index if not exists turnos_negocio_origen_created_idx
  on public.turnos (negocio_id, origen, created_at desc);

-- Antiabuso: tope de turnos futuros activos por teléfono (match por dígitos).
create index if not exists turnos_negocio_telefono_idx
  on public.turnos (negocio_id, telefono);

-- ===========================================================================
-- 2. Helpers internos (genéricos, sin nombres de rubro)
-- ===========================================================================

-- Minutos desde las 00:00 de una columna time (equivalente a minutosDeHora).
create or replace function public.reserva_minutos_de_hora(p_hora time)
returns integer
language sql
immutable
as $$
  select ((extract(hour from p_hora)::int * 60)
          + extract(minute from p_hora)::int);
$$;

-- Minutos desde las 00:00 de "HH:MM" (texto de config). NULL si es inválido.
create or replace function public.reserva_minutos_texto(p_hora text)
returns integer
language sql
immutable
as $$
  select case
    when p_hora ~ '^[0-9]{1,2}:[0-9]{2}' then
      (split_part(p_hora, ':', 1)::int * 60)
      + split_part(p_hora, ':', 2)::int
    else null
  end;
$$;

-- Configuración por rubro del motor de reservas (espejo de CONFIG_RESERVAS
-- en lib/domain/reservas.ts). Rubro desconocido / no habilitado => NULL.
-- SI CAMBIA UNA, CAMBIA LA OTRA.
create or replace function public.reserva_config_rubro(p_rubro text)
returns jsonb
language sql
immutable
as $$
  select case p_rubro
    when 'peluqueria' then jsonb_build_object(
      'usa_puestos', true,
      'bloquea_clases', false,
      'pide_profesional', true
    )
    when 'profesor' then jsonb_build_object(
      'usa_puestos', false,
      'bloquea_clases', true,
      'pide_profesional', false
    )
    else null
  end;
$$;

-- Horario efectivo de un día (0=domingo ... 6=sábado) leído de
-- `negocios.config.horarios`. Devuelve jsonb:
--   { abierto: false }                                        día cerrado
--   { abierto: true, desde, hasta, corte: {...} | null }      en minutos
-- Sin horarios configurados usa la franja histórica 08:00-20:00 (480..1200),
-- misma regla que `horasDisponibles` / `slotsDelDiaReserva`.
create or replace function public.reserva_horario_dia(p_config jsonb, p_fecha date)
returns jsonb
language plpgsql
immutable
as $$
declare
  v_horarios jsonb;
  v_dia jsonb;
  v_dow integer;
  v_desde integer;
  v_hasta integer;
  v_corte jsonb;
  v_corte_desde integer;
  v_corte_hasta integer;
begin
  v_horarios := p_config -> 'horarios';
  if v_horarios is null or (v_horarios -> 'dias') is null then
    return jsonb_build_object(
      'abierto', true,
      'desde', 8 * 60,
      'hasta', 20 * 60,
      'corte', null
    );
  end if;

  v_dow := extract(dow from p_fecha)::int;
  v_dia := v_horarios -> 'dias' -> v_dow::text;
  if v_dia is null
     or coalesce((v_dia ->> 'abierto')::boolean, false) is not true then
    return jsonb_build_object('abierto', false);
  end if;

  v_desde := public.reserva_minutos_texto(v_dia ->> 'desde');
  v_hasta := public.reserva_minutos_texto(v_dia ->> 'hasta');
  if v_desde is null or v_hasta is null or v_desde >= v_hasta then
    return jsonb_build_object('abierto', false);
  end if;

  v_corte := v_dia -> 'corte';
  if jsonb_typeof(v_corte) = 'object' then
    v_corte_desde := public.reserva_minutos_texto(v_corte ->> 'desde');
    v_corte_hasta := public.reserva_minutos_texto(v_corte ->> 'hasta');
    if v_corte_desde is not null and v_corte_hasta is not null
       and v_corte_desde < v_corte_hasta then
      return jsonb_build_object(
        'abierto', true,
        'desde', v_desde,
        'hasta', v_hasta,
        'corte', jsonb_build_object(
          'desde', v_corte_desde,
          'hasta', v_corte_hasta
        )
      );
    end if;
  end if;

  return jsonb_build_object(
    'abierto', true,
    'desde', v_desde,
    'hasta', v_hasta,
    'corte', null
  );
end;
$$;

-- ¿Un recurso está bloqueado en el intervalo [p_inicio, p_fin) (minutos)?
-- Replica lib/domain/turnos.ts + bloqueo por clases grupales:
--  - turnos: ignora estado='cancelado'; con profesionales activos bloquean
--    los turnos del propio profesional y los legacy con profesional_id null;
--    sin profesionales activos (recurso único del negocio) bloquea cualquiera.
--  - clases (si p_bloquea_clases): activo=true, por TODOS sus días
--    (dias_semana con fallback a dia_semana), solape por duracion_min;
--    profesional_id null bloquea todo el negocio; si tiene profesional,
--    bloquea solo ese recurso. Sin profesionales activos bloquea cualquiera.
-- SI CAMBIA UNA, CAMBIA LA OTRA.
create or replace function public.reserva_recurso_bloqueado(
  p_negocio_id uuid,
  p_fecha date,
  p_inicio integer,
  p_fin integer,
  p_profesional_id uuid,
  p_hay_profesionales boolean,
  p_bloquea_clases boolean
) returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_dow integer;
  v_bloqueado boolean;
begin
  select exists (
    select 1
    from public.turnos t
    where t.negocio_id = p_negocio_id
      and t.fecha = p_fecha
      and coalesce(t.estado, '') <> 'cancelado'
      and p_inicio < public.reserva_minutos_de_hora(t.hora)
                    + greatest(1, coalesce(t.duracion, 60))
      and public.reserva_minutos_de_hora(t.hora) < p_fin
      and (
        not p_hay_profesionales
        or t.profesional_id is null
        or (p_profesional_id is not null and t.profesional_id = p_profesional_id)
      )
  ) into v_bloqueado;
  if v_bloqueado then
    return true;
  end if;

  if not p_bloquea_clases then
    return false;
  end if;

  v_dow := extract(dow from p_fecha)::int;
  select exists (
    select 1
    from public.clases_grupales c
    where c.negocio_id = p_negocio_id
      and c.activo = true
      and v_dow = any(
        case
          when c.dias_semana is not null
               and coalesce(array_length(c.dias_semana, 1), 0) > 0
            then c.dias_semana
          else array[c.dia_semana]
        end
      )
      and p_inicio < public.reserva_minutos_de_hora(c.hora)
                    + greatest(1, coalesce(c.duracion_min, 60))
      and public.reserva_minutos_de_hora(c.hora) < p_fin
      and (
        not p_hay_profesionales
        or c.profesional_id is null
        or (p_profesional_id is not null and c.profesional_id = p_profesional_id)
      )
  ) into v_bloqueado;
  return v_bloqueado;
end;
$$;

-- Evaluación de un slot concreto: ¿hay recurso libre y puesto libre?
-- Devuelve { libre, motivo?, profesional_id, puesto_id }.
--  - Puestos: solo si la config lo pide, el servicio tiene puesto_tipo y el
--    negocio tiene puestos activos. Se asigna el primer puesto activo del
--    tipo (por nombre) sin solape; un turno con puesto_id null no bloquea.
--  - Recursos: el profesional pedido, o el primero libre en orden de nombre
--    ("me da igual" / profe), o el recurso único del negocio si no hay
--    profesionales activos.
-- SI CAMBIA UNA, CAMBIA LA OTRA (lib/domain/reservas.ts).
create or replace function public.reserva_evaluar_slot(
  p_negocio_id uuid,
  p_fecha date,
  p_hora time,
  p_duracion_min integer,
  p_profesional_id uuid,
  p_hay_profesionales boolean,
  p_usa_puestos boolean,
  p_hay_puestos boolean,
  p_tipo_puesto text,
  p_bloquea_clases boolean
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_inicio integer;
  v_fin integer;
  v_puesto_id uuid;
  v_prof uuid;
  v_existe boolean;
begin
  v_inicio := public.reserva_minutos_de_hora(p_hora);
  v_fin := v_inicio + greatest(1, coalesce(p_duracion_min, 60));

  -- Puestos (regla de lib/domain/puestos.ts).
  if p_usa_puestos and p_hay_puestos and p_tipo_puesto is not null then
    select pu.id
      into v_puesto_id
      from public.puestos pu
     where pu.negocio_id = p_negocio_id
       and pu.activo = true
       and pu.tipo = p_tipo_puesto
       and not exists (
         select 1
         from public.turnos t
         where t.negocio_id = p_negocio_id
           and t.fecha = p_fecha
           and coalesce(t.estado, '') <> 'cancelado'
           and t.puesto_id = pu.id
           and v_inicio < public.reserva_minutos_de_hora(t.hora)
                         + greatest(1, coalesce(t.duracion, 60))
           and public.reserva_minutos_de_hora(t.hora) < v_fin
       )
     order by pu.nombre
     limit 1;

    if v_puesto_id is null then
      return jsonb_build_object(
        'libre', false,
        'motivo', 'puesto',
        'profesional_id', null,
        'puesto_id', null
      );
    end if;
  end if;

  -- Profesional pedido explícitamente.
  if p_profesional_id is not null then
    select exists (
      select 1
      from public.profesionales p
      where p.id = p_profesional_id
        and p.negocio_id = p_negocio_id
        and p.activo = true
    ) into v_existe;
    if not v_existe then
      return jsonb_build_object(
        'libre', false,
        'motivo', 'recurso',
        'profesional_id', null,
        'puesto_id', v_puesto_id
      );
    end if;
    if public.reserva_recurso_bloqueado(
      p_negocio_id, p_fecha, v_inicio, v_fin,
      p_profesional_id, p_hay_profesionales, p_bloquea_clases
    ) then
      return jsonb_build_object(
        'libre', false,
        'motivo', 'recurso',
        'profesional_id', null,
        'puesto_id', v_puesto_id
      );
    end if;
    return jsonb_build_object(
      'libre', true,
      'profesional_id', p_profesional_id,
      'puesto_id', v_puesto_id
    );
  end if;

  -- "Me da igual" / profe: primer profesional libre (orden por nombre).
  if p_hay_profesionales then
    for v_prof in
      select p.id
      from public.profesionales p
      where p.negocio_id = p_negocio_id
        and p.activo = true
      order by p.nombre
    loop
      if not public.reserva_recurso_bloqueado(
        p_negocio_id, p_fecha, v_inicio, v_fin,
        v_prof, true, p_bloquea_clases
      ) then
        return jsonb_build_object(
          'libre', true,
          'profesional_id', v_prof,
          'puesto_id', v_puesto_id
        );
      end if;
    end loop;
    return jsonb_build_object(
      'libre', false,
      'motivo', 'recurso',
      'profesional_id', null,
      'puesto_id', v_puesto_id
    );
  end if;

  -- Sin profesionales activos: recurso único del negocio (legacy).
  if public.reserva_recurso_bloqueado(
    p_negocio_id, p_fecha, v_inicio, v_fin,
    null, false, p_bloquea_clases
  ) then
    return jsonb_build_object(
      'libre', false,
      'motivo', 'recurso',
      'profesional_id', null,
      'puesto_id', v_puesto_id
    );
  end if;
  return jsonb_build_object(
    'libre', true,
    'profesional_id', null,
    'puesto_id', v_puesto_id
  );
end;
$$;

-- ===========================================================================
-- 3. Disponibilidad pública (SOLO horarios libres/ocupados)
-- ===========================================================================
-- Devuelve { ok: false, motivo } o
--          { ok: true, fecha, duracion_min, horarios: [{ hora, libre }] }.
-- Nunca devuelve nombres, teléfonos ni ids de clientes.
create or replace function public.disponibilidad_reservas(
  p_slug text,
  p_servicio_id uuid,
  p_fecha date,
  p_profesional_id uuid default null
) returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_anticipacion constant interval := interval '2 hours';
  c_dias_max constant integer := 30;
  v_negocio_id uuid;
  v_rubro text;
  v_config jsonb;
  v_cfg jsonb;
  v_servicio_duracion integer;
  v_servicio_puesto text;
  v_ahora timestamp;
  v_horario jsonb;
  v_desde integer;
  v_hasta integer;
  v_duracion integer;
  v_hay_profesionales boolean;
  v_hay_puestos boolean;
  v_existe boolean;
  v_slot_min integer;
  v_slot_ts timestamp;
  v_hora_slot time;
  v_eval jsonb;
  v_horarios jsonb := '[]'::jsonb;
begin
  if p_slug is null or p_servicio_id is null or p_fecha is null then
    return jsonb_build_object('ok', false, 'motivo', 'datos_invalidos');
  end if;

  select n.id, n.rubro, coalesce(n.config, '{}'::jsonb)
    into v_negocio_id, v_rubro, v_config
    from public.negocios n
   where n.slug = p_slug
   limit 1;
  if v_negocio_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  v_cfg := public.reserva_config_rubro(v_rubro);
  if v_cfg is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  -- Interruptor apagado por defecto (Config guarda booleano JSON real, nunca
  -- texto; comparar contra 'true'::jsonb evita errores con valores raros).
  if coalesce((v_config -> 'reservas_online') = 'true'::jsonb, false) is not true then
    return jsonb_build_object('ok', false, 'motivo', 'apagada');
  end if;

  select s.duracion_min,
         case when s.puesto_tipo in ('silla', 'lavatorio', 'otro')
           then s.puesto_tipo else null end
    into v_servicio_duracion, v_servicio_puesto
    from public.servicios s
   where s.id = p_servicio_id
     and s.negocio_id = v_negocio_id
     and s.activo = true;
  -- `duracion_min` es nullable: un servicio activo con duración NULL usa 60.
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  if p_profesional_id is not null then
    select exists (
      select 1
      from public.profesionales p
      where p.id = p_profesional_id
        and p.negocio_id = v_negocio_id
        and p.activo = true
    ) into v_existe;
    if not v_existe then
      return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
    end if;
  end if;

  -- Ventana en hora de Tucumán (nunca UTC del servidor).
  v_ahora := now() at time zone 'America/Argentina/Tucuman';
  if p_fecha < v_ahora::date
     or p_fecha > v_ahora::date + c_dias_max then
    return jsonb_build_object('ok', false, 'motivo', 'fuera_de_rango');
  end if;

  v_horario := public.reserva_horario_dia(v_config, p_fecha);
  if coalesce((v_horario ->> 'abierto')::boolean, false) is not true then
    return jsonb_build_object(
      'ok', true,
      'fecha', p_fecha,
      'duracion_min', greatest(1, coalesce(v_servicio_duracion, 60)),
      'horarios', '[]'::jsonb
    );
  end if;

  v_desde := (v_horario ->> 'desde')::int;
  v_hasta := (v_horario ->> 'hasta')::int;
  v_duracion := greatest(1, coalesce(v_servicio_duracion, 60));

  select exists (
    select 1 from public.profesionales p
    where p.negocio_id = v_negocio_id and p.activo = true
  ) into v_hay_profesionales;
  select exists (
    select 1 from public.puestos pu
    where pu.negocio_id = v_negocio_id and pu.activo = true
  ) into v_hay_puestos;

  v_slot_min := v_desde;
  while v_slot_min + v_duracion <= v_hasta loop
    -- Corte (mediodía): el turno no puede pisarlo.
    if jsonb_typeof(v_horario -> 'corte') = 'object'
       and v_slot_min < (v_horario -> 'corte' ->> 'hasta')::int
       and v_slot_min + v_duracion > (v_horario -> 'corte' ->> 'desde')::int then
      v_slot_min := v_slot_min + 30;
      continue;
    end if;

    v_slot_ts := p_fecha::timestamp + make_interval(mins => v_slot_min);

    -- Anticipación mínima de 2 h en hora de Tucumán.
    if v_slot_ts < v_ahora + c_anticipacion then
      v_slot_min := v_slot_min + 30;
      continue;
    end if;

    v_hora_slot := v_slot_ts::time;
    v_eval := public.reserva_evaluar_slot(
      v_negocio_id,
      p_fecha,
      v_hora_slot,
      v_duracion,
      p_profesional_id,
      v_hay_profesionales,
      coalesce((v_cfg ->> 'usa_puestos')::boolean, false),
      v_hay_puestos,
      v_servicio_puesto,
      coalesce((v_cfg ->> 'bloquea_clases')::boolean, false)
    );

    v_horarios := v_horarios || jsonb_build_array(
      jsonb_build_object(
        'hora', to_char(v_hora_slot, 'HH24:MI'),
        'libre', coalesce((v_eval ->> 'libre')::boolean, false)
      )
    );

    v_slot_min := v_slot_min + 30;
  end loop;

  return jsonb_build_object(
    'ok', true,
    'fecha', p_fecha,
    'duracion_min', v_duracion,
    'horarios', v_horarios
  );
end;
$$;

-- ===========================================================================
-- 4. Crear reserva online (transaccional con lock por negocio + fecha)
-- ===========================================================================
-- Devuelve { ok: true, acceso_token, fecha, hora, duracion_min, servicio,
--            profesional_id, slug }
-- o { ok: false, motivo } con motivo en:
--   datos_invalidos | no_disponible | apagada | fuera_de_rango | anticipacion
--   | fuera_de_horario | demasiadas | tope_telefono | ocupado
-- El lock se toma por NEGOCIO + FECHA (no por recurso) y ANTES de elegir
-- recurso: dos reservas simultáneas "me da igual" no pueden quedarse con el
-- mismo profesional.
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

  -- LOCK por negocio + fecha, ANTES de leer config/servicio/elegir recurso.
  perform pg_advisory_xact_lock(
    hashtextextended(
      'reserva_online:' || v_negocio_id::text || ':' || p_fecha::text,
      0::bigint
    )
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

-- ===========================================================================
-- 5. Cancelación pública desde "Tu turno" (>= 3 h antes, hora de Tucumán)
-- ===========================================================================
-- Cancela SOLO esa fila (ignora serie_id: nunca cancela la serie). Vale para
-- cualquier turno con token (online o manual). Idempotente: si ya está
-- cancelado devuelve ok.
create or replace function public.cancelar_reserva_online(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  c_horas_min constant integer := 3;
  v_id uuid;
  v_negocio_id uuid;
  v_fecha date;
  v_hora time;
  v_estado text;
  v_ahora timestamp;
  v_inicio timestamp;
begin
  if p_token is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  -- El token es la capability: resolvemos id + negocio dueño.
  select t.id, t.negocio_id, t.fecha, t.hora, t.estado
    into v_id, v_negocio_id, v_fecha, v_hora, v_estado
    from public.turnos t
   where t.acceso_token = p_token
   for update;
  if v_id is null then
    return jsonb_build_object('ok', false, 'motivo', 'no_disponible');
  end if;

  if v_estado = 'cancelado' then
    return jsonb_build_object('ok', true, 'estado', 'cancelado');
  end if;
  if coalesce(v_estado, '') <> 'confirmado' then
    return jsonb_build_object('ok', false, 'motivo', 'no_cancelable');
  end if;

  v_ahora := now() at time zone 'America/Argentina/Tucuman';
  v_inicio := v_fecha + v_hora;
  if v_inicio - v_ahora < make_interval(hours => c_horas_min) then
    return jsonb_build_object('ok', false, 'motivo', 'muy_tarde');
  end if;

  update public.turnos t
     set estado = 'cancelado'
   where t.id = v_id
     and t.negocio_id = v_negocio_id
     and t.estado = 'confirmado';
  if not found then
    return jsonb_build_object('ok', false, 'motivo', 'no_cancelable');
  end if;

  return jsonb_build_object('ok', true, 'estado', 'cancelado');
end;
$$;

-- ===========================================================================
-- 5b. Grants de tablas usadas por reservas online (solo SUMA permisos)
-- ===========================================================================
-- /[slug]/reservar lee `servicios` y `profesionales` con service-role; la
-- Configuración/catálogo lee y edita `servicios` con authenticated (la RLS
-- por membresía ya existe desde 0011, acá no se toca RLS). En PROD estos
-- grants ya existen (es no-op); en el Sandbox ya está aplicado. Sin revoke:
-- solo se agregan permisos idempotentes.
grant select, insert, update, delete on table public.servicios to authenticated, service_role;
grant select, insert, update, delete on table public.profesionales to service_role;

-- ===========================================================================
-- 6. Permisos: solo el rol del servidor (service_role)
-- ===========================================================================
-- Las funciones internas no se exponen a ningún rol de API.
revoke all on function public.reserva_minutos_de_hora(time) from public;
revoke all on function public.reserva_minutos_de_hora(time) from anon;
revoke all on function public.reserva_minutos_de_hora(time) from authenticated;
revoke all on function public.reserva_minutos_texto(text) from public;
revoke all on function public.reserva_minutos_texto(text) from anon;
revoke all on function public.reserva_minutos_texto(text) from authenticated;
revoke all on function public.reserva_config_rubro(text) from public;
revoke all on function public.reserva_config_rubro(text) from anon;
revoke all on function public.reserva_config_rubro(text) from authenticated;
revoke all on function public.reserva_horario_dia(jsonb, date) from public;
revoke all on function public.reserva_horario_dia(jsonb, date) from anon;
revoke all on function public.reserva_horario_dia(jsonb, date) from authenticated;
revoke all on function public.reserva_recurso_bloqueado(uuid, date, integer, integer, uuid, boolean, boolean) from public;
revoke all on function public.reserva_recurso_bloqueado(uuid, date, integer, integer, uuid, boolean, boolean) from anon;
revoke all on function public.reserva_recurso_bloqueado(uuid, date, integer, integer, uuid, boolean, boolean) from authenticated;
revoke all on function public.reserva_evaluar_slot(uuid, date, time, integer, uuid, boolean, boolean, boolean, text, boolean) from public;
revoke all on function public.reserva_evaluar_slot(uuid, date, time, integer, uuid, boolean, boolean, boolean, text, boolean) from anon;
revoke all on function public.reserva_evaluar_slot(uuid, date, time, integer, uuid, boolean, boolean, boolean, text, boolean) from authenticated;

-- API pública del motor: revoke total y execute SOLO a service_role.
revoke all on function public.disponibilidad_reservas(text, uuid, date, uuid) from public;
revoke all on function public.disponibilidad_reservas(text, uuid, date, uuid) from anon;
revoke all on function public.disponibilidad_reservas(text, uuid, date, uuid) from authenticated;
grant execute on function public.disponibilidad_reservas(text, uuid, date, uuid) to service_role;

revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from public;
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from anon;
revoke all on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) from authenticated;
grant execute on function public.crear_reserva_online(text, uuid, date, time, uuid, text, text) to service_role;

revoke all on function public.cancelar_reserva_online(uuid) from public;
revoke all on function public.cancelar_reserva_online(uuid) from anon;
revoke all on function public.cancelar_reserva_online(uuid) from authenticated;
grant execute on function public.cancelar_reserva_online(uuid) to service_role;

commit;
```

---

## 2) Rollback

> **ADVERTENCIA: DESTRUCTIVO.** Borra todas las funciones de la ronda y la
> columna `turnos.origen`: se pierde la marca `online`/`manual` de los turnos
> ya creados (vuelven todos a `'manual'` al recrearla). No toca clientes ni
> turnos, solo pierde el origen y las reservas online dejarían de funcionar.
>
> Nota: el bloque 5b (grants de tabla de `servicios`/`profesionales`) NO se
> revierte: son permisos que faltaban y que también usan el catálogo, la
> agenda y "Tu turno".

```sql
begin;

drop function if exists public.cancelar_reserva_online(uuid);
drop function if exists public.crear_reserva_online(text, uuid, date, time, uuid, text, text);
drop function if exists public.disponibilidad_reservas(text, uuid, date, uuid);
drop function if exists public.reserva_evaluar_slot(uuid, date, time, integer, uuid, boolean, boolean, boolean, text, boolean);
drop function if exists public.reserva_recurso_bloqueado(uuid, date, integer, integer, uuid, boolean, boolean);
drop function if exists public.reserva_horario_dia(jsonb, date);
drop function if exists public.reserva_config_rubro(text);
drop function if exists public.reserva_minutos_texto(text);
drop function if exists public.reserva_minutos_de_hora(time);

drop index if exists public.turnos_negocio_telefono_idx;
drop index if exists public.turnos_negocio_origen_created_idx;

alter table public.turnos drop constraint if exists turnos_origen_check;
alter table public.turnos drop column if exists origen;

commit;
```

---

## 3) Verificación

```sql
-- 1) Columna turnos.origen (default 'manual', not null).
select column_name, data_type, column_default, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'turnos'
  and column_name = 'origen';

-- 2) Constraint del check.
select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.turnos'::regclass
  and conname = 'turnos_origen_check';

-- 3) Índices nuevos.
select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'turnos'
  and indexname in (
    'turnos_negocio_origen_created_idx',
    'turnos_negocio_telefono_idx'
  )
order by indexname;

-- 4) Funciones: deben existir las 9; las 3 públicas + helpers internos
--    con security definer (prosecdef = true) y search_path = public.
select p.proname,
       p.prosecdef,
       pg_get_function_identity_arguments(p.oid) as argumentos,
       p.proconfig
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'reserva_minutos_de_hora',
    'reserva_minutos_texto',
    'reserva_config_rubro',
    'reserva_horario_dia',
    'reserva_recurso_bloqueado',
    'reserva_evaluar_slot',
    'disponibilidad_reservas',
    'crear_reserva_online',
    'cancelar_reserva_online'
  )
order by p.proname;

-- 5) Grants de la API pública: service_role = true; anon/authenticated = false.
select p.proname,
       has_function_privilege('service_role', p.oid, 'EXECUTE') as service_role_exec,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname in (
    'disponibilidad_reservas',
    'crear_reserva_online',
    'cancelar_reserva_online'
  )
order by p.proname;

-- 6) Helpers internos: anon/authenticated = false en todos los reserva_*.
select p.proname,
       has_function_privilege('anon', p.oid, 'EXECUTE') as anon_exec,
       has_function_privilege('authenticated', p.oid, 'EXECUTE') as authenticated_exec
from pg_proc p
join pg_namespace n on n.oid = p.pronamespace
where n.nspname = 'public'
  and p.proname like 'reserva_%'
order by p.proname;

-- 8) Grants de tablas para reservas online (bloque 5b):
--    servicios: authenticated (CRUD) + service_role (select)
--    profesionales: service_role (select)
select table_name,
       grantee,
       string_agg(privilege_type, ', ' order by privilege_type) as privilegios
from information_schema.role_table_grants
where table_schema = 'public'
  and table_name in ('servicios', 'profesionales')
  and grantee in ('authenticated', 'service_role')
group by table_name, grantee
order by table_name, grantee;

-- 7) Conteo de turnos por origen (informativo; arranca en 0 online).
select origen, count(*) as turnos
from public.turnos
group by origen
order by origen;
```
