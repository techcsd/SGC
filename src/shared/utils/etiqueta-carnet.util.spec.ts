import { describe, expect, it } from 'vitest';
import { construirHtmlEtiquetas, contenidoQrEtiqueta, EtiquetaDatos, repetirCopias, tamanoNombreMm } from './etiqueta-carnet.util';

const dato = (n: number): EtiquetaDatos => ({
  nombre: `Persona ${n}`, obra: 'Riviera Bay', documento: '001-0000000-1', codigo: `CSD-00000${n}`, qr: 'data:image/png;base64,AAAA',
});

describe('etiqueta 2×1 (EJ5)', () => {
  it('el QR codifica SOLO el número de carnet, no una URL', () => {
    expect(contenidoQrEtiqueta('CSD-000009')).toBe('CSD-000009');
    expect(contenidoQrEtiqueta(null)).toBe('');
    expect(contenidoQrEtiqueta(' CSD-000009 ')).not.toContain('http');
  });

  it('NUNCA menciona a la empresa ni lleva logo, dorso, foto, cargo ni nacionalidad', () => {
    for (const modo of ['etiqueta', 'etiquetas_carta'] as const) {
      const html = construirHtmlEtiquetas([dato(1)], modo).toLowerCase();
      expect(html).not.toContain('constructora');
      expect(html).not.toContain('csd-app');
      expect(html).not.toContain('logo');
      expect(html).not.toContain('propiedad');
      expect(html).not.toContain('cargo');
      expect(html).not.toContain('nacionalidad');
      expect(html).not.toContain('class="foto"');
    }
  });

  it('etiqueta: página de 51×25 mm sin márgenes, una por persona', () => {
    const html = construirHtmlEtiquetas([dato(1), dato(2), dato(3)], 'etiqueta');
    expect(html).toContain('@page { size: 51mm 25mm; margin: 0; }');
    expect((html.match(/class="pag"/g) ?? []).length).toBe(3);
  });

  it('trae nombre, obra, documento y código', () => {
    const html = construirHtmlEtiquetas([dato(7)], 'etiqueta');
    expect(html).toContain('Persona 7');
    expect(html).toContain('Riviera Bay');
    expect(html).toContain('001-0000000-1');
    expect(html).toContain('CSD-000007');
  });

  it('hoja carta: 30 casillas por hoja (3×10) y una sola hoja para ≤ 30', () => {
    const html = construirHtmlEtiquetas(Array.from({ length: 30 }, (_, i) => dato(i)), 'etiquetas_carta');
    expect((html.match(/class="hoja"/g) ?? []).length).toBe(1);
    expect((html.match(/class="et"/g) ?? []).length).toBe(30);
    expect(html).toContain('repeat(3, 51mm)');
  });

  it('«empezar en la casilla N» deja vacías las anteriores y desborda a otra hoja si hace falta', () => {
    const una = construirHtmlEtiquetas([dato(1)], 'etiquetas_carta', 5);
    expect((una.match(/et et--vacia/g) ?? []).length).toBe(4);
    const dos = construirHtmlEtiquetas(Array.from({ length: 30 }, (_, i) => dato(i)), 'etiquetas_carta', 2);
    expect((dos.match(/class="hoja"/g) ?? []).length).toBe(2);
  });

  it('escapa texto de usuario', () => {
    const html = construirHtmlEtiquetas([{ ...dato(1), nombre: '<b>X</b>' }], 'etiqueta');
    expect(html).not.toContain('<b>X</b>');
    expect(html).toContain('&lt;b&gt;');
  });

  it('el nombre largo baja de tamaño (3,2 → 2,4 mm)', () => {
    expect(tamanoNombreMm('Ana Paz')).toBe(3.2);
    expect(tamanoNombreMm('Juan Carlos Rodríguez Peña de León')).toBe(2.4);
    expect(tamanoNombreMm('Juan Carlos Rodríguez Peña')).toBeLessThan(3.2);
  });
});

describe('EL1 — varias personas × copias', () => {
  it('repetirCopias repite cada persona seguida y ajusta copias fuera de 1–10', () => {
    expect(repetirCopias(['A', 'B'], 3)).toEqual(['A', 'A', 'A', 'B', 'B', 'B']);
    expect(repetirCopias(['A'], 0)).toEqual(['A']);
    expect(repetirCopias(['A'], 99)).toHaveLength(10);
  });

  it('etiqueta una por página: N personas × copias = N×copias páginas .pag', () => {
    const html = construirHtmlEtiquetas([dato(1), dato(2), dato(3)], 'etiqueta', 1, 2);
    expect((html.match(/class="pag"/g) ?? []).length).toBe(6);
  });

  it('hoja de 30 con inicio y copias: las casillas vacías previas + copias, desbordando a otra hoja', () => {
    const html = construirHtmlEtiquetas([dato(1), dato(2), dato(3)], 'etiquetas_carta', 29, 2);
    expect((html.match(/class="et et--vacia"/g) ?? []).length).toBe(28);
    expect((html.match(/class="hoja"/g) ?? []).length).toBe(2); // 28 vacías + 6 = 34 casillas
  });
});
