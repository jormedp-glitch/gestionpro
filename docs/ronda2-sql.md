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
