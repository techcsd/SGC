import { OdooStockDisponibleBodega } from '../models/odoo.model';

/** EM16c — cantidades vivas de Odoo por artículo. Vacío si la respuesta no vino de Odoo (no se avisa a ciegas). */
export function cantidadesOdoo(r: OdooStockDisponibleBodega): Record<string, number> {
  if (r.origen !== 'odoo' || r.degradado || r.aviso) return {};
  return Object.fromEntries(r.filas.filter((f) => f.odoo_product_id != null).map((f) => [f.articulo_id, Number(f.disponible)]));
}
