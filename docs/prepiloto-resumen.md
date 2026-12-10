# Pre-piloto — resumen de las 4 fases y orden de SQL

> Resumen de las cuatro fases del plan pre-piloto y el orden exacto de los SQL
> para poder **igualar el sandbox** más adelante. Cada `docs/rondaN-sql.md` es
> aditivo e idempotente, con su rollback y su consulta de verificación.
>
> Estado al escribir este doc: Fases 1, 2 y 3 **aplicadas en producción**;
> Fase 4 implementada, con su SQL pendiente de correr en orden.

---

## Orden de SQL para igualar el sandbox

Correr **en este orden** (cada uno es seguro de re-ejecutar):

1. `docs/ronda5-sql.md` — Fase 1: equipo (profesionales) y asignaciones.
2. `docs/ronda6-sql.md` — Fase 2: storage `negocio-media`, fotos, `turno`
   público y video del profe.
3. `docs/ronda7-sql.md` — Fase 3: puestos y `servicios.puesto_tipo`.
4. `docs/ronda8-sql.md` — Fase 4: clases grupales, asistencias y congelamiento.

> **Nota Fase 2 (ajuste aplicado en producción):** la policy de lectura del
> bucket `negocio-media` quedó **solo para miembros del negocio** (no `anon`), y
> se agregó `grant ... to service_role` en `equipo_fotos`. `docs/ronda6-sql.md`
> ya refleja ese estado para que el sandbox quede idéntico.

---

## Fase 1 — Equipo y asignación por rubro

- Crea `profesionales` y agrega `turnos.profesional_id`, `equipos.tecnico_id`,
  `gym_alumnos.profesional_id` y `gym_alumnos.grupo`.
- Asignación por rubro: peluquería (selector/filtro de profesional), taller
  (técnico) y profe (profe a cargo + grupo). Con 0/1 persona activa la app se ve
  como antes.
- Disponibilidad por persona con solapamiento; "Cualquiera" asigna el primero
  libre; turnos viejos sin `profesional_id` bloquean a todos.
- Páginas públicas muestran "Te atiende"/"Tu profe" (solo nombre) vía helpers
  server-only validados por token + slug + negocio.
- SQL: `docs/ronda5-sql.md`.

## Fase 2 — Fotos y videos

- Bucket **público** `negocio-media` (`public = true`, 20 MB) con subida por
  **URL firmada** (Server Action `requireNegocio` + `createSignedUploadUrl` →
  `uploadToSignedUrl` en el navegador). Imágenes reducidas a 1280 px; límites
  5 MB imagen / 20 MB video.
- Foto por persona del equipo; subir logo y portada del negocio (además de URL).
- Taller: `equipo_fotos` (hasta 4 fotos por orden, ingreso/reparado), visibles en
  el seguimiento público.
- Peluquería: página pública `/[slug]/turno/[token]` ("Tu turno") con
  `turnos.acceso_token`; el WhatsApp de confirmación incluye el link.
- Profe: `gym_alumnos.mensaje_video_url`; el portal muestra "Mensaje de tu profe".
- Requiere `NEXT_PUBLIC_APP_URL` en producción para el link absoluto del turno.
- SQL: `docs/ronda6-sql.md`.

## Fase 3 — Puestos (sillas/lavatorios), solo peluquería

- Crea `puestos` y agrega `servicios.puesto_tipo` y `turnos.puesto_id`.
- Configuración → Puestos (solo dueño); "Necesita" por servicio.
- Un horario válido necesita **persona libre Y** —si el servicio lo pide— un
  puesto libre de ese tipo; se asigna el primero libre. Con 0 puestos, todo
  igual que antes.
- SQL: `docs/ronda7-sql.md`.

## Fase 4 — Clases grupales y congelamiento

- `clases_grupales`, `clase_inscripciones`, `clase_asistencias`; RPC atómica
  `inscribir_clase` (row lock: el cupo nunca se sobrevende).
- Pantalla **Clases** (lista por día, alta/edición, filtro por profe, inscribir/
  desinscribir, pasar lista de hoy). "Días entrenados" del portal suma las
  asistencias de clase.
- Portal: "Tus clases" (día, hora, profe).
- Congelamiento: `gym_alumnos.congelado_desde` + `cuota_congelamientos`.
  Congelar marca "Congelada" (no vencida); Descongelar suma los días al
  vencimiento; no se puede cobrar mientras está congelada ("Descongelá primero").
  El portal muestra "Tu cuota está congelada desde X".
- SQL: `docs/ronda8-sql.md`.

---

## Reproducir el sandbox (resumen)

1. Crear/abrir el proyecto Supabase del sandbox.
2. Correr `ronda5`, `ronda6`, `ronda7`, `ronda8` (en ese orden) con sus
   verificaciones.
3. Setear `NEXT_PUBLIC_APP_URL` (URL pública del deployment del sandbox).
4. Aplicar el seed/datos de prueba que corresponda según `supabase/seed*.sql`.
