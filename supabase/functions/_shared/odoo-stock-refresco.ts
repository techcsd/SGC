// EG7 — suma de saldos de Odoo por producto EXCLUYENDO ubicaciones de cuarentena («Cuarentena SGC …»).
export interface SaldoUbicacion { locationId: number; productId: number; cantidad: number }

/** true si el nombre completo de la ubicación es una cuarentena de SGC (ya retirada del producto). */
export function esUbicacionCuarentena(nombreCompleto: string | undefined): boolean {
  return /cuarentena\s+sgc/i.test(nombreCompleto ?? "");
}

/** [{odoo_product_id, cantidad}] sumando las ubicaciones válidas; los negativos de Odoo cuentan como están (la copia los pasa a 0). */
export function sumarSinCuarentena(saldos: SaldoUbicacion[], nombres: Map<number, string>): { odoo_product_id: number; cantidad: number }[] {
  const m = new Map<number, number>();
  for (const s of saldos) {
    if (!s.productId || esUbicacionCuarentena(nombres.get(s.locationId))) continue;
    m.set(s.productId, (m.get(s.productId) ?? 0) + s.cantidad);
  }
  return [...m].map(([odoo_product_id, cantidad]) => ({ odoo_product_id, cantidad }));
}
