import { describe, it, expect } from 'vitest';
import { agruparResumenDia, claveDeGrupo, horasADias, HallazgoResumen } from './resumen-dia.util';

const h = (id: string, titulo: string, detalle: string | null, sev: HallazgoResumen['severidad'] = 'media', extra: Partial<HallazgoResumen> = {}): HallazgoResumen =>
  ({ id, titulo, detalle, severidad: sev, ruta: '/inventario/requisiciones', ...extra });

describe('resumen-dia.util', () => {
  it('convierte horas en días (1776 h = 74 días) y deja las horas cortas', () => {
    expect(horasADias('Lleva 1776 h sin aprobarse')).toBe('Lleva 74 días sin aprobarse');
    expect(horasADias('Lleva 24 h sin aprobarse')).toBe('Lleva 24 h sin aprobarse');
    expect(horasADias(null)).toBe('');
  });

  it('clasifica por origen o por título', () => {
    expect(claveDeGrupo({ titulo: 'Solicitud REQ-000206 atascada', origen: 'solicitudes_material', ruta: null })).toBe('requisiciones');
    expect(claveDeGrupo({ titulo: 'Discrepancia con Odoo (picking a no validado) — CND-1', origen: null, ruta: null })).toBe('odoo');
    expect(claveDeGrupo({ titulo: '3 artículo(s) bajo mínimo', origen: null, ruta: null })).toBe('bajo_minimo');
    expect(claveDeGrupo({ titulo: 'Algo raro', origen: null, ruta: null })).toBe('otros');
  });

  it('agrupa los 21 repetidos de Odoo en una sola línea y conserva la lista', () => {
    const odoo = Array.from({ length: 21 }, (_, i) =>
      h(`o${i}`, `Discrepancia con Odoo (picking a no validado) — CND-${1000 + i}`, 'A está en estado cancel. Abierta hace 13 día(s).', 'alta', { origen: 'odoo_discrepancias' }));
    const grupos = agruparResumenDia([...odoo, h('r1', 'Solicitud REQ-1 atascada', 'Lleva 1776 h sin aprobarse.', 'alta', { origen: 'solicitudes_material' })]);
    const g = grupos.find((x) => x.clave === 'odoo')!;
    expect(g.total).toBe(21);
    expect(g.items).toHaveLength(1);
    expect(g.items[0].titulo).toBe('21 conduces con A cancelado en Odoo');
    expect(g.items[0].miembros).toHaveLength(21);
    const r = grupos.find((x) => x.clave === 'requisiciones')!;
    expect(r.items[0].detalle).toContain('74 días');
    expect(grupos.map((x) => x.clave)).toEqual(['requisiciones', 'odoo']);
  });

  it('pocos repetidos (<3) se listan sueltos y lo urgente va primero', () => {
    const g = agruparResumenDia([
      h('a', 'Solicitud REQ-1 atascada', 'Lleva 30 h sin aprobarse.', 'media', { origen: 'solicitudes_material' }),
      h('b', 'Solicitud REQ-2 atascada', 'Lleva 99 h sin aprobarse.', 'alta', { origen: 'solicitudes_material' }),
    ])[0];
    expect(g.items).toHaveLength(2);
    expect(g.items[0].urgente).toBe(true);
    expect(g.urgentes).toBe(1);
  });
});

// EH8/EH15 — agrupación nueva
describe('EH15 grupos de Flota y títulos plurales', () => {
  const h = (id: string, titulo: string, origen: string, detalle = 'x') => ({ id, severidad: 'media', titulo, detalle, ruta: null, origen });
  it('4 vehículos sin señal: título plural sin la placa del primero y placas en el detalle', () => {
    const g = agruparResumenDia(['L571938', 'G661182', 'A123456', 'B111111'].map((p, i) => h(String(i), `Vehículo en uso sin señal: ${p}`, 'chofer_ultima_posicion')));
    expect(g[0].clave).toBe('vehiculos_uso');
    expect(g[0].items[0].titulo).toBe('4 vehículos en uso sin señal GPS');
    expect(g[0].items[0].detalle).toBe('L571938, G661182, A123456 y 1 más');
  });
  it('echadas anormales de fechas distintas se agrupan en Combustible', () => {
    const g = agruparResumenDia([h('1', 'Echada anormal: L1111111 (2026-12-01)', 'registros_combustible'), h('2', 'Echada anormal: G2222222 (2026-12-02)', 'registros_combustible'), h('3', 'Echada anormal: A3333333 (2026-12-03)', 'registros_combustible')]);
    expect(g[0].clave).toBe('combustible');
    expect(g[0].items[0].titulo).toBe('3 echadas anormales');
  });
  it('documentos vencidos van a «Documentos del vehículo»', () => {
    expect(claveDeGrupo({ titulo: 'Seguro vencido: L571938', origen: 'vehiculos', ruta: null })).toBe('documentos_vehiculo');
  });
  it('bajo mínimo: el mismo artículo en 3 almacenes es una sola fila', () => {
    const g = agruparResumenDia(['A', 'B', 'C'].map((a, i) => h(String(i), `1 artículo(s) bajo mínimo en Almacén ${a}`, 'articulos', 'RADIO BAOFENG (INCLUYE CARGADOR): 0/5')));
    expect(g[0].items).toHaveLength(1);
    expect(g[0].items[0].titulo).toBe('RADIO BAOFENG (INCLUYE CARGADOR) — 3 almacenes');
    expect(g[0].items[0].cantidad).toBe(3);
  });
});
