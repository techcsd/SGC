import { describe, expect, it } from 'vitest';
import { momentoDeLectura, momentoSugerido } from './alquiler-momentos.util';

describe('alquiler-momentos.util', () => {
  it('sugiere el siguiente momento', () => {
    expect(momentoSugerido(null)).toBe('inicio_dia');
    expect(momentoSugerido('inicio_dia')).toBe('fin_jornada');
    expect(momentoSugerido('pausa_comida')).toBe('reanudar');
    expect(momentoSugerido('fin_jornada')).toBe('inicio_dia');
  });
  it('hoy se guarda «ahora»; un día pasado conserva su fecha', () => {
    expect(momentoDeLectura('2026-12-28', '07:00', '2026-12-28')).toBeNull();
    expect(momentoDeLectura('2026-12-27', '07:30', '2026-12-28')).toBe('2026-12-27T07:30:00-04:00');
  });
});
