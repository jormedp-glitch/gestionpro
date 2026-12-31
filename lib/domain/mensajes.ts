// lib/domain/mensajes.ts
//
// Mensajes WhatsApp centralizados (spec R3): un módulo por evento, redacción
// canónica definida en A6.
//
// - Los 5 eventos de reparaciones conservan VERBATIM el template
//   `lib/types-reparaciones.ts` (MENSAJES_WHATSAPP).
// - turno_confirmado / demora / recordatorio_turno conservan VERBATIM los
//   textos inline del monolito `app/[slug]/page.tsx`.
// - cobro: gana la variante de la vista clientes del monolito (A6). La
//   variante del dashboard ("tu cuota en *X* está pendiente") queda como
//   delta visible documentado para verify.
// - mensajeAprobado es NUEVO (el evento no existía): sigue el estilo de los
//   existentes (saludo con nombre, equipo, monto en *negrita*, cierre cordial).
//
// Los textos visibles NO se traducen ni se reescriben: se preservan tal cual
// para no alterar la comunicación con el cliente final.

/** Ingreso de equipo: saludo, N° de orden y link de seguimiento. */
export function mensajeIngreso(
  nombre: string,
  equipo: string,
  orden: string,
  link: string,
): string {
  return `Hola ${nombre}, recibimos tu ${equipo}. N° de orden: *${orden}*. Podés seguir el estado en: ${link} ¡Gracias por confiar en nosotros!`;
}

/**
 * Reenvío del link de seguimiento (#185): el popup de WhatsApp puede quedar
 * bloqueado al crear la reparación y el negocio necesita reenviarlo después
 * desde el detalle (ej. cuando el equipo está listo), con el mismo link
 * tokenizado del alta.
 */
export function mensajeSeguimiento(
  nombre: string,
  equipo: string,
  orden: string,
  link: string,
): string {
  return `Hola ${nombre} 👋 Te paso de nuevo el link de seguimiento de tu ${equipo}. N° de orden: *${orden}*. Podés seguir el estado en: ${link} ¡Cualquier novedad te avisamos por acá!`;
}

/** Presupuesto enviado: diagnóstico y monto en *negrita*. */
export function mensajePresupuesto(
  nombre: string,
  equipo: string,
  monto: number,
): string {
  return `Hola ${nombre}, ya tenemos el diagnóstico de tu ${equipo}. El presupuesto es de *$${monto.toLocaleString("es-AR")}*. ¿Lo aprobamos y arrancamos con la reparación?`;
}

/** NUEVO: presupuesto aprobado por el cliente; se arranca la reparación. */
export function mensajeAprobado(
  nombre: string,
  equipo: string,
  monto: number,
): string {
  return `Hola ${nombre}, confirmamos la aprobación del presupuesto de tu ${equipo}: *$${monto.toLocaleString("es-AR")}*. Ya arrancamos con la reparación. ¡Te avisamos cuando esté listo!`;
}

/** Equipo listo para retirar: total a abonar en *negrita*. */
export function mensajeListo(
  nombre: string,
  equipo: string,
  precio: number,
): string {
  return `Hola ${nombre}, ¡tu ${equipo} ya está listo! Podés pasar a retirarlo cuando quieras. El total a abonar es *$${precio.toLocaleString("es-AR")}*. ¡Hasta pronto!`;
}

/** Sin reparación: aviso de retiro sin costo (estado terminal, D-05). */
export function mensajeSinReparacion(nombre: string, equipo: string): string {
  return `Hola ${nombre}, lamentablemente no pudimos resolver el problema de tu ${equipo}. Podés pasar a retirarlo sin costo. Disculpá los inconvenientes.`;
}

/** Recordatorio de retiro: equipo listo hace N días. */
export function mensajeRecordatorioRetiro(
  nombre: string,
  equipo: string,
  dias: number,
): string {
  return `Hola ${nombre}, te recordamos que tu ${equipo} está listo hace *${dias} días*. Cuando puedas pasá a buscarlo. ¡Gracias!`;
}

/** Reclamo de saldo pendiente de una reparación ya entregada. */
export function mensajeSaldoPendiente(
  nombre: string,
  equipo: string,
  saldo: number,
): string {
  return `Hola ${nombre}, te recordamos que quedó un saldo pendiente de *$${saldo.toLocaleString("es-AR")}* por la reparación de tu ${equipo}. Cuando puedas podés pasarlo a abonar. ¡Gracias!`;
}

/** Recordatorio amable de cuota vencida o por vencer (profesor). */
export function mensajeCuotaVencida(
  nombre: string,
  vence: string,
  cuota: number,
): string {
  return `Hola ${nombre} 👋 Te recordamos que tu cuota venció el ${vence} y el monto es *$${cuota.toLocaleString("es-AR")}*. Cuando puedas podés regularizarla. ¡Gracias!`;
}

