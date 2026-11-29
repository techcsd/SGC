// _shared/odoo-conduce-detalle.ts — lo que Odoo dice de UN conduce publicado: nombre y estado de sus pickings A/B y cantidades por producto.
// Solo lectura (stock.picking + stock.move). Se busca por `origin` (SGC-TRAS-<salida>-A|B), no por los ids guardados en SGC, así que
// funciona aunque `odoo_picking_*` esté desactualizado y nunca lee un picking que no sea de ESTE conduce.
// Convención de origins (ver odoo-salidas.ts): principal `-A`, complemento `-A-C<huella>`, devolución `…-D<n>`; un cancelado se ignora.
import type { LlamadorOdoo, PasoTraslado } from "./odoo-traslados.ts";
import { PREFIJO_ORIGIN } from "./odoo-traslados.ts";

// deno-lint-ignore no-explicit-any
type Any = any;

export interface LineaPicking { producto_odoo_id: number; pedido: number; hecho: number }
export interface PickingConduce {
  picking_id: number;
  nombre: string;
  estado: string;
  /** Hay una devolución (-D) vigente de este paso: lo «hecho» es lo despachado, no lo neto. */
  con_devolucion: boolean;
  lineas: LineaPicking[];
}

const MAX_PICKINGS = 50;
const r6 = (n: number) => Math.round(n * 1e6) / 1e6;
const esDevolucion = (origin: string) => /-D\d+$/.test(origin);

/** Pickings vigentes de un paso. `null` = Odoo no tiene ninguno (el conduce aún no se publicó o se canceló). */
export async function leerPickingConduce(c: LlamadorOdoo, salidaId: string, paso: PasoTraslado): Promise<PickingConduce | null> {
  const base = `${PREFIJO_ORIGIN}${salidaId}-${paso}`;
  const filas: Any[] = await c.call("stock.picking", "search_read", [[["origin", "=like", `${base}%`], ["state", "!=", "cancel"]]], {
    fields: ["name", "state", "origin", "move_ids"], limit: MAX_PICKINGS, order: "id asc",
  }) ?? [];
  // `=like` trata `_` y `%` como comodín: se exige el origin exacto o un sufijo con guion (nunca otro conduce ni otro paso).
  const propios = filas.filter((p) => p.origin === base || String(p.origin ?? "").startsWith(`${base}-`));
  const principal = propios.find((p) => p.origin === base);
  if (!principal) return null;
  const devoluciones = propios.filter((p) => esDevolucion(String(p.origin)));
  const sumables = propios.filter((p) => !esDevolucion(String(p.origin)));
  const ids = sumables.flatMap((p) => (Array.isArray(p.move_ids) ? p.move_ids as number[] : []));
  const moves: Any[] = ids.length
    ? await c.call("stock.move", "search_read", [[["id", "in", ids], ["state", "!=", "cancel"]]], { fields: ["picking_id", "product_id", "product_uom_qty", "quantity"], limit: 1000 }) ?? []
    : [];
  const hechoPorPicking = new Map<number, boolean>(sumables.map((p) => [p.id as number, p.state === "done"]));
  const acumulado = new Map<number, LineaPicking>();
  for (const m of moves) {
    const pid = m.product_id?.[0] as number | undefined;
    if (!pid) continue;
    const l = acumulado.get(pid) ?? { producto_odoo_id: pid, pedido: 0, hecho: 0 };
    l.pedido += Number(m.product_uom_qty ?? 0);
    // `quantity` en un picking sin validar es solo reserva: «hecho» cuenta únicamente pickings validados.
    if (hechoPorPicking.get(m.picking_id?.[0] as number)) l.hecho += Number(m.quantity ?? 0);
    acumulado.set(pid, l);
  }
  return {
    picking_id: principal.id, nombre: String(principal.name ?? ""), estado: String(principal.state ?? ""),
    con_devolucion: devoluciones.length > 0,
    lineas: [...acumulado.values()].map((l) => ({ ...l, pedido: r6(l.pedido), hecho: r6(l.hecho) })),
  };
}
