import { describe, it, expect } from 'vitest';
import { equiposACrear, esRenglonDeServicio, itemsParaRpc, renglonesDesdeCotizacion } from './compra-realizada.util';

describe('compra-realizada.util', () => {
  it('sugiere servicio para instalación, configuración, cableado y licencias; equipo para el resto', () => {
    expect(esRenglonDeServicio('Instalación y configuración de AP')).toBe(true);
    expect(esRenglonDeServicio('Cableado estructurado Cat6')).toBe(true);
    expect(esRenglonDeServicio('Licencia anual Microsoft 365')).toBe(true);
    expect(esRenglonDeServicio('Access Point Ubiquiti U6 Pro')).toBe(false);
    expect(esRenglonDeServicio('Gateway UniFi Dream Machine')).toBe(false);
  });

  it('convierte los renglones de la cotización con los mismos artículos y precios', () => {
    const r = renglonesDesdeCotizacion([
      { descripcion: 'AP U6', cantidad: 3, unidad: 'ud', precio: 20000 },
      { descripcion: 'Instalación', cantidad: null, unidad: null, precio: 40000 },
      { descripcion: '  ', cantidad: 1, unidad: null, precio: 1 },
    ]);
    expect(r).toHaveLength(2);
    expect(r[0]).toMatchObject({ descripcion: 'AP U6', cantidad: 3, precio_unitario: 20000, es_equipo: true });
    expect(r[1]).toMatchObject({ cantidad: 1, es_equipo: false });
  });

  it('cuenta una fila de inventario por unidad solo en los renglones de equipo', () => {
    const r = renglonesDesdeCotizacion([
      { descripcion: 'AP U6', cantidad: 3, unidad: 'ud', precio: 20000 },
      { descripcion: 'Instalación', cantidad: 1, unidad: null, precio: 40000 },
    ]);
    expect(equiposACrear(r)).toBe(3);
    expect(equiposACrear([{ ...r[0], cantidad: 500 }])).toBe(200);
  });

  it('la carga de la RPC omite renglones vacíos y no manda tipo en los servicios', () => {
    const items = itemsParaRpc([
      { descripcion: 'AP', cantidad: 2, unidad: 'ud', precio_unitario: 10, es_equipo: true, tipo: 'router' },
      { descripcion: 'Cableado', cantidad: 1, unidad: 'ud', precio_unitario: 5, es_equipo: false, tipo: 'otro' },
      { descripcion: '', cantidad: 1, unidad: 'ud', precio_unitario: 5, es_equipo: true, tipo: 'otro' },
    ]);
    expect(items).toHaveLength(2);
    expect(items[0].tipo).toBe('router');
    expect(items[1].tipo).toBeNull();
  });
});
