import { signal } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AgentesService } from '../../../../shared/services/agentes.service';
import { IngenieroService } from '../../../../shared/services/ingeniero.service';
import { EventoAgente, reducirEscritorios, resumirTableroAmbito } from './oficina-3d.reductor';
import { ESCRITORIOS, ESCRITORIOS_POR_AMBITO } from './oficina-3d.theme';
import { Oficina3dService } from './oficina-3d.service';

const AHORA = Date.parse('2026-12-01T15:00:00Z');
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString();
const ev = (id: string, agente_id: string, estado: EventoAgente['estado'], min: number, resumen = ''): EventoAgente => ({
  id, agente_id, tipo: 'ronda', estado, resumen, creado_en: hace(min),
});

describe('Oficina por ámbito (ED F9) — escritorios', () => {
  it('sistema conserva exactamente los escritorios de Tecnología (sin cambio de comportamiento)', () => {
    expect(ESCRITORIOS_POR_AMBITO.sistema).toBe(ESCRITORIOS);
    expect(ESCRITORIOS.map((d) => d.id)).toEqual(['ingeniero', 'g1', 'g2', 'vigia', 'escriba', 'capataz', 'soporte', 'auditor', 'cronista']);
  });
  it('flota e inventario traen sus 3 agentes y comparten el Resumen', () => {
    expect(ESCRITORIOS_POR_AMBITO.flota.map((d) => d.agente)).toEqual(['vigia_flota', 'auditor_combustible', 'resumen_raykler']);
    expect(ESCRITORIOS_POR_AMBITO.inventario.map((d) => d.agente)).toEqual(['vigia_almacen', 'conciliador_odoo', 'resumen_raykler']);
  });
  it('ningún agente técnico aparece en una oficina de ámbito', () => {
    const tecnicos = ['ingeniero', 'guardian', 'vigia', 'capataz', 'soporte', 'auditor', 'escriba', 'cronista'];
    for (const a of ['flota', 'inventario'] as const) {
      expect(ESCRITORIOS_POR_AMBITO[a].some((d) => tecnicos.includes(d.agente))).toBe(false);
    }
  });
  it('los ids de escritorio son únicos y están dentro de la sala', () => {
    for (const lista of Object.values(ESCRITORIOS_POR_AMBITO)) {
      expect(new Set(lista.map((d) => d.id)).size).toBe(lista.length);
      expect(lista.every((d) => Math.abs(d.x) <= 12 && Math.abs(d.z) <= 7.5)).toBe(true);
    }
  });
});

describe('Oficina por ámbito (ED F9) — reductor puro', () => {
  const ctx = (extra = {}) => ({
    ahoraMs: AHORA, pausaTotal: false, pausados: {},
    claveDeAgenteId: { f1: 'vigia_flota', f2: 'auditor_combustible', r1: 'resumen_raykler', i1: 'vigia_almacen' },
    ...extra,
  });

  it('flota: un hallazgo urgente reciente deja al Vigía de Flota «esperando» y los demás en reposo', () => {
    const v = reducirEscritorios(ESCRITORIOS_POR_AMBITO.flota, [ev('e1', 'f1', 'esperando_ok', 2, '2 pendientes')], [], ctx());
    expect(v.find((x) => x.id === 'vigia_flota')?.estado).toBe('esperando');
    expect(v.find((x) => x.id === 'auditor_combustible')?.estado).toBe('reposo');
    expect(v).toHaveLength(3);
  });
  it('flota: ignora los eventos de agentes de otro ámbito', () => {
    const v = reducirEscritorios(ESCRITORIOS_POR_AMBITO.flota, [ev('e1', 'i1', 'trabajando', 1)], [], ctx());
    expect(v.every((x) => x.estado === 'reposo' && x.ultimoEvento === null)).toBe(true);
  });
  it('inventario: la pausa por agente solo afecta a ese agente', () => {
    const c = ctx({ claveDeAgenteId: { i1: 'vigia_almacen', i2: 'conciliador_odoo' }, pausados: { vigia_almacen: true } });
    const v = reducirEscritorios(ESCRITORIOS_POR_AMBITO.inventario, [ev('e1', 'i2', 'observando', 1)], [], c);
    expect(v.find((x) => x.id === 'vigia_almacen')?.estado).toBe('pausado');
    expect(v.find((x) => x.id === 'conciliador_odoo')?.estado).not.toBe('pausado');
  });
  it('la pausa total del sistema frena a todos los agentes de ámbito', () => {
    const v = reducirEscritorios(ESCRITORIOS_POR_AMBITO.flota, [], [], ctx({ pausaTotal: true }));
    expect(v.every((x) => x.estado === 'pausado')).toBe(true);
  });
  it('resumirTableroAmbito: abiertos → urgentes → resueltos hoy', () => {
    const h = [
      { agente_id: 'a', severidad: 'alta', estado: 'abierto', creado_en: hace(5) },
      { agente_id: 'a', severidad: 'media', estado: 'abierto', creado_en: hace(6) },
      { agente_id: 'b', severidad: 'critica', estado: 'abierto', creado_en: hace(7) },
    ];
    expect(resumirTableroAmbito(h, 4)).toEqual({ reportes: 3, dev: 2, prod: 4 });
    expect(resumirTableroAmbito([], 0)).toEqual({ reportes: 0, dev: 0, prod: 0 });
  });
});

