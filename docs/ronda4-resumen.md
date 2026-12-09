# Ronda 4 — Rediseño visual de páginas públicas

Solo aspecto. No se tocó lógica, textos de negocio, acciones, validaciones ni
consultas. Sin SQL. Sin dependencias nuevas (íconos SVG propios; `lucide-react`
no estaba instalado).

## Sistema de color por negocio

- `lib/domain/color.ts` (con tests): `colorTextoSobre(hex)` elige blanco o
  negro garantizando contraste AA (≥ 4.5:1), `contraste`, `oscurecerHex`,
  `aclararHex` y `colorMarca` (violeta por defecto si no hay color).
- Cada página define variables CSS en su contenedor (`--marca`, `--hero`,
  `--marca-clara`, `--texto-marca`, `--texto-hero`); las tarjetas usan blanco
  con borde fino y radio 16px, fondo de página gris muy claro.

## Portal del alumno

- **Hero** con portada (`config.portadaUrl`, nueva URL opcional en
  `negocios.config`) o bloque con ícono grande; pastilla con el nombre y logo,
  pastilla de estado de la cuota, frase grande del estado de la cuota, "Hoy
  tenés clase a las HH:MM" y barra de progreso del período.
- Tarjeta de alias/CBU con **Copiar** (confirmación visual).
- **Videos de la rutina**: usa el campo existente `url_video` de los
  ejercicios; miniaturas horizontales con play y modal embebido de YouTube
  (`youtube-nocookie.com`, validando youtube.com/youtu.be). Links que no son de
  YouTube se abren en pestaña nueva.
- Plan, mediciones y días entrenados como tarjetas con fecha; historial de
  pagos con filas separadas por línea fina.
- **Botón fijo abajo** "Hablar con mi profe" (pill, color de marca) con padding
  inferior para no tapar contenido.
- Acordeón de FAQ con flecha que rota y transición de altura.

## Seguimiento del taller

- **Hero** con portada o ícono de laptop, nombre del negocio, pastilla de estado
  (verde claro cuando está listo), frase del estado y modelo + orden.
- Barra de **5 pasos** en tarjeta propia: círculos de 22px (cumplidos rellenos
  con la marca y tilde; actual con borde de marca y centro claro; futuros en
  gris), etiquetas y fechas 11px.
- **Tarjeta de plata**: Presupuesto, Seña y "Saldo a pagar" en 24px.
- Alias con **Copiar** y botón pill **"Hablar con el taller"** (WhatsApp, color
  de marca).
- "Paso a paso" con línea vertical, puntos y más aire (mensajes humanos ya
  existentes, sin notas internas).
- Botón **Aprobar presupuesto** full-width con color de marca y "Enviando..."
  mientras procesa (solo aspecto; la lógica es la misma).

## Detalles

- Botones/áreas tocables con altura mínima de 44px.
- Foco visible con teclado (`focus-visible`).
- Acordeón con transición de altura y flecha rotatoria (CSS).
- Sin service worker; manifest/PWA sin cambios.

## Tests

- Nuevos: `color.test.ts` (contraste y texto sobre marca) y `video.test.ts`
  (extracción/validación de YouTube).
- Se actualizó `config-negocio.test.ts` por el campo `portadaUrl`.
