// Lote del worker odoo-sync. El reclamo toma `limite` eventos con UN lease compartido y se procesan en serie: si el lote tarda más que el
// lease, el siguiente cron reclama los que siguen en curso y dos workers publican lo mismo (Odoo no tiene unicidad por `origin`).
// Invariante (probada en odoo-lote.test.ts): LIMITE_LOTE x PEOR_EVENTO_SEGUNDOS < LEASE_SEGUNDOS.
export const LEASE_SEGUNDOS = 600; // sgc.odoo_v1_reclamar_eventos lo acota a 900
export const LIMITE_LOTE = 5;
/** Peor caso de un evento: publicarSalida hace ~6 llamadas a Odoo con timeout de 15 s, más adjuntos y complementos. */
export const PEOR_EVENTO_SEGUNDOS = 100;

/** Tamaño del lote: el pedido (el cron manda 20) nunca pasa de LIMITE_LOTE; un valor inválido cae al valor por defecto. */
export function limiteLote(pedido: unknown): number {
  if (typeof pedido !== "number" || !Number.isFinite(pedido)) return LIMITE_LOTE;
  const n = Math.floor(pedido);
  return n >= 1 ? Math.min(n, LIMITE_LOTE) : LIMITE_LOTE;
}
