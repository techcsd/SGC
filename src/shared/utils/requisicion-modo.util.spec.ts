import { resumenModos, validarAprobacion, textoResumen, RenglonModo } from './requisicion-modo.util';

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
