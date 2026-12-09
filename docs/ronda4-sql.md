# Ronda 4 — SQL pendiente

> **No hay cambios de base de datos pendientes para esta ronda.**

Notas para dejarlo documentado:

1. **Portada del hero (`portadaUrl`)**: se guarda dentro de `negocios.config`
   (JSONB, mismo lugar que WhatsApp/alias/logo/color/dirección). No requiere
   columnas ni migraciones. Si `negocios.config` no existe todavía, ver
   `docs/ronda3-sql.md` (punto 1). La portada es solo una URL `https://`; no hay
   subida de archivos.

2. **Videos de la rutina (`url_video`)**: el campo **ya existe** en
   `gym_ejercicios.url_video` y la RPC `obtener_portal_alumno` ya lo devuelve en
   cada actividad (`PortalActividad.url_video`). Por eso las miniaturas y el
   modal de YouTube funcionan sin SQL nuevo.

3. No se agregó service worker ni cambios de PWA.
