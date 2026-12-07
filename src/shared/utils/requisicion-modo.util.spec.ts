import { resumenModos, validarAprobacion, textoResumen, planAprobacion, validarPlan, RenglonModo } from './requisicion-modo.util';

const r = (cantidad: number, modo?: 'despachar' | 'comprar', articulo_id: string | null = null): RenglonModo => ({ cantidad, modo, articulo_id });

describe('requisicion-modo.util (ED18)', () => {
  it('sin modo = despachar (compatibilidad)', () => {
    const s = resumenModos([r(2), r(3)]);
    expect(s).toEqual({ nDespachar: 2, nComprar: 0, todoComprar: false, hayAlgo: true });
  });

  it('todo comprar no exige almacén', () => {
    const items = [r(2, 'comprar', 'a'), r(1, 'comprar', 'a')];
    expect(resumenModos(items).todoComprar).toBe(true);
    expect(validarAprobacion(items, '')).toBeNull();
  });

  it('mixto exige almacén', () => {
    const items = [r(2, 'despachar', 'a'), r(1, 'comprar', 'b')];
    expect(validarAprobacion(items, '')).toContain('almacén');
    expect(validarAprobacion(items, 'bod')).toBeNull();
    expect(textoResumen(resumenModos(items))).toBe('1 del almacén · 1 a compra');
  });

  it('renglones en cero no cuentan para el modo ni exigen almacén', () => {
    const items = [r(0, 'despachar'), r(4, 'comprar')];
    expect(resumenModos(items).todoComprar).toBe(true);
    expect(validarAprobacion(items, '')).toBeNull();
  });

  it('todo en cero bloquea solo si no hay nada que despachar ni comprar', () => {
    expect(validarAprobacion([r(0), r(0, 'comprar')], 'bod')).toContain('al menos un renglón');
    expect(validarAprobacion([r(0), r(1, 'comprar')], 'bod')).toBeNull();
  });

  it('rechaza negativos y lista vacía', () => {
    expect(validarAprobacion([r(-1)], 'bod')).toContain('negativas');
    expect(validarAprobacion([], 'bod')).toContain('no tiene renglones');
  });

  it('el mismo artículo repetido solo bloquea entre renglones a despachar', () => {
    expect(validarAprobacion([r(1, 'despachar', 'a'), r(1, 'despachar', 'a')], 'bod')).toContain('mismo artículo');
    expect(validarAprobacion([r(1, 'despachar', 'a'), r(1, 'comprar', 'a')], 'bod')).toBeNull();
  });
});

describe('requisicion-modo.util (EF4 — faltante a compra explícito)', () => {
  const rg = (cantidad: number, modo: 'despachar' | 'comprar', articulo_id: string | null, descripcion = 'X'): RenglonModo => ({ cantidad, modo, articulo_id, descripcion });

  it('solo almacén con stock suficiente: nada va a compra', () => {
    const p = planAprobacion([rg(5, 'despachar', 'a')], { a: 10 }, false);
    expect(p.despacha).toEqual([{ descripcion: 'X', cantidad: 5 }]);
    expect(p.aCompra).toEqual([]);
    expect(p.pendiente).toEqual([]);
  });

  it('stock parcial sin faltante a compra: lo que falta queda pendiente', () => {
    const p = planAprobacion([rg(10, 'despachar', 'a')], { a: 6 }, false);
    expect(p.despacha[0].cantidad).toBe(6);
    expect(p.aCompra).toEqual([]);
    expect(p.pendiente[0].cantidad).toBe(4);
  });

  it('stock parcial con faltante a compra: el resto va a compra', () => {
    const p = planAprobacion([rg(10, 'despachar', 'a')], { a: 6 }, true);
    expect(p.aCompra[0].cantidad).toBe(4);
    expect(p.pendiente).toEqual([]);
  });

  it('«Comprar» siempre va completo a compra, aunque haya stock', () => {
    const p = planAprobacion([rg(3, 'comprar', 'a')], { a: 99 }, false);
    expect(p.despacha).toEqual([]);
    expect(p.aCompra[0].cantidad).toBe(3);
  });

  it('renglón libre en «Del almacén» sin faltante a compra se bloquea con mensaje accionable', () => {
    const items = [rg(2, 'despachar', null, 'Cinta especial')];
    expect(validarAprobacion(items, 'bod', false)).toContain('no está en el catálogo');
    expect(validarAprobacion(items, 'bod', false)).toContain('Cinta especial');
    expect(validarAprobacion(items, 'bod', true)).toBeNull();
  });

  it('sin nada que despachar ni comprar: error claro', () => {
    const p = planAprobacion([rg(2, 'despachar', 'a')], { a: 0 }, false);
    expect(validarPlan(p)).toContain('No hay nada que despachar ni comprar');
    expect(validarPlan(planAprobacion([rg(2, 'comprar', 'a')], {}, false))).toBeNull();
  });
});
