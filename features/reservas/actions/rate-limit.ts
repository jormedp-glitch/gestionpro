// features/reservas/actions/rate-limit.ts
//
// Límite de intentos por IP para la reserva pública (Ronda 10). Es SOLO mejor
// esfuerzo: vive en memoria del proceso (en serverless cada instancia tiene su
// propio mapa). El tope real y persistente está en la base: 20 reservas online
// por negocio en la última hora + 3 turnos futuros activos por teléfono.
// Dominio simple y testeable (reloj inyectable).

const VENTANA_MS = 10 * 60 * 1000;
const MAX_INTENTOS = 10;

const intentos = new Map<string, number[]>();

/**
 * Registra un intento para `clave` (slug + IP). Devuelve false si ya superó
 * el máximo de intentos dentro de la ventana de 10 minutos.
 */
export function permitirIntentoReserva(
  clave: string,
  ahora: number = Date.now(),
): boolean {
  const previos = (intentos.get(clave) ?? []).filter(
    (marca) => ahora - marca < VENTANA_MS,
  );
  if (previos.length >= MAX_INTENTOS) {
    intentos.set(clave, previos);
    return false;
  }
  previos.push(ahora);
  intentos.set(clave, previos);
  // Poda simple para que el mapa no crezca sin límite con IPs nuevas.
  if (intentos.size > 5000) {
    for (const [otraClave, marcas] of intentos) {
      if (!marcas.some((marca) => ahora - marca < VENTANA_MS)) {
        intentos.delete(otraClave);
      }
    }
    if (intentos.size > 5000) intentos.clear();
  }
  return true;
}

/** Limpia el estado en memoria (solo tests). */
export function reiniciarIntentosReservaParaTests(): void {
  intentos.clear();
}
