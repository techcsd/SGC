import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { beforeEach, describe, expect, it } from 'vitest';
import { DashboardSeccionesService } from './dashboard-secciones.service';
import { MisPreferencias, PreferenciasService } from './preferencias.service';
import { ToastService } from './toast.service';
import { normalizarOcultos } from '../utils/dashboard-secciones.util';

describe('DashboardSeccionesService (EC2)', () => {
  let prefs: ReturnType<typeof signal<MisPreferencias | null>>;
  let escrituras: Array<[string, string]>;
  let fallar: boolean;
  let errores: number;

  beforeEach(() => {
    localStorage.clear();
    prefs = signal<MisPreferencias | null>(null);
    escrituras = [];
    fallar = false;
    errores = 0;
    TestBed.configureTestingModule({
      providers: [
        {
          provide: PreferenciasService,
          useValue: {
            prefs: prefs.asReadonly(),
            set: async (k: string, v: string) => { if (fallar) throw new Error('boom'); escrituras.push([k, v]); },
          },
        },
        { provide: ToastService, useValue: { errorFrom: () => { errores++; } } },
      ],
    });
  });

  it('por defecto todo visible', () => {
    const s = TestBed.inject(DashboardSeccionesService);
    expect(s.esVisible('hoy_en_vivo')).toBe(true);
    expect(s.listaOcultas()).toEqual([]);
  });

  it('ocultar y mostrar: actualiza al instante, manda JSON al servidor y deja espejo local', async () => {
    const s = TestBed.inject(DashboardSeccionesService);
    await s.ocultar('pulso_obras');
    expect(s.esVisible('pulso_obras')).toBe(false);
    expect(escrituras).toEqual([['dashboard_ocultos', '["pulso_obras"]']]);
    expect(localStorage.getItem('sgc.dashboard.ocultos')).toBe('["pulso_obras"]');
    await s.mostrar('pulso_obras');
    expect(s.esVisible('pulso_obras')).toBe(true);
    expect(escrituras[1]).toEqual(['dashboard_ocultos', '[]']);
  });

  it('si el servidor falla se revierte y se avisa', async () => {
    const s = TestBed.inject(DashboardSeccionesService);
    fallar = true;
    await s.ocultar('hoy_en_vivo');
    expect(s.esVisible('hoy_en_vivo')).toBe(true);
    expect(errores).toBe(1);
  });

  it('las preferencias del servidor mandan sobre el espejo local', () => {
    localStorage.setItem('sgc.dashboard.ocultos', '["pulso_obras"]');
    const s = TestBed.inject(DashboardSeccionesService);
    expect(s.esVisible('pulso_obras')).toBe(false); // espejo local (sin parpadeo)
    prefs.set({ dashboard_ocultos: ['flota_en_vivo'] } as MisPreferencias);
    TestBed.tick();
    expect(s.esVisible('pulso_obras')).toBe(true);
    expect(s.esVisible('flota_en_vivo')).toBe(false);
  });

  it('normalizarOcultos descarta ids desconocidos y repetidos', () => {
    expect(normalizarOcultos(['pulso_obras', 'x', 'pulso_obras', 3, null])).toEqual(['pulso_obras']);
    expect(normalizarOcultos('no')).toEqual([]);
  });
});
