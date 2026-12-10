# Ronda 6 — Fotos y videos · SQL pendiente (NO ejecutado)

> Todo lo de esta fase está implementado en el frontend y **degrada solo**
> (oculta el bloque o deshabilita la subida) cuando el dato o el bucket no
> existen. Nada de esto se ejecutó. La base es la de producción; el dueño revisa
> y corre manualmente lo que corresponda.

---

## 1) Storage `negocio-media` + tabla `equipo_fotos` + columnas de acceso

Crea el bucket público `negocio-media` para fotos y videos del negocio, sus
policies de lectura/escritura, la tabla `equipo_fotos` (fotos de ingreso y de
reparado de un equipo), y las columnas de capacidad que usan las páginas
públicas: `turnos.acceso_token` (link público del turno) y
`gym_alumnos.mensaje_video_url` (video del profe para el alumno). Todo es
aditivo e idempotente: no borra datos ni columnas.

### SQL aditivo

```sql
begin;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'negocio-media', 'negocio-media', true, 20971520,
  array['image/jpeg','image/png','image/webp','video/mp4','video/webm']
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists negocio_media_read on storage.objects;
create policy negocio_media_read on storage.objects
  for select to authenticated
  using (
    bucket_id = 'negocio-media'
    and exists (
      select 1 from public.negocio_miembros m
      where m.negocio_id::text = (storage.foldername(name))[1]
        and m.user_id = auth.uid()
    )
  );

drop policy if exists negocio_media_insert on storage.objects;
create policy negocio_media_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'negocio-media'
    and exists (
      select 1 from public.negocio_miembros m
      where m.negocio_id::text = (storage.foldername(name))[1]
        and m.user_id = auth.uid()
    )
  );

drop policy if exists negocio_media_delete on storage.objects;
create policy negocio_media_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'negocio-media'
    and exists (
      select 1 from public.negocio_miembros m
      where m.negocio_id::text = (storage.foldername(name))[1]
        and m.user_id = auth.uid()
    )
  );

create table if not exists public.equipo_fotos (
  id uuid primary key default gen_random_uuid(),
  negocio_id uuid not null references public.negocios(id) on delete cascade,
  equipo_id uuid not null references public.equipos(id) on delete cascade,
  url text not null,
  tipo text not null default 'ingreso',
  created_at timestamptz not null default now(),
  constraint equipo_fotos_tipo_check check (tipo in ('ingreso','reparado'))
);
create index if not exists equipo_fotos_equipo_idx
  on public.equipo_fotos (equipo_id, created_at);

alter table public.equipo_fotos enable row level security;

drop policy if exists equipo_fotos_select on public.equipo_fotos;
create policy equipo_fotos_select on public.equipo_fotos for select to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = equipo_fotos.negocio_id and m.user_id = auth.uid()));
drop policy if exists equipo_fotos_insert on public.equipo_fotos;
create policy equipo_fotos_insert on public.equipo_fotos for insert to authenticated
  with check (exists (select 1 from public.negocio_miembros m where m.negocio_id = equipo_fotos.negocio_id and m.user_id = auth.uid()));
drop policy if exists equipo_fotos_delete on public.equipo_fotos;
create policy equipo_fotos_delete on public.equipo_fotos for delete to authenticated
  using (exists (select 1 from public.negocio_miembros m where m.negocio_id = equipo_fotos.negocio_id and m.user_id = auth.uid()));

revoke all on table public.equipo_fotos from anon;
grant select, insert, update, delete on table public.equipo_fotos to authenticated;
grant all on table public.equipo_fotos to service_role;

alter table public.turnos
  add column if not exists acceso_token uuid not null default gen_random_uuid();
create unique index if not exists turnos_acceso_token_idx on public.turnos (acceso_token);

alter table public.gym_alumnos
  add column if not exists mensaje_video_url text;

commit;
```

### Rollback

