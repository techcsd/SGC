import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { BORRADOR_UMBRAL_URGENTE_MS, TITULO_BORRADOR, caducidadBorrador } from './claude-borradores.util';

describe('claude-borradores.util (ED12/ED17)', () => {
  it('toda herramienta proponer_* registrada en el conector tiene título de oficina', () => {
    const src = readFileSync(resolve(process.cwd(), 'supabase/functions/_shared/herramientas.ts'), 'utf8');
    const nombres = [...src.matchAll(/name:\s*"(proponer_[a-z0-9_]+)"/g)].map((m) => m[1]);
    expect(nombres.length).toBeGreaterThanOrEqual(26);
    const sinTitulo = nombres.filter((n) => !TITULO_BORRADOR[n]);
    expect(sinTitulo, `faltan títulos en TITULO_BORRADOR para: ${sinTitulo.join(', ')}`).toEqual([]);
  });

  it('no quedan títulos huérfanos (herramientas que ya no existen)', () => {
    const src = readFileSync(resolve(process.cwd(), 'supabase/functions/_shared/herramientas.ts'), 'utf8');
    const nombres = new Set([...src.matchAll(/name:\s*"(proponer_[a-z0-9_]+)"/g)].map((m) => m[1]));
    expect(Object.keys(TITULO_BORRADOR).filter((k) => !nombres.has(k))).toEqual([]);
  });

  it('caducidadBorrador: horas/minutos restantes y destaca < 4 h', () => {
    const ahora = Date.parse('2026-12-01T12:00:00Z');
    expect(caducidadBorrador('2026-12-02T12:00:00Z', ahora)).toEqual({ vencido: false, urgente: false, horas: 24, minutos: 0 });
    expect(caducidadBorrador('2026-12-01T15:30:00Z', ahora)).toEqual({ vencido: false, urgente: true, horas: 3, minutos: 30 });
    expect(caducidadBorrador('2026-12-01T16:00:00Z', ahora).urgente).toBe(false); // justo 4 h: ya no es urgente
    expect(caducidadBorrador('2026-12-01T12:10:00Z', ahora)).toMatchObject({ horas: 0, minutos: 10, urgente: true });
    expect(BORRADOR_UMBRAL_URGENTE_MS).toBe(14_400_000);
  });

  it('caducidadBorrador: vencido o fecha inválida', () => {
    const ahora = Date.parse('2026-12-01T12:00:00Z');
    expect(caducidadBorrador('2026-12-01T11:00:00Z', ahora).vencido).toBe(true);
    expect(caducidadBorrador('no-es-fecha', ahora).vencido).toBe(true);
  });
});
