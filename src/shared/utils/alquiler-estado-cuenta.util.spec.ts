import { describe, expect, it } from 'vitest';
import { estadoCuentaHtml } from './alquiler-estado-cuenta.util';

const k = {
  contrato: 'ALQ-00001', desde: '2026-12-01', hasta: '2026-12-31', horas: 16, minimo_horas: null, minimo_periodo: null,
  horas_facturables: 16, tarifa_hora: 2500, total: 40000, galones: 30, galones_por_hora: null, pendientes_de_aprobar: 1,
  dias: [{ fecha: '2026-12-02', horas: 8, talonario: '12', que_hizo: '<img src=x onerror=alert(1)>' }],
};

describe('estadoCuentaHtml', () => {
  const html = estadoCuentaHtml(k, { cliente: 'Cliente & Hijos', maquina: 'MT-X1840', obra: null });
  it('lleva contrato, total y días', () => {
    expect(html).toContain('ALQ-00001');
    expect(html).toContain('RD$ 40,000.00');
    expect(html).toContain('2026-12-02');
    expect(html).toContain('1 día(s) sin aprobar');
  });
  it('escapa lo que escribió la persona', () => {
    expect(html).not.toContain('<img src=x');
    expect(html).toContain('Cliente &#38; Hijos');
  });
});
