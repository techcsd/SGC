import { describe, expect, it } from 'vitest';
import { nombreParte, parteEnSegundo, segundoEnGrabacion } from './reunion-audio-util';

const PARTES = [{ orden: 0, segundos: 300 }, { orden: 1, segundos: 300 }, { orden: 2, segundos: 120 }];

describe('parteEnSegundo', () => {
  it('ubica la parte y el segundo dentro de ella', () => {
    expect(parteEnSegundo(PARTES, 0)).toEqual({ indice: 0, dentro: 0 });
    expect(parteEnSegundo(PARTES, 300)).toEqual({ indice: 1, dentro: 0 });
    expect(parteEnSegundo(PARTES, 650)).toEqual({ indice: 2, dentro: 50 });
  });
  it('pasado el final se queda en la última parte', () => {
    expect(parteEnSegundo(PARTES, 9999)).toEqual({ indice: 2, dentro: 120 });
  });
});

describe('segundoEnGrabacion', () => {
  const t = [
    { segundo: 0, grabacion: 'a' }, { segundo: 40, grabacion: 'a' },
    { segundo: 340, grabacion: 'b' }, { segundo: 400, grabacion: 'b' },
  ];
  it('descuenta el desplazamiento de las grabaciones anteriores', () => {
    expect(segundoEnGrabacion(t, t[1], 'a')).toEqual({ grabacionId: 'a', segundo: 40 });
    expect(segundoEnGrabacion(t, t[3], 'a')).toEqual({ grabacionId: 'b', segundo: 60 });
  });
  it('actas anteriores sin grabación usan la única que hay', () => {
    expect(segundoEnGrabacion([{ segundo: 75 }], { segundo: 75 }, 'x')).toEqual({ grabacionId: 'x', segundo: 75 });
  });
});

describe('nombreParte', () => {
  it('nombra el archivo con la reunión, la fecha y la parte', () => {
    expect(nombreParte('Comité: obra / Cap Cana', '2026-12-29T13:00:00Z', 0, 3, 'g/0.m4a')).toBe('Comité obra Cap Cana 2026-12-29 parte 1.m4a');
    expect(nombreParte('Comité', '2026-12-29T13:00:00Z', 0, 1, 'g/0.webm')).toBe('Comité 2026-12-29.webm');
  });
});
