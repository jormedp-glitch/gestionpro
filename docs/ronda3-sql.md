# Ronda 3 — SQL pendiente (NO ejecutado)

> Todo lo de esta ronda está implementado en el frontend y **degrada solo**
> (oculta el bloque) cuando el dato no existe. Nada de esto se ejecutó.

---

## 1) `negocios.config` (JSONB)

La pantalla `/slug/configuracion` guarda WhatsApp, alias/CBU, titular, logo,
color y dirección en `negocios.config`. Si la columna todavía no existe en tu
base, corré una vez:

```sql
alter table public.negocios
  add column if not exists config jsonb not null default '{}'::jsonb;
```

**Por qué no hay policies nuevas:** la app lee y escribe `config` desde el
servidor con el cliente **service-role** (`lib/server/negocio-config.ts`),
después de validar sesión + owner (escritura) o token de capacidad (lectura
pública). RLS de `negocios` solo permite SELECT a miembros y no tiene UPDATE;
por eso no se usa el cliente anónimo para `config`.

- Si preferís que el update pase por RLS en vez de service-role, se podría
  agregar una policy, pero el código actual **no la necesita**.
- Las lecturas públicas (`portal` y `seguimiento`) validan primero el token
  (`gym_alumnos.portal_token` / `equipos.acceso_token`) **y** que el slug
  coincida con el negocio del token; nunca exponen datos de otro negocio.

---

## 2) Portal del alumno — cuenta y clase de hoy (ya resueltas sin SQL)

La RPC `obtener_portal_alumno` no devuelve `vence`/`cuota` ni los turnos del
alumno. En la Ronda 3b/3c el portal los obtiene con el helper **server-only**
`getPortalExtraPorToken` (`lib/server/negocio-config.ts`), que valida el
`portal_token` + slug y lee con el service-role:

- `cuenta`: `vence`, `cuota`, `frecuencia_unidad`, `frecuencia_intervalo`
  (para la frase destacada y la barra del período).
- `claseHoy`: primer turno confirmado de hoy del alumno (hora).

Por eso **no hace falta SQL** para la frase de cuota, la barra ni "Hoy tenés
clase". Si el dato no existe, el bloque se oculta.

### Opcional — próxima clase futura

Si más adelante querés mostrar la **próxima** clase (no solo la de hoy) dentro
del payload de la RPC, la propuesta es agregar `proxima_clase` a
`obtener_portal_alumno` (mantener `security definer`, `set search_path = public`
y validación por `portal_token`):

```sql
'proxima_clase', (
  select jsonb_build_object('fecha', t.fecha, 'hora', t.hora, 'servicio', t.servicio)
    from public.turnos t
   where t.cliente_id = v_alumno.cliente_id
     and t.negocio_id = v_alumno.negocio_id
     and t.estado = 'confirmado'
     and t.fecha >= current_date
   order by t.fecha asc, t.hora asc
   limit 1
)
```

---

## 3) Nota sobre el manifest/íconos PWA

El manifest dinámico y los íconos 192/512 se generan en el servidor a partir
del nombre y del color de la config, validando el token. **No** se agregó
service worker (a propósito): la PWA no cachea datos de plata.
