# Ronda 2 — SQL propuesto (NO ejecutado)

> Este archivo reúne los cambios de base de datos que necesita la Ronda 2.
> **Nada de esto se ejecutó.** La base es la de producción; el dueño revisa y
> corre manualmente lo que corresponda, en el orden indicado.

---

## Punto 3 — Un turno no se puede cobrar dos veces

El código ya evita el doble cobro con un chequeo previo, pero dos requests
simultáneos todavía podrían insertar dos cobros para el mismo turno. El índice
único parcial cierra esa carrera a nivel base.

### (a) Detectar duplicados existentes (solo `turno_id` no nulo)

Correr **primero**. Si devuelve filas, hay datos que impiden crear el índice:
hay que resolverlos manualmente antes de seguir.

```sql
-- Cobros agrupados por turno con más de un registro.
select turno_id, count(*) as cantidad
from public.cobros
where turno_id is not null
group by turno_id
having count(*) > 1
order by cantidad desc, turno_id;
```

### (b) Índice único parcial — correr SOLO si (a) devuelve 0 filas

```sql
create unique index if not exists uq_cobros_turno
  on public.cobros (turno_id)
  where turno_id is not null;
```

El `where turno_id is not null` es clave: los cobros de mostrador / cuotas sin
turno pueden repetir `turno_id = null` sin chocar.

### (c) Cómo revertirlo

```sql
drop index if exists public.uq_cobros_turno;
```

> El código (`registrarCobroContexto`) ya distingue el error `23505` de este
> índice (`uq_cobros_turno` → "Este turno ya está cobrado.") del choque del PK
> de `cobros` ("Ese cobro ya se registró"). Funciona con o sin el índice; el
> índice es la red de seguridad contra la carrera.

---

## Punto 7 � Portal del alumno: cuota y vencimiento

**Estado:** la RPC `obtener_portal_alumno` **NO** devuelve hoy `cuota` ni
`vence`. El frontend ya qued� listo y protegido: muestra "Tu cuota vence el
DD/MM" + la cuota **solo si** el payload trae `cuenta`; si no viene, no se
muestra nada (ni se rompe). Para habilitarlo, correr esta migraci�n propuesta.

Mantiene el contrato de seguridad vigente (0007): `security definer`,
`set search_path = public`, validaci�n por `portal_token` y retorno `null` sin
excepci�n si el token no existe (sin or�culo). Agrega �nicamente el objeto
`cuenta` al jsonb (allowlist del propio alumno: su cuota y su vencimiento). Los
grants existentes (`anon`, `authenticated`) se conservan porque
`create or replace` no los toca.

```sql
create or replace function public.obtener_portal_alumno(p_token uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_alumno record;
begin
  select ga.cliente_id, ga.negocio_id, ga.objetivo, ga.altura_cm,
         c.nombre as alumno_nombre, c.cuota, c.vence,
         n.nombre as negocio_nombre, n.rubro as negocio_rubro
    into v_alumno
    from public.gym_alumnos ga
    join public.clientes c on c.id = ga.cliente_id
    join public.negocios n on n.id = ga.negocio_id
   where ga.portal_token = p_token;

  -- Token desconocido ? null, sin excepci�n (sin or�culo).
  if not found then
    return null;
  end if;

  return jsonb_build_object(
    'alumno', jsonb_build_object('nombre', v_alumno.alumno_nombre, 'objetivo', v_alumno.objetivo, 'altura_cm', v_alumno.altura_cm),
    'cuenta', jsonb_build_object('cuota', v_alumno.cuota, 'vence', v_alumno.vence),
    'profe', jsonb_build_object('nombre', v_alumno.negocio_nombre),
    'negocio', jsonb_build_object('nombre', v_alumno.negocio_nombre, 'rubro', v_alumno.negocio_rubro),
    'asignacion', (
      select jsonb_build_object(
        'id', a.id, 'rutina', jsonb_build_object('id', r.id, 'nombre', r.nombre),
        'sesiones_total', r.sesiones_total, 'sesion_actual', a.sesion_actual, 'fecha_inicio', a.fecha_inicio,
        'sesiones', coalesce((
          select jsonb_agg(jsonb_build_object(
                   'numero_sesion', s.numero_sesion,
                   'actividades', coalesce((
                     select jsonb_agg(jsonb_build_object(
                              'id', re.id, 'nombre', e.nombre, 'grupo_muscular', e.grupo_muscular,
                              'url_video', e.url_video, 'series', re.series, 'repeticiones', re.repeticiones,
                              'descanso_seg', re.descanso_seg, 'notas', re.notas, 'orden', re.orden)
                            order by re.orden, re.id)
                       from public.gym_rutina_ejercicios re
                       join public.gym_ejercicios e on e.id = re.ejercicio_id
                      where re.sesion_id = s.id and re.negocio_id = v_alumno.negocio_id
                     ), '[]'::jsonb))
                 order by s.numero_sesion)
          from public.gym_rutina_sesiones s
         where s.rutina_id = r.id and s.negocio_id = v_alumno.negocio_id
        ), '[]'::jsonb))
        from public.gym_asignaciones a
        join public.gym_rutinas r on r.id = a.rutina_id and r.negocio_id = v_alumno.negocio_id
       where a.cliente_id = v_alumno.cliente_id and a.negocio_id = v_alumno.negocio_id and a.activa
    ),
    'completados', coalesce((
      select jsonb_agg(jsonb_build_object('rutina_ejercicio_id', gc.rutina_ejercicio_id, 'fecha', gc.fecha)
                       order by gc.fecha desc, gc.created_at desc)
        from public.gym_completados gc
       where gc.cliente_id = v_alumno.cliente_id and gc.negocio_id = v_alumno.negocio_id), '[]'::jsonb),
    'progreso', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', gp.id, 'fecha', gp.fecha, 'peso', gp.peso, 'cintura', gp.cintura,
               'cadera', gp.cadera, 'porcentaje_grasa', gp.porcentaje_grasa, 'pecho_cm', gp.pecho_cm,
               'bicep_cm', gp.bicep_cm, 'metrica1_nombre', gp.metrica1_nombre, 'metrica1_valor', gp.metrica1_valor,
               'metrica2_nombre', gp.metrica2_nombre, 'metrica2_valor', gp.metrica2_valor, 'notas', gp.notas)
             order by gp.fecha desc, gp.created_at desc)
        from public.gym_progreso gp
       where gp.cliente_id = v_alumno.cliente_id and gp.negocio_id = v_alumno.negocio_id), '[]'::jsonb),
    'pagos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', cb.id, 'fecha', cb.fecha, 'monto', cb.monto, 'concepto', cb.concepto, 'medio_pago', cb.medio_pago)
             order by cb.fecha desc, cb.created_at desc)
        from public.cobros cb
       where cb.cliente_id = v_alumno.cliente_id and cb.negocio_id = v_alumno.negocio_id), '[]'::jsonb)
  );
end;
$$;
```

Rollback: volver a la definici�n de `0007_fase7_portal.sql` (quitando
`c.cuota, c.vence` del `select` y el objeto `'cuenta'` del jsonb).
