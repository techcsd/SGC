import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  VARIANTES_CABECERA, VARIANTE_POR_SEGMENTO, esDashboard, tieneVarianteExplicita, varianteParaRuta,
} from './cabecera-animada';

/** Todas las rutas del menú lateral (`route: '/…'` en el shell). */
function rutasDelMenu(): string[] {
  const src = readFileSync(join(process.cwd(), 'src/shared/components/shell/shell.ts'), 'utf8');
  return [...new Set([...src.matchAll(/route:\s*'(\/[^']*)'/g)].map((m) => m[1]))];
}

describe('cabecera-animada (EC5)', () => {
  it('encuentra las rutas del menú (sanidad de la prueba)', () => {
    expect(rutasDelMenu().length).toBeGreaterThan(50);
  });

  it('TODA ruta del menú tiene variante EXPLÍCITA (un módulo nuevo sin variante rompe esta prueba)', () => {
    const sin = rutasDelMenu().filter((r) => !tieneVarianteExplicita(r));
    expect(sin).toEqual([]);
  });

  it('toda variante del mapa existe en la lista cerrada y toda variante de la lista se usa (web = app)', () => {
    const usadas = new Set(Object.values(VARIANTE_POR_SEGMENTO));
    for (const v of usadas) expect(VARIANTES_CABECERA).toContain(v);
    // 'developer' sale de una regla por ruta (tecnología → dev-notes/qa/issues), no del mapa de segmentos
    const sinUsar = VARIANTES_CABECERA.filter((v) => !usadas.has(v) && v !== 'developer');
    expect(sinUsar).toEqual([]);
  });

  it('variante por módulo según el mock aprobado', () => {
    const casos: Record<string, string> = {
      '/flota/vehiculos': 'flota', '/transporte/trabajos': 'flota', '/inventario/conduces': 'inventario', '/compras/ordenes': 'compras',
      '/bitacora/historial': 'bitacora', '/direccion': 'gerencia', '/rrhh/empleados': 'rrhh', '/proyectos': 'proyectos',
      '/documentos/generar': 'documentos', '/legal/contratos': 'legal', '/ingenieria/pagos': 'ingenieria', '/tareas/mis-tareas': 'tareas',
      '/reuniones': 'reuniones', '/tecnologia/inventario': 'tecnologia', '/tecnologia/dev-notes': 'developer', '/admin/usuarios': 'sistema',
      '/asistente': 'compa', '/mensajes': 'mensajes',
    };
    for (const [ruta, v] of Object.entries(casos)) expect(varianteParaRuta(ruta), ruta).toBe(v);
  });

  it('Configuración, Perfil y pantallas sin módulo usan la grúa', () => {
    for (const r of ['/configuracion', '/perfil', '/dudas', '/soporte', '/ruta-que-no-existe']) expect(varianteParaRuta(r), r).toBe('grua');
  });

  it('ignora query y fragmento; el Dashboard se reconoce solo', () => {
    expect(varianteParaRuta('/flota/vehiculos?placa=ABC#x')).toBe('flota');
    expect(esDashboard('/dashboard')).toBe(true);
    expect(esDashboard('/')).toBe(true);
    expect(esDashboard('/dashboard?x=1')).toBe(true);
    expect(esDashboard('/flota')).toBe(false);
  });
});
