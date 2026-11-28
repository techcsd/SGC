import { describe, expect, it } from 'vitest';
import { motivoOdooLegible } from './motivo-odoo.util';

const t = (k: string) => k;

describe('motivoOdooLegible (EB-13)', () => {
  it('sincronizado no pide acción', () => {
    expect(motivoOdooLegible('sincronizado', null, t).accion).toBeNull();
  });
  it('falta ubicación de obra explica y da la acción', () => {
    const m = motivoOdooLegible('pendiente', 'Pendiente de ubicación de obra: Residencial X', t);
    expect(m.texto).toContain('ubicación de esta obra');
    expect(m.accion).toContain('Homologación');
  });
  it('campo de Odoo 17 se traduce, sin texto técnico', () => {
    const m = motivoOdooLegible('error', "Invalid field 'move_ids_without_package' on model stock.picking", t);
    expect(m.texto).not.toContain('move_ids');
  });
  it('sin stock apunta al almacén', () => {
    expect(motivoOdooLegible('error', 'sin_stock: ARNES', t).texto).toContain('existencias');
  });
  it('pendiente sin error: espera normal', () => {
    expect(motivoOdooLegible('pendiente', null, t).texto).toContain('turno');
  });
  it('error desconocido: quita sufijo técnico', () => {
    expect(motivoOdooLegible('error', 'Algo falló [odoo: Traceback ...]', t).texto).toBe('Algo falló');
  });
});
