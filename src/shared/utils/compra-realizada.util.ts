import { LecturaCotizacionArticulo } from '../models/solicitud.model';

/** EG5 — renglón de una compra ya hecha, con la marca «equipo» / «servicio». */
export interface RenglonCompraRealizada {
  descripcion: string;
  cantidad: number;
  unidad: string;
  precio_unitario: number | null;
  /** true = crea una fila por unidad en Inventario tecnológico. */
  es_equipo: boolean;
  /** clave del catálogo de tipos de equipo (solo si es_equipo). */
  tipo: string;
}

const PATRON_SERVICIO = /\b(instalaci[oó]n|instalar|configuraci[oó]n|configurar|cableado|mano de obra|servicios?|soporte|capacitaci[oó]n|mantenimiento|garant[ií]a|licencias?|suscripci[oó]n|flete|env[ií]o|transporte|puesta en marcha|implementaci[oó]n|asesor[ií]a|certificaci[oó]n|canalizaci[oó]n)\b/i;

/** Sugerencia (el usuario confirma): instalación, configuración, cableado, licencias… NO son equipo. */
export function esRenglonDeServicio(descripcion: string): boolean {
  return PATRON_SERVICIO.test(descripcion ?? '');
}

/** Renglones de la cotización → renglones de compra, con la sugerencia equipo/servicio. */
export function renglonesDesdeCotizacion(articulos: readonly LecturaCotizacionArticulo[] | null | undefined): RenglonCompraRealizada[] {
  return (articulos ?? [])
    .filter((a) => (a.descripcion ?? '').trim())
    .map((a) => ({
      descripcion: a.descripcion.trim(),
      cantidad: a.cantidad && a.cantidad > 0 ? a.cantidad : 1,
      unidad: a.unidad || 'unidad',
      precio_unitario: a.precio ?? null,
      es_equipo: !esRenglonDeServicio(a.descripcion),
      tipo: 'otro',
    }));
}

/** Cuántos equipos se crearán (una fila por unidad, tope 200 por renglón como el servidor). */
export function equiposACrear(renglones: readonly RenglonCompraRealizada[]): number {
  return renglones
    .filter((r) => r.es_equipo && r.descripcion.trim() && r.cantidad > 0)
    .reduce((n, r) => n + Math.min(Math.ceil(r.cantidad), 200), 0);
}

/** Carga útil de la RPC `compra_tec_registrar_realizada` (solo renglones válidos). */
export function itemsParaRpc(renglones: readonly RenglonCompraRealizada[]) {
  return renglones
    .filter((r) => r.descripcion.trim() && r.cantidad > 0)
    .map((r) => ({
      descripcion: r.descripcion.trim(),
      cantidad: r.cantidad,
      unidad: r.unidad || null,
      precio_unitario: r.precio_unitario,
      es_equipo: r.es_equipo,
      tipo: r.es_equipo ? r.tipo || 'otro' : null,
    }));
}
