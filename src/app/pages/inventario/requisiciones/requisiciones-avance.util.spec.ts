import { describe, it, expect } from 'vitest';
import { nombreRenglonAvance } from './requisiciones-avance.util';
import { SolicitudMaterialItem } from '../../../../shared/models/solicitud.model';

// Reporte «no se reemplaza el producto»: tras cambiar el artículo de un renglón,
// «Avance de despacho» seguía mostrando el texto original (descripcion).
describe('nombreRenglonAvance', () => {
  const item = (over: Partial<SolicitudMaterialItem>): SolicitudMaterialItem =>
    ({ id: 'i1', descripcion: 'Casco', ...over }) as SolicitudMaterialItem;

  it('muestra el artículo de despacho vinculado, no el texto original', () => {
    const items = [item({ articulo_despacho: { nombre: 'Casco WADFOW' } } as Partial<SolicitudMaterialItem>)];
    expect(nombreRenglonAvance({ item_id: 'i1', descripcion: 'Casco' }, items)).toBe('Casco WADFOW');
  });

  it('cae a la descripción si no hay artículo vinculado', () => {
    expect(nombreRenglonAvance({ item_id: 'i1', descripcion: 'Casco' }, [item({})])).toBe('Casco');
    expect(nombreRenglonAvance({ item_id: 'x', descripcion: 'Casco' }, [])).toBe('Casco');
  });
});
