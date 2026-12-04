// ED18 — cálculo por modo al aprobar una requisición: «Del almacén» (despachar) | «Comprar».
// Pura y sin dependencias para poder probarla. Espeja las reglas de sgc.aprobar_requisicion.

export type ModoRenglon = 'despachar' | 'comprar';

export interface RenglonModo {
  cantidad: number;
  articulo_id: string | null;
  modo?: ModoRenglon | null;
  /** EF4 — nombre del renglón (para el resumen y los mensajes de error). */
  descripcion?: string;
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
export function validarAprobacion(items: RenglonModo[], bodegaId: string, faltanteACompra = true): string | null {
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
  // EF4 — sin «enviar el faltante a compra», un renglón libre (sin artículo) en «Del almacén» no tiene a dónde ir.
  if (!faltanteACompra) {
    const libre = items.find((i) => i.cantidad > 0 && modoDe(i) === 'despachar' && !i.articulo_id);
    if (libre) return `El renglón «${libre.descripcion || 'sin nombre'}» no está en el catálogo: mapéalo al catálogo o márcalo como Comprar.`;
  }
  return null;
}

export interface LineaPlan { descripcion: string; cantidad: number }
export interface PlanAprobacion {
  /** Sale del almacén (con su conduce). */
  despacha: LineaPlan[];
  /** Va a una solicitud de compra. */
  aCompra: LineaPlan[];
  /** Queda pendiente en la requisición (no se compra). */
  pendiente: LineaPlan[];
}

/**
 * EF4 — lo que va a pasar al confirmar, calculado igual que sgc.aprobar_requisicion:
 * «Comprar» siempre va a compra; «Del almacén» despacha min(pedido, stock) y el resto va a compra
 * solo si `faltanteACompra`; si no, queda pendiente. `stock` = existencias del almacén elegido por artículo.
 */
export function planAprobacion(items: RenglonModo[], stock: Record<string, number>, faltanteACompra: boolean): PlanAprobacion {
  const plan: PlanAprobacion = { despacha: [], aCompra: [], pendiente: [] };
  for (const i of items) {
    if (!Number.isFinite(i.cantidad) || i.cantidad <= 0) continue;
    const descripcion = i.descripcion || 'Renglón';
    if (modoDe(i) === 'comprar') { plan.aCompra.push({ descripcion, cantidad: i.cantidad }); continue; }
    const desp = i.articulo_id ? Math.min(i.cantidad, Math.max(0, stock[i.articulo_id] ?? 0)) : 0;
    if (desp > 0) plan.despacha.push({ descripcion, cantidad: desp });
    const falta = i.cantidad - desp;
    if (falta > 0) (faltanteACompra ? plan.aCompra : plan.pendiente).push({ descripcion, cantidad: falta });
  }
  return plan;
}

/** EF4 — error si la aprobación no despacharía ni compraría nada (el servidor también lo rechaza). */
export function validarPlan(plan: PlanAprobacion): string | null {
  if (!plan.despacha.length && !plan.aCompra.length) {
    return 'No hay nada que despachar ni comprar: el almacén no tiene existencias de lo que elegiste. Marca los renglones como Comprar o activa «Enviar a compra lo que no alcance».';
  }
  return null;
}

/** Texto «N del almacén · M a compra» (solo menciona lo que aplica). */
export function textoResumen(r: Pick<ResumenModos, 'nDespachar' | 'nComprar'>): string {
  const partes: string[] = [];
  if (r.nDespachar > 0) partes.push(`${r.nDespachar} del almacén`);
  if (r.nComprar > 0) partes.push(`${r.nComprar} a compra`);
  return partes.join(' · ');
}
