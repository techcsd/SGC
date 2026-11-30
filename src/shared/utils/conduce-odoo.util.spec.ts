import { describe, it, expect } from 'vitest';
import type { OdooConduceDetalle } from '../models/odoo.model';
import { cantidadesVista, clasificarFallo, conDatosDeOdoo, fuenteConduce, mapaNombreSgcAOdoo, nombreOdoo } from './conduce-odoo.util';

const detalle = (o: Partial<OdooConduceDetalle> = {}): OdooConduceDetalle => ({
  almacen: { warehouse_id: 3, codigo: 'BA', nombre: 'Almacén Principal (Odoo)', origen_nombre: 'odoo' },
  homologada: true,
  picking_a: { picking_id: 1, nombre: 'WH/INT/00001', estado: 'done', con_devolucion: false },
  picking_b: null,
  lineas: [{ articulo_id: 'art1', producto_odoo_id: 7, a: { pedido: 10, hecho: 9 }, b: null }],
  consultado_en: '2026-11-29T12:00:00Z',
  ...o,
});
const item = { articulo_id: 'art1', cantidad: 10, cantidad_recibida: null as number | null };

describe('cantidadesVista', () => {
  it('usa la cantidad hecha del picking A validado y marca la diferencia con SGC', () => {
    const v = cantidadesVista(item, detalle()).despachada;
    expect(v).toEqual({ valor: 9, deOdoo: true, difiere: true, sgc: 10 });
  });
  it('si coincide con SGC no marca diferencia', () => {
    const v = cantidadesVista(item, detalle({ lineas: [{ articulo_id: 'art1', producto_odoo_id: 7, a: { pedido: 10, hecho: 10 }, b: null }] })).despachada;
    expect(v.difiere).toBe(false);
  });
  it('un picking sin validar NO cuenta: se queda con SGC', () => {
    const d = detalle({ picking_a: { picking_id: 1, nombre: 'P', estado: 'assigned', con_devolucion: false } });
    expect(cantidadesVista(item, d).despachada).toEqual({ valor: 10, deOdoo: false, difiere: false, sgc: 10 });
  });
  it('recibida: B validado manda; sin B queda la de SGC', () => {
    const conB = detalle({ picking_b: { picking_id: 2, nombre: 'P2', estado: 'done', con_devolucion: false }, lineas: [{ articulo_id: 'art1', producto_odoo_id: 7, a: null, b: { pedido: 10, hecho: 8 } }] });
    expect(cantidadesVista({ ...item, cantidad_recibida: 10 }, conB).recibida).toEqual({ valor: 8, deOdoo: true, difiere: true, sgc: 10 });
    expect(cantidadesVista({ ...item, cantidad_recibida: 7 }, detalle()).recibida).toEqual({ valor: 7, deOdoo: false, difiere: false, sgc: 7 });
  });
  it('sin detalle o artículo sin línea en Odoo: todo SGC', () => {
    expect(cantidadesVista(item, null).despachada.deOdoo).toBe(false);
    expect(cantidadesVista({ ...item, articulo_id: 'otro' }, detalle()).despachada.deOdoo).toBe(false);
  });
});

describe('fuenteConduce / clasificarFallo', () => {
  it('estados de la fuente', () => {
    expect(fuenteConduce(null, null, false)).toBe('cargando');
    expect(fuenteConduce(detalle(), null, false)).toBe('odoo');
    expect(fuenteConduce(detalle({ picking_a: null }), null, false)).toBe('pendiente');
    expect(fuenteConduce(detalle({ homologada: false }), null, false)).toBe('no_aplica');
    expect(fuenteConduce(null, 'error', false)).toBe('sin_odoo');
    expect(fuenteConduce(null, 'sin_acceso', false)).toBe('no_aplica');
    expect(fuenteConduce(detalle(), null, true)).toBe('no_aplica'); // datos de prueba nunca van a Odoo
  });
  it('403 del gateway es "sin acceso", cualquier otra cosa es falla', () => {
    expect(clasificarFallo(new Error('forbidden: Tu rol no tiene acceso'))).toBe('sin_acceso');
    expect(clasificarFallo(new Error('Odoo no respondió'))).toBe('error');
    expect(clasificarFallo('x')).toBe('error');
  });
});

describe('conDatosDeOdoo (PDF/impresión)', () => {
  const s = { bodega: { nombre: 'Bodega SGC' }, detalle_salidas: [item] };
  it('reemplaza el nombre y las cantidades confirmadas por Odoo sin mutar el original', () => {
    const r = conDatosDeOdoo(s, detalle());
    expect(r.bodega?.nombre).toBe('Almacén Principal (Odoo)');
    expect(r.detalle_salidas?.[0].cantidad).toBe(9);
    expect(s.bodega.nombre).toBe('Bodega SGC');
    expect(s.detalle_salidas[0].cantidad).toBe(10);
  });
  it('con nombre de SGC (no homologada) o sin detalle deja todo igual', () => {
    expect(conDatosDeOdoo(s, null)).toBe(s);
    const sgc = detalle({ almacen: { warehouse_id: null, codigo: null, nombre: 'Bodega SGC', origen_nombre: 'sgc' } });
    expect(conDatosDeOdoo(s, sgc).bodega?.nombre).toBe('Bodega SGC');
  });
});

describe('nombres de almacén', () => {
  const almacenes = [{ id: 3, codigo: 'BA', nombre: 'Almacén Principal (Odoo)', location_id: 11 }];
  it('por id de Odoo', () => {
    expect(nombreOdoo(3, almacenes)).toBe('Almacén Principal (Odoo)');
    expect(nombreOdoo(null, almacenes)).toBeNull();
    expect(nombreOdoo(99, almacenes)).toBeNull();
  });
  it('el listado traduce por nombre SGC solo si es único y está homologado', () => {
    const m = mapaNombreSgcAOdoo([
      { nombre: 'Bodega A', odoo_warehouse_id: 3 },
      { nombre: 'Repetida', odoo_warehouse_id: 3 }, { nombre: 'Repetida', odoo_warehouse_id: 4 },
      { nombre: 'Sin homologar', odoo_warehouse_id: null },
    ], almacenes);
    expect([...m]).toEqual([['Bodega A', 'Almacén Principal (Odoo)']]);
  });
});
