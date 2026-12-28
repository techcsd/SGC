import { describe, expect, it } from 'vitest';
import { motivoSinCalendario } from './calendario-conexion.util';

describe('motivoSinCalendario', () => {
  it('conectado no tiene motivo', () => {
    expect(motivoSinCalendario('a@constructorasd.com', 'conectado')).toBeNull();
  });
  it('sin fila: depende del correo', () => {
    expect(motivoSinCalendario('a@ConstructoraSD.com', undefined)).toBe('Aún no se ha sincronizado');
    expect(motivoSinCalendario('a@gmail.com', undefined)).toBe('Sin correo de la empresa');
    expect(motivoSinCalendario(null, undefined)).toBe('Sin correo de la empresa');
  });
  it('estados del servidor', () => {
    expect(motivoSinCalendario('a@constructorasd.com', 'sin_permiso')).toBe('Falta permiso en Google');
    expect(motivoSinCalendario('a@constructorasd.com', 'error')).toBe('Falló la sincronización');
  });
});
