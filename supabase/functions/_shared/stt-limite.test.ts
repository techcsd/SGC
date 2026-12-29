import { describe, expect, it } from 'vitest';
import { clasificarFalloStt, mensajeEnEspera } from './stt-limite';

// El error real de prod (29-dic): reunión de 49 min contra un tope de 30 min de audio por hora.
const REAL = 'STT 429: {"error":{"message":"Rate limit reached for model `whisper-large-v3-turbo` in organization `org_x` service tier `on_demand` on seconds of audio per hour (ASPH): Limit 1800, Used 1794, Requested 299. Please try again in 9m46s. Need more tokens? Upgrade to Dev Tier today"}}';

describe('clasificarFalloStt', () => {
  it('un tope por hora es «esperar», no «sin saldo»', () => {
    expect(clasificarFalloStt(REAL)).toBe('espera');
  });
  it('una parte que sola pasa del tope nunca va a entrar', () => {
    expect(clasificarFalloStt('STT 429: {"error":{"message":"Rate limit reached on seconds of audio per hour (ASPH): Limit 1800, Used 0, Requested 2931."}}')).toBe('demasiado_largo');
  });
  it('429 sin cifras también se espera', () => {
    expect(clasificarFalloStt('STT 429: Too Many Requests')).toBe('espera');
  });
  it('cuenta sin fondos', () => {
    expect(clasificarFalloStt('STT 429: {"error":{"code":"insufficient_quota"}}')).toBe('sin_saldo');
  });
  it('llave mala u otra cosa', () => {
    expect(clasificarFalloStt('STT 401: {"error":{"code":"invalid_api_key"}}')).toBe('otro');
  });
});

describe('mensajeEnEspera', () => {
  it('dice el avance y que no hay que repetir nada', () => {
    const m = mensajeEnEspera(6, 10);
    expect(m).toContain('6 de 10');
    expect(m).toContain('sigue sola');
  });
});
