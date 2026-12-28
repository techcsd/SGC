import { describe, expect, it } from 'vitest';
import { cantidadesOdoo } from './diferencia-odoo.util';
import { OdooStockDisponibleBodega } from '../models/odoo.model';

const base = {
  origen: 'odoo', fuente_odoo: true, homologada: true, contingencia: false, consultado_en: null,
  filas: [
    { articulo_id: 'a', nombre: 'A', odoo_product_id: 1, disponible: 4 },
    { articulo_id: 'b', nombre: 'B', odoo_product_id: null, disponible: 0 },
  ],
} as unknown as OdooStockDisponibleBodega;

describe('cantidadesOdoo', () => {
  it('solo artículos vinculados', () => expect(cantidadesOdoo(base)).toEqual({ a: 4 }));
  it('sin Odoo o en modo degradado no compara', () => {
    expect(cantidadesOdoo({ ...base, origen: 'sgc' })).toEqual({});
    expect(cantidadesOdoo({ ...base, degradado: true })).toEqual({});
  });
});
