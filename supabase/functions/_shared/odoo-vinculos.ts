// odoo-vinculos.ts — «Revisar en Odoo»: artículos de SGC enlazados a productos ARCHIVADOS en Odoo (Odoo manda: SGC no puede
// mostrar su stock real). Lógica pura (sin red) para poder probarla.
export interface ArticuloVinculado { codigo: string | null; nombre: string; odoo_product_id: number }
export interface ProductoOdooArchivado { id: number; name: string }
export interface VinculoArchivado { codigo: string | null; nombre: string; odoo_product_id: number; odoo_nombre: string }

/** Cruza los artículos activos de SGC con los ids archivados que devolvió Odoo. Orden estable por código. */
export function vinculosArchivados(articulos: readonly ArticuloVinculado[], archivados: readonly ProductoOdooArchivado[]): VinculoArchivado[] {
  const porId = new Map(archivados.map((p) => [Number(p.id), String(p.name ?? "").trim()]));
  return articulos
    .filter((a) => porId.has(Number(a.odoo_product_id)))
    .map((a) => ({ codigo: a.codigo, nombre: a.nombre, odoo_product_id: Number(a.odoo_product_id), odoo_nombre: porId.get(Number(a.odoo_product_id)) ?? "" }))
    .sort((x, y) => String(x.codigo ?? "").localeCompare(String(y.codigo ?? "")));
}

/** Parte una lista en tandas (el dominio `id in [...]` de Odoo no debe llevar miles de ids de una vez). */
export function enTandas<T>(items: readonly T[], tam: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += Math.max(1, tam)) out.push(items.slice(i, i + Math.max(1, tam)));
  return out;
}
