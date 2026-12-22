import { describe, it, expect } from 'vitest';
import { parsearMarkdown, pareceMarkdown } from './mensaje-markdown.util';

describe('mensaje-markdown (EM13)', () => {
  const md = '## Mi equipo\n\nXaviel, así empieza:\n\n| Persona | Atrasadas |\n|---|---|\n| Raykler | 5 |\n\n### Atención\n\n- Raykler: 5 atrasadas\n- Eva: 2';
  it('detecta informes', () => {
    expect(pareceMarkdown(md)).toBe(true);
    expect(pareceMarkdown('hola, mira - esto')).toBe(false);
    expect(pareceMarkdown(null)).toBe(false);
  });
  it('convierte títulos, párrafo, tabla y lista; nunca deja ## ni |---|', () => {
    const b = parsearMarkdown(md);
    expect(b.map((x) => x.t)).toEqual(['h2', 'p', 'tabla', 'h3', 'ul']);
    const tabla = b[2] as { t: 'tabla'; cabecera: string[]; filas: string[][] };
    expect(tabla.cabecera).toEqual(['Persona', 'Atrasadas']);
    expect(tabla.filas).toEqual([['Raykler', '5']]);
    expect(JSON.stringify(b)).not.toContain('---');
    expect((b[4] as { items: string[] }).items).toHaveLength(2);
  });
});