/** Confirmación de turno (fecha ya formateada dd/mm/aaaa). */
export function mensajeTurnoConfirmado(
  negocio: string,
  cliente: string,
  fecha: string,
  hora: string,
  profesional?: string | null,
  link?: string | null,
): string {
  const atiende = profesional?.trim()
    ? ` Te atiende ${profesional.trim()}.`
    : "";
  const linkLimpio = link?.trim();
  const cierre = linkLimpio
    ? `\n\nPodés ver tu turno acá:\n${linkLimpio}\n\n¡Te esperamos!`
    : " ¡Te esperamos!";
  return `Hola ${cliente} 👋 Tu turno en *${negocio}* es el ${fecha} a las ${hora}hs.${atiende}${cierre}`;
}

/**
 * Aviso de turno cancelado (Ronda 10): el dueño lo dispara desde la agenda
 * con el link de WhatsApp prearmado cuando anula un turno. Fecha dd/mm/aaaa.
 */
export function mensajeTurnoCancelado(
  negocio: string,
  cliente: string,
  fecha: string,
  hora: string,
  profesional?: string | null,
): string {
  const conQuien = profesional?.trim() ? ` con ${profesional.trim()}` : "";
  return `Hola ${cliente} 👋 Te avisamos que tu turno en *${negocio}* del ${fecha} a las ${hora}hs${conQuien} fue cancelado. Si querés reservar otro horario, escribinos. ¡Gracias!`;
}

/**
 * Mensaje para compartir la página pública de reservas (Configuración →
 * Reservas online → Compartir por WhatsApp). Incluye el link al final.
 */
export function mensajeCompartirReservas(link: string): string {
  return `¡Ya podés reservar tu turno online! Entrá a este link, elegí servicio, día y horario, y te confirmamos al instante: ${link}`;
}

/** Demora de turno. Redacción vigente del monolito: +30 min fijo. */
export function mensajeDemora(
  cliente: string,
  servicio: string,
  horaReal: string,
): string {
  return `Hola ${cliente}, tu turno de ${servicio} tiene una demora de 30 min. Nuevo horario: ${horaReal}hs. Disculpá! 🙏`;
}

/** Recordatorio de turno (mismo día). */
export function mensajeRecordatorioTurno(
  cliente: string,
  servicio: string,
  hora: string,
  negocio: string,
): string {
  return `Hola ${cliente} 🌟 Te recordamos tu turno de ${servicio} hoy a las ${hora}hs en *${negocio}*. ¡Te esperamos!`;
}

/** Cobro de cuota pendiente. Variante canónica: vista clientes (A6). */
export function mensajeCobro(negocio: string, cliente: string): string {
  return `Hola ${cliente}, te contactamos desde *${negocio}*. Tu cuota está pendiente. ¿Cuándo podés pasar? 😊`;
}

/**
 * Reactivación de peluquería: cliente que no vuelve hace más de N días.
 * Se usa desde el dashboard, con el botón de WhatsApp.
 */
export function mensajeReactivacion(negocio: string, cliente: string): string {
  return `Hola ${cliente} 👋 Hace un tiempo no te vemos por *${negocio}*. ¿Te reservamos un turno? ¡Te esperamos!`;
}

/**
 * Portal del alumno: link público de acceso (el token es la capacidad).
 * Se lo manda el profe al alumno por WhatsApp.
 */
export function mensajePortal(nombre: string, link: string): string {
  return `Hola ${nombre} 👋 Te dejo tu link del portal: ${link}\n\nAhí ves tu plan, marcás lo que hiciste y ves tu progreso. ¡Cualquier duda me escribís!`;
}

/**
 * Recordatorio de turno para MAÑANA (peluquería): nombre, hora, servicio y,
 * si el negocio cargó dirección en la config, la incluye.
 */
export function mensajeRecordatorioTurnoManana(
  cliente: string,
  hora: string,
  servicio: string,
  negocio: string,
  direccion?: string | null,
): string {
  const donde = direccion?.trim() ? ` Dirección: ${direccion.trim()}.` : "";
  return `Hola ${cliente} 🌟 Te recordamos tu turno de ${servicio} mañana a las ${hora}hs en *${negocio}*.${donde} ¡Te esperamos!`;
}

/** Agradecimiento post-atención (peluquería): texto corto y cálido. */
export function mensajeAgradecimiento(
  negocio: string,
  cliente: string,
): string {
  return `Hola ${cliente} 💛 ¡Gracias por tu visita a *${negocio}*! Te esperamos pronto.`;
}

/**
 * Consulta del cliente sobre su reparación (seguimiento público): el cliente
 * abre WhatsApp del taller con este texto prellenado.
 */
export function mensajeConsultaTaller(orden: string, equipo: string): string {
  return `Hola 👋 Tengo una consulta sobre mi reparación N° ${orden} (${equipo}).`;
}

/** El alumno abre WhatsApp del profe/negocio desde el portal. */
export function mensajeConsultarProfe(alumno: string, negocio: string): string {
  return `Hola ${negocio} 👋 Soy ${alumno}, te escribo desde el portal del alumno.`;
}
