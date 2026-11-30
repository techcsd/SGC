// Conduces con ODOO como fuente única: qué nombre de almacén y qué cantidades se muestran, y de dónde salen.
// Reglas (decisión del dueño): lo que Odoo ya validó MANDA sobre lo que SGC guardó; SGC solo es respaldo y nunca se hace pasar por Odoo.
import type { OdooAlmacen, OdooConduceDetalle } from '../models/odoo.model';

/** Una cantidad lista para pintar: de dónde viene y si contradice a SGC (deriva que hay que ver, AT11). */
export interface CantidadVista {
  valor: number | null;
  deOdoo: boolean;
  /** Odoo y SGC no coinciden: se resalta y el tooltip muestra el valor de SGC. */
  difiere: boolean;
  sgc: number | null;
}

export type FuenteConduce = 'cargando' | 'odoo' | 'pendiente' | 'sin_odoo' | 'no_aplica';

const EPS = 1e-6;
const esHecho = (estado: string | undefined): boolean => estado === 'done';

interface ItemConduce { articulo_id: string; cantidad: number; cantidad_recibida: number | null }

/**
 * Cantidad DESPACHADA de una línea: la del picking A de Odoo si ya está validado; si no, la de SGC.
 * Cantidad RECIBIDA: la del picking B de Odoo si ya está validado; si no, la que SGC registró.
 */
export function cantidadesVista(item: ItemConduce, d: OdooConduceDetalle | null): { despachada: CantidadVista; recibida: CantidadVista } {
  const linea = d?.lineas.find((l) => l.articulo_id === item.articulo_id) ?? null;
  const a = d && esHecho(d.picking_a?.estado) ? linea?.a ?? null : null;
  const b = d && esHecho(d.picking_b?.estado) ? linea?.b ?? null : null;
  const vista = (sgc: number | null, odoo: { hecho: number } | null): CantidadVista => ({
    valor: odoo ? odoo.hecho : sgc,
    deOdoo: !!odoo,
    difiere: !!odoo && sgc !== null && Math.abs(odoo.hecho - sgc) > EPS,
    sgc,
  });
  return { despachada: vista(item.cantidad, a), recibida: vista(item.cantidad_recibida, b) };
}

/** Estado de la fuente de datos para el cartel de la pantalla. */
/** `omitir`: conduce de prueba o anulado (sus pickings no existen o se cancelaron: rotularlo «pendiente» engañaría). */
export function fuenteConduce(d: OdooConduceDetalle | null, fallo: 'sin_acceso' | 'error' | null, omitir: boolean): FuenteConduce {
  if (omitir || fallo === 'sin_acceso') return 'no_aplica';
  if (fallo === 'error') return 'sin_odoo';
  if (!d) return 'cargando';
  if (!d.homologada) return 'no_aplica';
  return d.picking_a ? 'odoo' : 'pendiente';
}

/** Un 403 del gateway llega como `forbidden: …` (ver OdooApiService.invocar): el rol no ve Odoo, no es una falla. */
export const clasificarFallo = (e: unknown): 'sin_acceso' | 'error' =>
  e instanceof Error && e.message.startsWith('forbidden:') ? 'sin_acceso' : 'error';

/**
 * Copia del conduce con el nombre del almacén y las cantidades de Odoo (para PDF/impresión). No muta el original.
 * Solo reemplaza lo que Odoo confirmó; el resto queda como lo tiene SGC.
 */
export function conDatosDeOdoo<T extends { bodega?: { nombre: string } | null; detalle_salidas?: Array<ItemConduce> }>(s: T, d: OdooConduceDetalle | null): T {
  if (!d) return s;
  const nombre = d.almacen.origen_nombre === 'odoo' ? d.almacen.nombre : null;
  return {
    ...s,
    ...(nombre && s.bodega ? { bodega: { ...s.bodega, nombre } } : {}),
    ...(s.detalle_salidas
      ? { detalle_salidas: s.detalle_salidas.map((it) => {
        const v = cantidadesVista(it, d);
        return { ...it, cantidad: v.despachada.valor ?? it.cantidad, cantidad_recibida: v.recibida.valor };
      }) }
      : {}),
  };
}

/** Nombre del almacén según Odoo para un almacén SGC (por `odoo_warehouse_id`); null si no está homologado o Odoo no lo lista. */
export function nombreOdoo(warehouseId: number | null | undefined, almacenes: OdooAlmacen[]): string | null {
  if (!warehouseId) return null;
  return almacenes.find((a) => a.id === warehouseId)?.nombre ?? null;
}

/**
 * El listado de conduces trae el almacén como TEXTO (sin id). Se traduce al nombre de Odoo solo si el nombre SGC identifica
 * a UN almacén homologado; si es ambiguo se deja el de SGC (nunca se adivina).
 */
export function mapaNombreSgcAOdoo(
  bodegas: Array<{ nombre: string; odoo_warehouse_id: number | null }>, almacenes: OdooAlmacen[],
): Map<string, string> {
  const porNombre = new Map<string, Array<number | null>>();
  for (const b of bodegas) porNombre.set(b.nombre, [...(porNombre.get(b.nombre) ?? []), b.odoo_warehouse_id]);
  const out = new Map<string, string>();
  for (const [nombre, ids] of porNombre) {
    const unico = new Set(ids);
    if (unico.size !== 1) continue;
    const odoo = nombreOdoo([...unico][0], almacenes);
    if (odoo) out.set(nombre, odoo);
  }
  return out;
}