// ── Servicio: un canal por oficina, sin tocar al Ingeniero fuera de «sistema» ───────────────────────────
function cadena(data: unknown = [], error: unknown = null) {
  const r = { data, error };
  const p: unknown = new Proxy(function () {}, {
    get: (_t, k) => (k === 'then' ? (res: (v: unknown) => unknown) => Promise.resolve(r).then(res) : () => p),
  });
  return p;
}

describe('Oficina3dService por ámbito (ED F9)', () => {
  const canales: string[] = [];
  const cargarIng = vi.fn(() => Promise.resolve());
  const cargarAg = vi.fn(() => Promise.resolve());
  let svc: Oficina3dService;

  beforeEach(() => {
    canales.length = 0;
    cargarIng.mockClear();
    const client = {
      channel: (n: string) => {
        canales.push(n);
        const c = { on: () => c, subscribe: () => c };
        return c;
      },
      removeChannel: () => Promise.resolve(),
      from: () => cadena([]),
      rpc: () => Promise.resolve({ data: {}, error: null }),
      auth: { getUser: () => Promise.resolve({ data: { user: { id: 'u1' } } }) },
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client } },
        {
          provide: AgentesService,
          useValue: {
            cargar: cargarAg, agentes: signal([{ id: 'a1', clave: 'vigia_flota' }]), aprobacionesPendientes: signal([]),
            hallazgosHoy: signal([]), accionesHoy: signal([]), informeHoy: signal(null), ejecutarAhora: vi.fn(() => Promise.resolve()),
          },
        },
        { provide: IngenieroService, useValue: { cargar: cargarIng, tareas: signal([]), prodHoy: signal(0), costoHoy: signal(0), config: signal({ agentes_pausa_total: false }) } },
      ],
    });
    svc = TestBed.inject(Oficina3dService);
  });
  afterEach(() => svc.detener());

  it('flota abre rt-oficina-flota y no carga nada del Ingeniero', async () => {
    await svc.iniciar('flota');
    expect(canales).toEqual(['rt-oficina-flota']);
    expect(cargarIng).not.toHaveBeenCalled();
    expect(svc.ambito()).toBe('flota');
  });
  it('inventario abre rt-oficina-inventario', async () => {
    await svc.iniciar('inventario');
    expect(canales).toEqual(['rt-oficina-inventario']);
  });
  it('sistema conserva rt-oficina-3d y sí carga al Ingeniero', async () => {
    await svc.iniciar();
    expect(canales).toEqual(['rt-oficina-3d']);
    expect(cargarIng).toHaveBeenCalled();
  });
  it('detener() libera el canal y los temporizadores (dispose al salir)', async () => {
    await svc.iniciar('flota');
    svc.detener();
    expect(svc.conectado()).toBe(false);
  });
  it('ejecutarAhora delega en AgentesService con la sesión real', async () => {
    const ag = TestBed.inject(AgentesService) as unknown as { ejecutarAhora: ReturnType<typeof vi.fn> };
    await svc.iniciar('flota');
    await svc.ejecutarAhora('vigia_flota');
    expect(ag.ejecutarAhora).toHaveBeenCalledWith('vigia_flota');
  });
});
