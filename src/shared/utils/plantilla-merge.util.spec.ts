
// ── EJ6 ──────────────────────────────────────────────────────────────────────────────────────────
import { describe, expect, it } from 'vitest';
import { construirValoresAuto, nacionalidadEnFemenino, montoEnLetrasMayusculas, valoresParaHuecos, clavesFaltantes } from './plantilla-merge.util';

describe('EJ6 — valores de las plantillas legales 2026', () => {
  it('nacionalidad concordada con «nacionalidad» (femenino)', () => {
    expect(nacionalidadEnFemenino('Haitiano')).toBe('haitiana');
    expect(nacionalidadEnFemenino('dominicano')).toBe('dominicana');
    expect(nacionalidadEnFemenino('otro')).toBe('otra');
    expect(nacionalidadEnFemenino('Otra')).toBe('otra');
    expect(nacionalidadEnFemenino(null)).toBe('');
  });

  it('monto en letras MAYÚSCULAS sin «pesos»: 350 → TRESCIENTOS CINCUENTA', () => {
    expect(montoEnLetrasMayusculas(350)).toBe('TRESCIENTOS CINCUENTA');
    expect(montoEnLetrasMayusculas(20000)).toBe('VEINTE MIL');
    expect(montoEnLetrasMayusculas(null)).toBe('');
  });

  it('construirValoresAuto trae nacionalidad_doc, tarifa en letras, maestro y fecha en pedazos', () => {
    const v = construirValoresAuto({
      persona: { nombre: 'Ana', apellido: 'Paz', nacionalidad: 'Haitiano', tarifa_hora: 350, documento_numero: '1' },
      maestro: { nombre: 'Juan Maestro', documento: '001-9' },
      hoyIso: '2026-12-16',
    });
    expect(v['trabajador_nacionalidad_doc']).toBe('haitiana');
    expect(v['tarifa_hora_letras']).toBe('TRESCIENTOS CINCUENTA');
    expect(v['maestro_nombre']).toBe('Juan Maestro');
    expect(v['maestro_documento']).toBe('001-9');
    expect(v['dia_num']).toBe('16');
    expect(v['mes_nombre']).toBe('diciembre');
    expect(v['anio_sufijo']).toBe('veintiséis');
  });

  it('valoresParaHuecos: clave vacía o sin valor → null (se deja la raya)', () => {
    expect(valoresParaHuecos(['a', '', 'b', 'c'], { a: 'uno', c: 'tres' })).toEqual(['uno', null, null, 'tres']);
  });

  it('clavesFaltantes: pide lo que el sistema debía tener, no lo que va a mano', () => {
    expect(clavesFaltantes(['trabajador_domicilio', 'monto_rd', 'trabajador_nombre'], { trabajador_nombre: 'x' }, new Set(['monto_rd']))).toEqual(['trabajador_domicilio']);
  });
});
