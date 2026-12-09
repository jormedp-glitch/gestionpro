# Ronda 3 — Resumen de lo hecho

Frontend del cliente final: configuración del negocio, portal del alumno,
seguimiento del taller y recordatorios de peluquería. Sin tocar la lógica de
plata. Sin ejecutar SQL (ver `docs/ronda3-sql.md`).

## Configuración del negocio (solo owner)

- Nueva ruta `/[slug]/configuracion` con link **⚙️ Config** en el header
  (owner).
- Carga: WhatsApp, alias/CBU, titular, logo (URL), color principal y
  dirección.
- Validación en servidor con zod: WhatsApp incompleto, alias con espacios,
  color hex y logo http(s).
- Se guarda en `negocios.config` (JSONB) vía service-role después de
  `requireOwner`. Si la columna no existe todavía, la pantalla lo avisa con un
  error claro (degradado, sin romper).

## Portal del alumno (`/[slug]/portal/[token]`)

- Branding: logo y color de la config en el encabezado.
- Alias/CBU con botón **Copiar** (confirmación "Copiado ✓").
- Botón **Hablar con mi profe** (WhatsApp del negocio con mensaje prellenado
  con el nombre del alumno).
- Vencimiento visible: **Al día** / **Vencida hace N días** / "Tu cuota vence
  el DD/MM" + cuota. Si la RPC no trae el dato, el bloque se oculta.
- PWA: manifest dinámico por negocio (nombre, color, start_url con token) e
  íconos 192/512 generados por negocio. Sin service worker (no cachea plata).
- Próxima clase: **no se muestra** porque la RPC no la devuelve (propuesta en
  `docs/ronda3-sql.md`).

## Seguimiento del taller (`/[slug]/seguimiento/[orden]?token=`)

- Muestra presupuesto, seña pagada y saldo (solo lectura, con
  `calcularSaldoReparacion`).
- Línea de tiempo del estado (con el mapa del dominio).
- Botón **Aprobar presupuesto** solo en `presupuesto_enviado`: Server Action
  que revalida token + negocio + estado, transiciona con `TRANSICIONES`,
  registra "Aprobado por el cliente (web)" y es idempotente (doble clic no
  duplica).
- Botón **Tengo una consulta** (WhatsApp del taller).
- Cuando está **Listo para retirar**: cartel destacado con saldo a pagar y
  alias/CBU para transferir (con Copiar).
- Branding igual que el portal.

## Peluquería (`/[slug]/gestion` → Turnos y cobros)

- Panel **Recordatorios de mañana**: turnos confirmados de mañana con botón
  WhatsApp por cliente (nombre, hora, servicio y dirección si está en config).
  Si el teléfono parece incompleto, muestra aviso en vez del botón. Botón
  **Recordar a todos**.
- Botón **Agradecer** en los turnos atendidos (mensaje corto prellenado).

## Qué quedó oculto por falta de SQL

- Branding/alias/WhatsApp del portal y del seguimiento: se muestran solo si
  existe `negocios.config` (ver `docs/ronda3-sql.md`, punto 1).
- Próxima clase del alumno en el portal: la RPC no la devuelve (punto 2).

## Qué probar a mano en el celular (360px)

1. **Config**: entrar como owner a ⚙️ Config, cargar WhatsApp/alias/color/
   dirección, guardar y recargar. Probar validaciones (teléfono corto, alias
   con espacio, color inválido).
2. **Portal**: abrir el link del portal en el celular; ver logo/color, copiar
   el alias, tocar "Hablar con mi profe" y confirmar que abre WhatsApp con el
   mensaje. Ver "Al día"/"Vencida hace N días". Instalar la PWA desde el menú
   del navegador y verificar ícono y nombre.
3. **Seguimiento**: en un equipo en "Presupuesto enviado", abrir el link
   público y aprobar el presupuesto. Ver que el estado pase a Aprobado y que
   un segundo toque no duplique historial. En "Listo para retirar", ver el
   cartel con saldo y alias.
4. **Peluquería**: cargar un turno para mañana, abrir Turnos y cobros y usar
   "Recordar a todos". Marcar un turno Atendido y usar "Agradecer".

## Pulido 3b/3c (seguimiento y portal)

**Seguimiento del taller**

- Frase destacada arriba según el estado, en lenguaje simple.
- Barra de 5 pasos (Recibido, Diagnóstico, Reparación, Listo, Entregado) con la
  fecha de cada paso cumplido tomada del historial; el paso actual resaltado y
  los futuros en gris.
- Historial "Paso a paso" con fecha y hora en hora de Argentina, mensajes
  humanos por evento y del más nuevo al más viejo. No muestra comentarios
  internos del taller.
- Preguntas frecuentes (4) en acordeón, con alias/WhatsApp de la config.

**Portal del alumno**

- Frase destacada según la cuota (al día / vence en N días / vencida con alias)
  y "Hoy tenés clase a las HH:MM" si hay turno confirmado hoy.
- Barra del período de la cuota (días transcurridos vs. total) verde/amarillo/rojo.
- Historial de pagos completo (fecha, concepto, monto), del más nuevo al más viejo.
- Rutina y mediciones con su fecha.
- Preguntas frecuentes (3) en acordeón, con alias/WhatsApp de la config.

**Datos sin SQL:** la cuenta (vence/cuota/frecuencia) y la clase de hoy se leen
con el helper server-only token-validado; no requieren cambios de base. Ver
`docs/ronda3-sql.md`.
