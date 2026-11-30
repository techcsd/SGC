/** EC2/EC4/EC11 — secciones del Dashboard que cada persona puede ocultar. Lista CERRADA (el servidor valida los mismos ids). */
export const SECCIONES_DASHBOARD = [
  { id: 'hoy_en_vivo', titulo: 'Hoy, en vivo' },
  { id: 'flujo_pedidos', titulo: 'Flujo de pedidos (hoy)' },
  { id: 'flota_en_vivo', titulo: 'Flota en vivo' },
  { id: 'pulso_obras', titulo: 'Pulso de obras' },
  { id: 'flujo_requisicion', titulo: 'Requisición → recepción' },
] as const;

export type SeccionDashboardId = (typeof SECCIONES_DASHBOARD)[number]['id'];

const IDS = new Set<string>(SECCIONES_DASHBOARD.map((s) => s.id));
const CLAVE_LOCAL = 'sgc.dashboard.ocultos';

/** Filtra a ids válidos y sin repetir (lo que venga de localStorage o del servidor nunca se confía a ciegas). */
export function normalizarOcultos(v: unknown): SeccionDashboardId[] {
  if (!Array.isArray(v)) return [];
  return [...new Set(v.filter((x): x is SeccionDashboardId => typeof x === 'string' && IDS.has(x)))];
}

function leerLocal(): SeccionDashboardId[] {
  try { return normalizarOcultos(JSON.parse(localStorage.getItem(CLAVE_LOCAL) ?? '[]')); } catch { return []; }
}

function guardarLocal(v: SeccionDashboardId[]): void {
  try { localStorage.setItem(CLAVE_LOCAL, JSON.stringify(v)); } catch { /* sin almacenamiento: solo se pierde el espejo */ }
}


/** Espejo en localStorage (solo para pintar sin parpadeo; la verdad vive en las preferencias del servidor). */
export const espejoLocal = { leer: leerLocal, guardar: guardarLocal };
