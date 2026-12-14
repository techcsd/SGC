import { describe, it, expect } from 'vitest';
import { normVeto } from './personal-vetados';

describe('EI2 — Personal vetado: búsqueda', () => {
  it('normVeto ignora acentos y mayúsculas para filtrar mientras se escribe', () => {
    expect(normVeto('  Mesié BONJOUR ')).toBe('mesie bonjour');
    expect(normVeto(null)).toBe('');
  });
});
