import { describe, it, expect } from 'vitest';
import { normVeto } from './personal-vetados';

describe('EI2 — Personal vetado: búsqueda', () => {
  it('normVeto ignora acentos y mayúsculas para filtrar mientras se escribe', () => {
    expect(normVeto('  Mesié BONJOUR ')).toBe('mesie bonjour');
    expect(normVeto(null)).toBe('');
  });
});

// EI2 — componente: conteos por estado, búsqueda y vetos de prueba ocultos (servicios simulados).
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { signal } from '@angular/core';
import { PersonalVetados } from './personal-vetados';
import { VetoPersonalService } from '../../../../shared/services/veto-personal.service';
import { ProyectosService } from '../../../../shared/services/proyectos.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { UserService } from '../../../core/services/user.service';
import type { VetoListado } from '../../../../shared/models/veto-personal.model';

const veto = (o: Partial<VetoListado>): VetoListado => ({
  id: o.id ?? 'x', nombre: 'Nombre', documento: null, categoria: 'otro', motivo: 'm', estado: 'vigente',
  vetado_at: '2026-12-01T00:00:00Z', es_prueba: false, vetado_por_nombre: null, levantado_at: null, levantado_motivo: null,
  obras_activas: [], ...o,
});

const DATOS: VetoListado[] = [
  veto({ id: '1', nombre: 'José Peña', documento: '402-0000001-1', estado: 'vigente' }),
  veto({ id: '2', nombre: 'María Gómez', documento: '402-0000002-2', estado: 'levantado' }),
  veto({ id: '3', nombre: 'Mesie Bonjour', documento: null, estado: 'vigente', es_prueba: true }),
];

async function crearVetados(verPrueba = false) {
  const ver = signal(verPrueba);
  await TestBed.configureTestingModule({
    imports: [PersonalVetados],
    providers: [
      provideRouter([]),
      { provide: VetoPersonalService, useValue: { listar: async () => DATOS } },
      { provide: ProyectosService, useValue: { getDirectorio: async () => [] } },
      { provide: UserService, useValue: { puedeVetar: () => true, hasRole: () => true } },
      { provide: DatosPruebaViewService, useValue: {
        verPrueba: ver, puedeVerPrueba: signal(true),
        visibles: <T extends { es_prueba?: boolean }>(xs: T[]) => (ver() ? [...xs] : xs.filter((x) => !x.es_prueba)),
      } },
    ],
  }).compileComponents();
  const fixture = TestBed.createComponent(PersonalVetados);
  await fixture.whenStable();
  return fixture.componentInstance;
}

describe('EI2 — Personal vetado: componente', () => {
  it('cuenta vigentes/levantados/todos sin los vetos de prueba y avisa cuántos están ocultos', async () => {
    const c = await crearVetados(false);
    expect(c.conteos()).toEqual({ vigente: 1, levantado: 1, todos: 2 });
    expect(c.ocultosPrueba()).toBe(1);
    expect(c.vetos().map((v) => v.id)).toEqual(['1']);
  });

  it('busca sin acentos ni mayúsculas y por documento', async () => {
    const c = await crearVetados(false);
    c.busqueda.set('jose pena');
    expect(c.vetos().map((v) => v.id)).toEqual(['1']);
    c.busqueda.set('0000002');
    c.estado.set('todos');
    expect(c.vetos().map((v) => v.id)).toEqual(['2']);
  });

  it('el estado vacío cuenta el veto de prueba oculto que coincide con la búsqueda', async () => {
    const c = await crearVetados(false);
    c.busqueda.set('mesie');
    expect(c.vetos()).toEqual([]);
    expect(c.ocultosPruebaCoinciden()).toBe(1);
  });

  it('con «Ver prueba» activo el veto de prueba aparece y no hay ocultos', async () => {
    const c = await crearVetados(true);
    c.busqueda.set('mesie');
    expect(c.vetos().map((v) => v.id)).toEqual(['3']);
    expect(c.ocultosPruebaCoinciden()).toBe(0);
  });
});
