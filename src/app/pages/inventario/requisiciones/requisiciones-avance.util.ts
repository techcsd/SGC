import { SolicitudMaterialItem } from '../../../../shared/models/solicitud.model';

/**
 * Nombre a mostrar en «Avance de despacho»: el artículo vinculado del renglón
 * (articulo_despacho → articulo, igual que «Renglones»/articuloVinculado) y, si no
 * hay, el texto original. Reporte «no se reemplaza el producto»: tras cambiar el
 * artículo, el avance seguía mostrando la descripción original.
 */
export function nombreRenglonAvance(
  a: { item_id: string; descripcion: string },
  items: readonly SolicitudMaterialItem[],
): string {
  const i = items.find((x) => x.id === a.item_id);
  return i?.articulo_despacho?.nombre ?? i?.articulo?.nombre ?? a.descripcion;
}
