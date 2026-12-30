import { describe, it, expect } from 'vitest';
import { IngresoItem } from '../../../../shared/models/rrhh-ingreso.model';
import { accionDe, agruparPorBloque, construirHtmlIngreso } from './ingreso.util';

const item = (p: Partial<IngresoItem>): IngresoItem => ({
  id: 'i', clave: 'c', bloque: 1, orden: 1, titulo: 'Punto', descripcion: null, regla_auto: null, doc_tipo: null,
  tutorial_slug: null, estado: 'pendiente', origen: 'manual', completado_at: null, completado_por_nombre: null,
  documento_id: null, nota: null, ref_id: null, puede_marcar_visto: false, ...p,
});

describe('EO2 ingreso.util', () => {
  it('agrupa por bloque en orden y omite los vacíos', () => {
    const g = agruparPorBloque([item({ bloque: 4 }), item({ bloque: 1, orden: 2, clave: 'b' }), item({ bloque: 1, clave: 'a' })]);
    expect(g.map((b) => b.bloque)).toEqual([1, 4]);
    expect(g[0].items.map((i) => i.clave)).toEqual(['a', 'b']);
  });

  it('elige la acción según lo que falta', () => {
    expect(accionDe(item({ doc_tipo: 'cedula', regla_auto: 'doc_cedula' }))).toBe('subir');
    expect(accionDe(item({ regla_auto: 'afp_ars' }))).toBe('ficha');
    expect(accionDe(item({ regla_auto: 'laptop' }))).toBe('inventario');
    expect(accionDe(item({ regla_auto: 'afp_ars', estado: 'completado' }))).toBeNull();
    expect(accionDe(item({ regla_auto: 'carnet', estado: 'completado', ref_id: 'x' }))).toBe('carnet');
    expect(accionDe(item({ regla_auto: 'carnet' }))).toBeNull();
  });

  it('imprime en carta, con firmas, escapando el texto y sin correr la fecha', () => {
    const html = construirHtmlIngreso({
      existe: true, total: 2, completados: 1,
      empleado: { id: 'e', nombre: 'Ana', apellido: '<Pérez>', cargo: 'Capataz', departamento: null, fecha_ingreso: '2026-12-01', usuario_id: null },
      items: [item({ titulo: 'Cédula & foto', estado: 'completado', origen: 'auto' }), item({ bloque: 4, estado: 'no_aplica' })],
    });
    expect(html).toContain('size: letter');
    expect(html).toContain('&lt;Pérez&gt;');
    expect(html).toContain('Cédula &amp; foto');
    expect(html).toContain('01/12/2026');
    expect(html).toContain('En el sistema');
    expect(html).toContain('No aplica');
    expect(html).toContain('Recursos Humanos');
  });
});
