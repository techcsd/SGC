// ED18 — cálculo por modo al aprobar una requisición: «Del almacén» (despachar) | «Comprar».
// Pura y sin dependencias para poder probarla. Espeja las reglas de sgc.aprobar_requisicion.

export type ModoRenglon = 'despachar' | 'comprar';

export interface RenglonModo {
  cantidad: number;
  articulo_id: string | null;
  modo?: ModoRenglon | null;
}

export interface ResumenModos {
  /** Renglones con cantidad > 0 que se despachan del almacén. */
  nDespachar: number;
  /** Renglones con cantidad > 0 que van completos a compra. */
  nComprar: number;
  /** Hay al menos un renglón con cantidad y TODOS (los que tienen cantidad) son «Comprar»: no hace falta almacén. */
  todoComprar: boolean;
  /** Hay algo que hacer (despachar o comprar). */
  hayAlgo: boolean;
}

export function modoDe(r: { modo?: ModoRenglon | null }): ModoRenglon {
  return r.modo === 'comprar' ? 'comprar' : 'despachar';
}

export function resumenModos(items: RenglonModo[]): ResumenModos {
  const activos = items.filter((i) => Number.isFinite(i.cantidad) && i.cantidad > 0);
  const nComprar = activos.filter((i) => modoDe(i) === 'comprar').length;
  const nDespachar = activos.length - nComprar;
  return { nDespachar, nComprar, todoComprar: activos.length > 0 && nDespachar === 0, hayAlgo: activos.length > 0 };
}

/** Devuelve el mensaje de error (en español) o null si se puede aprobar. */
export function validarAprobacion(items: RenglonModo[], bodegaId: string): string | null {
  if (!items.length) return 'La requisición no tiene renglones que aprobar.';
  if (items.some((i) => !Number.isFinite(i.cantidad) || i.cantidad < 0)) return 'Las cantidades no pueden ser negativas.';
  const r = resumenModos(items);
  // BT8 — «todo en cero» solo bloquea si no hay renglón a despachar NI a comprar.
  if (!r.hayAlgo) return 'Selecciona al menos un renglón a despachar o a comprar (deja en cero lo que no tramitas ahora).';
  if (!r.todoComprar && !bodegaId) return 'Elige el almacén desde el que se despacha (o marca todo como «Comprar»).';
  // Un mismo artículo no puede despacharse en más de un renglón (el despacho fallaría al sumar stock).
  const ids = items
    .filter((i) => i.cantidad > 0 && modoDe(i) === 'despachar')
    .map((i) => i.articulo_id)
    .filter((x): x is string => !!x);
  if (new Set(ids).size !== ids.length) return 'Un mismo artículo está mapeado en más de un renglón. Combínalos en uno solo.';
  return null;
}

/** Texto «N del almacén · M a compra» (solo menciona lo que aplica). */
export function textoResumen(r: Pick<ResumenModos, 'nDespachar' | 'nComprar'>): string {
  const partes: string[] = [];
  if (r.nDespachar > 0) partes.push(`${r.nDespachar} del almacén`);
  if (r.nComprar > 0) partes.push(`${r.nComprar} a compra`);
  return partes.join(' · ');
}
