import { describe, it, expect } from 'vitest';
import { articuloSeleccionable } from './solo-odoo.service';

describe('articuloSeleccionable (EM16a)', () => {
  it('apagado: todo se puede elegir', () => {
    expect(articuloSeleccionable({ id: 'a', odoo_product_id: null }, false, null)).toBe(true);
  });
  it('encendido: solo los vinculados a Odoo, y el ya elegido se conserva', () => {
    expect(articuloSeleccionable({ id: 'a', odoo_product_id: null }, true, null)).toBe(false);
    expect(articuloSeleccionable({ id: 'b', odoo_product_id: 839 }, true, null)).toBe(true);
    expect(articuloSeleccionable({ id: 'a', odoo_product_id: null }, true, 'a')).toBe(true);
  });
});
