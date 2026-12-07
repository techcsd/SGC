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
