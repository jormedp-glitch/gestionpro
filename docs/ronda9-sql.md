# Ronda 9 — Clases grupales con varios días · SQL pendiente (NO ejecutado)

> Este SQL es **aditivo e idempotente**. No se ejecutó contra ninguna base: el
> dueño lo corre manualmente en producción **antes** del push/deploy. Mientras
> la columna `dias_semana` no exista, la app sigue funcionando con
> `dia_semana` como único día (fallback en dominio, lectura y acciones).
>
> No toca `clase_inscripciones`, `clase_asistencias` ni la RPC `inscribir_clase`:
> ya trabajan por clase y por fecha, así que una clase de varios días comparte
> una sola lista de inscriptos y la asistencia se sigue guardando por
> `(clase_id, alumno_id, fecha)`.

---

## SQL aditivo

```sql
begin;

-- 1) Columna nueva: días de la semana de la clase (0=domingo ... 6=sábado).
--    Se mantiene `dia_semana` (not null) con el PRIMER día en orden
--    lunes..domingo, por compatibilidad y orden.
alter table public.clases_grupales
  add column if not exists dias_semana integer[];

-- 2) Backfill idempotente de las clases existentes: cada una con su único día.
update public.clases_grupales
   set dias_semana = array[dia_semana]
 where dias_semana is null;

-- 3) Constraint (solo si no existe): 1..7 días, sin repetidos, cada valor 0..6.
--    NULL se permite a propósito para no romper a la app anterior en la ventana
--    entre este SQL y el deploy; la app nueva siempre escribe `dias_semana` y
--    el fallback de lectura usa `dia_semana` si viniera NULL.
do $$
begin
  if not exists (
    select 1
    from pg_constraint
    where conrelid = 'public.clases_grupales'::regclass
      and conname = 'clases_grupales_dias_semana_check'
  ) then
    alter table public.clases_grupales
      add constraint clases_grupales_dias_semana_check check (
        dias_semana is null
        or (
          array_ndims(dias_semana) = 1
          and cardinality(dias_semana) between 1 and 7
          and coalesce(dias_semana <@ array[0,1,2,3,4,5,6], false)
          and array_position(dias_semana, null) is null
          and coalesce(array_length(array_positions(dias_semana, 0), 1), 0) <= 1
          and coalesce(array_length(array_positions(dias_semana, 1), 1), 0) <= 1
          and coalesce(array_length(array_positions(dias_semana, 2), 1), 0) <= 1
          and coalesce(array_length(array_positions(dias_semana, 3), 1), 0) <= 1
          and coalesce(array_length(array_positions(dias_semana, 4), 1), 0) <= 1
          and coalesce(array_length(array_positions(dias_semana, 5), 1), 0) <= 1
          and coalesce(array_length(array_positions(dias_semana, 6), 1), 0) <= 1
        )
      );
  end if;
end
$$;

commit;
```

## Rollback

```sql
begin;

alter table public.clases_grupales
  drop constraint if exists clases_grupales_dias_semana_check;

alter table public.clases_grupales
  drop column if exists dias_semana;

commit;
```

## Verificación

```sql
-- 1) Clases con dias_semana null: debe dar 0.
select count(*) as clases_con_dias_semana_null
from public.clases_grupales
where dias_semana is null;

-- 2) Columna nueva (integer[], nullable; `dia_semana` sigue not null).
select column_name, data_type, udt_name, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'clases_grupales'
order by ordinal_position;

-- 3) Constraint nueva y las existentes (dia_semana/duración/cupo intactas).
select conname, pg_get_constraintdef(oid) as definicion
from pg_constraint
where conrelid = 'public.clases_grupales'::regclass
order by conname;

-- 4) Muestra rápida del backfill.
select id, negocio_id, nombre, dia_semana, dias_semana
from public.clases_grupales
order by negocio_id, dia_semana, hora;
```

## Notas

- `dias_semana` es la fuente principal de días; `dia_semana` queda como el
  **primer día elegido en orden lunes..domingo** (p. ej. domingo + lunes →
  `dias_semana = {1,0}`, `dia_semana = 1`). Las clases viejas conservan su
  único `dia_semana` y el backfill las deja con `dias_semana = {dia_semana}`.
- El constraint acepta `NULL` a propósito (compatibilidad con la app que esté
  desplegada durante la ventana entre este SQL y el deploy); cualquier arreglo
  no nulo debe tener 1..7 días, sin repetidos y cada día entre 0 y 6.
- No se agregan tablas, políticas ni cambios a la RPC de inscripción: la clase
  sigue teniendo una sola lista de inscriptos y el cupo se cuenta por
  `clase_id`. Quitar un día de una clase no borra las asistencias históricas de
  ese día.
- Si este SQL todavía no corrió, la app degrada: lee `dia_semana` como único
  día y al crear/editar reintenta el guardado sin `dias_semana`.
