import { describe, it, expect } from 'vitest';
import { filasVoces, costoReproceso } from './reunion-util';

describe('filasVoces', () => {
  it('con voces separadas: una fila por voz con minutos y una frase', () => {
    const f = filasVoces([
      { segundo: 0, texto: 'Hola a todos', hablante: 'Voz A' },
      { segundo: 120, texto: 'Yo lo hago', hablante: 'Voz B' },
      { segundo: 180, texto: 'Bien', hablante: 'Voz A' },
    ], [], [{ etiqueta: 'Voz B', usuario_id: 'u2', usuarios: { nombre: 'Eduardo' } }]);
    expect(f).toEqual([
      { etiqueta: 'Voz A', minutos: 2, cita: 'Hola a todos', sugerido: null, usuario_id: null, nombre: null },
      { etiqueta: 'Voz B', minutos: 1, cita: 'Yo lo hago', sugerido: null, usuario_id: 'u2', nombre: 'Eduardo' },
    ]);
  });
  it('sin voces: una fila por persona que detectó el modelo', () => {
    expect(filasVoces([{ segundo: 0, texto: 'x' }], [{ etiqueta: 'Persona 1', nombre_probable: 'Felipe' }], [])).toEqual([
      { etiqueta: 'Persona 1', minutos: null, cita: null, sugerido: 'Felipe', usuario_id: null, nombre: null },
    ]);
  });
});

describe('costoReproceso', () => {
  it('rehacer no paga el dictado; volver a transcribir sí', () => {
    expect(costoReproceso('reanalizar', 0.45, 3000)).toBeCloseTo(0.15, 2);
    expect(costoReproceso('retranscribir', 0.45, 3000)).toBeCloseTo(0.45, 2);
    expect(costoReproceso('reanalizar', null, null)).toBeNull();
  });
});