```sql
begin;

-- Storage: policies del bucket.
drop policy if exists negocio_media_read on storage.objects;
drop policy if exists negocio_media_insert on storage.objects;
drop policy if exists negocio_media_delete on storage.objects;

-- Bucket: borrar SOLO si está vacío (no borrar a ciegas si todavía tiene
-- archivos: se perdería media de negocios). Si tiene archivos, vaciarlo antes
-- a mano y volver a correr este bloque.
delete from storage.buckets b
where b.id = 'negocio-media'
  and not exists (
    select 1 from storage.objects o where o.bucket_id = 'negocio-media'
  );

-- equipo_fotos.
drop policy if exists equipo_fotos_select on public.equipo_fotos;
drop policy if exists equipo_fotos_insert on public.equipo_fotos;
drop policy if exists equipo_fotos_delete on public.equipo_fotos;
drop table if exists public.equipo_fotos;

-- turnos.acceso_token.
drop index if exists public.turnos_acceso_token_idx;
alter table public.turnos drop column if exists acceso_token;

-- gym_alumnos.mensaje_video_url.
alter table public.gym_alumnos drop column if exists mensaje_video_url;

commit;
```

### Verificación

```sql
-- Bucket con límites y mimes permitidos (public = true, 20 MB).
select id, name, public, file_size_limit, allowed_mime_types
from storage.buckets
where id = 'negocio-media';

-- Policies de storage (debería listar read / insert / delete).
select policyname, cmd, roles
from pg_policies
where schemaname = 'storage'
  and tablename = 'objects'
  and policyname like 'negocio_media_%'
order by policyname;

-- equipo_fotos: columnas.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public' and table_name = 'equipo_fotos'
order by ordinal_position;

-- equipo_fotos: policies (debería listar select / insert / delete).
select policyname, cmd, roles
from pg_policies
where schemaname = 'public' and tablename = 'equipo_fotos'
order by policyname;

-- turnos.acceso_token: columna + índice único.
select column_name, data_type, is_nullable, column_default
from information_schema.columns
where table_schema = 'public'
  and table_name = 'turnos'
  and column_name = 'acceso_token';

select indexname, indexdef
from pg_indexes
where schemaname = 'public'
  and tablename = 'turnos'
  and indexname = 'turnos_acceso_token_idx';

-- gym_alumnos.mensaje_video_url: columna.
select column_name, data_type, is_nullable
from information_schema.columns
where table_schema = 'public'
  and table_name = 'gym_alumnos'
  and column_name = 'mensaje_video_url';
```

### Notas

- El bucket es **público para lectura** (`public = true`): cualquiera con la URL
  puede ver la imagen o el video. Por eso las páginas públicas solo exponen
  nombres y URLs de media, nunca teléfonos, notas ni datos internos.
- La policy `negocio_media_read` es solo para miembros del negocio porque
  gobierna la **API autenticada** de Storage (listar/descargar desde la app).
  Las páginas públicas sirven los archivos por la **URL pública** del bucket
  (`/storage/v1/object/public/...`), que no pasa por RLS mientras el bucket
  siga `public = true`. Si el bucket se pasa a privado, habría que generar
  signed URLs para las vistas públicas.
- El límite del bucket es **20 MB** (`20971520` bytes). La app valida las
  imágenes a **5 MB** y los videos a **20 MB**; el bucket es la última barrera,
  no la validación fina.
- Los paths de los objetos son `{negocio_id}/{uuid}.{ext}`: el primer segmento
  (carpeta) es el `negocio_id`, y las policies de storage lo comparan con
  `negocio_miembros` (`storage.foldername(name))[1]`). Con `uploadToSignedUrl`
  el insert real usa el token firmado por service-role, así que la policy de
  `insert` actúa como red de seguridad, no como único control.
- La subida desde el navegador usa una **URL firmada** (`createSignedUploadUrl`
  en server + `uploadToSignedUrl` en cliente). El token dura ~2 horas y sube a
  un path exacto; `upsert` queda en `false` para no pisar archivos existentes.
- `equipo_fotos.tipo` acepta `'ingreso'` y `'reparado'` (check constraint). La
  usan la ficha de la reparación (hasta 4 fotos) y el seguimiento público.
- `turnos.acceso_token` y `gym_alumnos.mensaje_video_url` son columnas que usan
  la página pública `/[slug]/turno/[token]` (link de WhatsApp del turno) y el
  video del profe en el portal del alumno.
- No se borra `equipos.tecnico_asignado` ni ninguna columna existente.
