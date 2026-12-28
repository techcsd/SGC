// EN2 (RP-00071) — el aviso de mantenimiento sale según el intervalo y el objetivo del taller manda sobre el cálculo.
import { describe, it, expect } from 'vitest';
import { Vehiculo, umbralAvisoMantenimiento, proximoMantenimientoKm, estadoAvisoMantenimiento } from './vehiculo.model';

const veh = (p: Partial<Vehiculo>): Vehiculo => ({
  medida_uso: 'km', kilometraje: 356, km_ultimo_mantenimiento: 356,
  intervalo_mantenimiento_km: 300, intervalo_mantenimiento_horas: null, ...p,
} as Vehiculo);

describe('aviso de mantenimiento', () => {
  it('intervalo 300 km avisa a 100 (no a 171)', () => {
    expect(umbralAvisoMantenimiento(veh({}))).toBe(100);
    expect(estadoAvisoMantenimiento(veh({ kilometraje: 485 }))).toBe('ok');
    expect(estadoAvisoMantenimiento(veh({ kilometraje: 556 }))).toBe('pre_cita');
    expect(estadoAvisoMantenimiento(veh({ kilometraje: 656 }))).toBe('vencido');
  });
  it('5,000 km avisa a 500 y 250 horas a 25', () => {
    expect(umbralAvisoMantenimiento(veh({ intervalo_mantenimiento_km: 5000 }))).toBe(500);
    expect(umbralAvisoMantenimiento(veh({ medida_uso: 'horas', intervalo_mantenimiento_horas: 250 }))).toBe(25);
  });
  it('el tope configurado sigue mandando', () => {
    expect(umbralAvisoMantenimiento(veh({ intervalo_mantenimiento_km: 5000 }), { km: 300, horas: 25 })).toBe(300);
  });
  it('el objetivo 956 manda sobre 656', () => {
    expect(proximoMantenimientoKm(veh({}))).toBe(656);
    expect(proximoMantenimientoKm(veh({ proximo_mantenimiento_objetivo: 956 }))).toBe(956);
  });
});
