import { describe, expect, it } from 'vitest';
import {
  ContextoReductor,
  DefEscritorioMin,
  EventoAgente,
  TareaMin,
  itemsDeMesa,
  pulsosNuevos,
  reducirEscritorio,
  reducirEscritorios,
  resumirTablero,
} from './oficina-3d.reductor';

const AHORA = Date.parse('2026-11-28T15:00:00Z');
const hace = (min: number) => new Date(AHORA - min * 60_000).toISOString();

const ctx = (extra: Partial<ContextoReductor> = {}): ContextoReductor => ({
  ahoraMs: AHORA,
  pausaTotal: false,
  pausados: {},
  claveDeAgenteId: { a1: 'ingeniero', a2: 'guardian', a3: 'vigia', a4: 'cronista' },
  ...extra,
});

const ev = (id: string, agente_id: string, estado: EventoAgente['estado'], min: number, resumen = '', tipo = 'x'): EventoAgente => ({
  id,
  agente_id,
  tipo,
  estado,
  resumen,
  creado_en: hace(min),
});

const tarea = (p: Partial<TareaMin> & { estado: string }): TareaMin => ({
  id: 't' + Math.random().toString(36).slice(2, 6),
  titulo: 'Errores en inventario',
  intentos: 0,
  pr_url: null,
  motivo: null,
  zona_roja: false,
  updated_at: hace(5),
  prod_en: null,
  ...p,
});

const ING: DefEscritorioMin = { id: 'ingeniero', agente: 'ingeniero' };
const G1: DefEscritorioMin = { id: 'g1', agente: 'guardian', filtro: '\\bG1\\b' };
const G2: DefEscritorioMin = { id: 'g2', agente: 'guardian', filtro: '\\bG2\\b' };
const VIG: DefEscritorioMin = { id: 'vigia', agente: 'vigia' };

describe('reducirEscritorio — Ingeniero', () => {
  it('sin tareas ni eventos: en reposo', () => {
    const v = reducirEscritorio(ING, [], [], ctx());
    expect(v.estado).toBe('reposo');
    expect(v.tarea).toBeNull();
    expect(v.ultimoEvento).toBeNull();
  });

  it('tarea en_codigo: trabajando, con la tarea y el intento', () => {
    const v = reducirEscritorio(ING, [], [tarea({ estado: 'en_codigo', intentos: 3 })], ctx());
    expect(v.estado).toBe('trabajando');
    expect(v.tarea).toBe('Errores en inventario · 3');
    expect(v.intentos).toBe(3);
  });

  it('tarea en_revision: esperando a los guardianes', () => {
    const v = reducirEscritorio(ING, [], [tarea({ estado: 'en_revision', pr_url: 'https://github.com/x/y/pull/1' })], ctx());
    expect(v.estado).toBe('esperando');
    expect(v.pr).toBe('https://github.com/x/y/pull/1');
  });

  it('necesita_humano: bloqueado con el motivo, aunque haya otra en código', () => {
    const v = reducirEscritorio(
      ING,
      [],
      [tarea({ estado: 'en_codigo' }), tarea({ estado: 'necesita_humano', motivo: 'Tocó una zona roja' })],
      ctx(),
    );
    expect(v.estado).toBe('bloqueado');
    expect(v.motivo).toBe('Tocó una zona roja');
  });

  it('una reversión reciente es un incidente: bloqueado, marcada como revertida y con su motivo', () => {
    const v = reducirEscritorio(ING, [], [tarea({ estado: 'revertida', motivo: 'health check de prod falló', updated_at: hace(20) })], ctx());
    expect(v.estado).toBe('bloqueado');
    expect(v.revertida).toBe(true);
    expect(v.motivo).toBe('health check de prod falló');
    // pasadas 6 horas ya no se muestra
    expect(reducirEscritorio(ING, [], [tarea({ estado: 'revertida', updated_at: hace(7 * 60) })], ctx()).estado).toBe('reposo');
  });

  it('tareas cerradas (rechazada/en_prod) no lo activan', () => {
    const v = reducirEscritorio(ING, [], [tarea({ estado: 'rechazada' }), tarea({ estado: 'en_prod' })], ctx());
    expect(v.estado).toBe('reposo');
  });
});

describe('reducirEscritorio — pausa', () => {
  it('pausa por agente manda sobre una tarea en curso, y no afecta a los demás', () => {
    const c = ctx({ pausados: { ingeniero: true } });
    const ts = [tarea({ estado: 'en_codigo' })];
    expect(reducirEscritorio(ING, [], ts, c).estado).toBe('pausado');
    expect(reducirEscritorio(ING, [], ts, c).pausado).toBe(true);
    const vig = reducirEscritorio(VIG, [ev('e1', 'a3', 'observando', 2)], [], c);
    expect(vig.estado).toBe('trabajando');
    expect(vig.pausado).toBe(false);
  });

  it('la pausa total pausa a todos (interruptor global)', () => {
    const c = ctx({ pausaTotal: true });
    const vs = reducirEscritorios([ING, VIG], [ev('e1', 'a3', 'trabajando', 1)], [], c);
    expect(vs.every((v) => v.estado === 'pausado' && v.pausaTotal)).toBe(true);
  });
});

describe('reducirEscritorio — eventos', () => {
  it('observando reciente = trabajando; viejo = reposo', () => {
    expect(reducirEscritorio(VIG, [ev('e1', 'a3', 'observando', 3)], [], ctx()).estado).toBe('trabajando');
    expect(reducirEscritorio(VIG, [ev('e1', 'a3', 'observando', 45)], [], ctx()).estado).toBe('reposo');
  });

  it('error reciente = bloqueado con el resumen; esperando_ok = esperando', () => {
    const e = reducirEscritorio(VIG, [ev('e1', 'a3', 'error', 4, 'Falló el chequeo')], [], ctx());
    expect(e.estado).toBe('bloqueado');
    expect(e.motivo).toBe('Falló el chequeo');
    expect(reducirEscritorio(VIG, [ev('e2', 'a3', 'esperando_ok', 4)], [], ctx()).estado).toBe('esperando');
  });

  it('un evento de pausa no cuenta como actividad', () => {
    expect(reducirEscritorio(VIG, [ev('e1', 'a3', 'observando', 1, 'Pausado', 'pausa_agente')], [], ctx()).estado).toBe('reposo');
  });

  it('ultimos: solo del agente, ordenados del más reciente y topados', () => {
    const evs = [ev('e1', 'a3', 'observando', 30), ev('e2', 'a3', 'observando', 5), ev('e3', 'a1', 'trabajando', 1)];
    const v = reducirEscritorio(VIG, evs, [], ctx());
    expect(v.ultimos.map((e) => e.id)).toEqual(['e2', 'e1']);
    expect(v.pulso).toBe('e2');
  });

  it('G1 y G2 comparten agente pero cada uno ve solo sus eventos', () => {
    const evs = [ev('e1', 'a2', 'observando', 8, 'G1 aprobó el PR'), ev('e2', 'a2', 'observando', 6, 'G2 rechazó: falta prueba')];
    expect(reducirEscritorio(G1, evs, [], ctx()).ultimos.map((e) => e.id)).toEqual(['e1']);
    expect(reducirEscritorio(G2, evs, [], ctx()).ultimos.map((e) => e.id)).toEqual(['e2']);
  });

  it('el Guardián trabaja mientras haya un PR en revisión', () => {
    const v = reducirEscritorio(G1, [], [tarea({ estado: 'en_revision' })], ctx());
    expect(v.estado).toBe('trabajando');
    expect(v.tarea).toBe('Errores en inventario');
  });
});

describe('resumirTablero / itemsDeMesa / pulsosNuevos', () => {
  const inicio = Date.parse('2026-11-28T04:00:00Z');
  it('cuenta el embudo y solo cuenta prod de hoy no revertido', () => {
    const t = [
      tarea({ estado: 'nueva' }),
      tarea({ estado: 'en_codigo' }),
      tarea({ estado: 'en_revision' }),
      tarea({ estado: 'en_dev' }),
      tarea({ estado: 'en_prod', prod_en: '2026-11-28T10:00:00Z' }),
      tarea({ estado: 'en_prod', prod_en: '2026-11-20T10:00:00Z' }),
      tarea({ estado: 'revertida', prod_en: '2026-11-28T11:00:00Z' }),
    ];
    expect(resumirTablero(t, inicio)).toEqual({ reportes: 2, dev: 2, prod: 1 });
  });

  it('Tu mesa: aprobaciones pendientes + tareas que necesitan humano, sin duplicar', () => {
    const t1 = tarea({ estado: 'en_revision', zona_roja: true, id: 't1' });
    const t2 = tarea({ estado: 'necesita_humano', id: 't2', motivo: 'Sin permiso' });
    const items = itemsDeMesa([{ id: 'ap1', propuesta: 'Promover R-01', pr_url: null }], [t1, t2], { ap1: 't1' });
    expect(items.map((i) => i.id)).toEqual(['ap1', 't2']);
    expect(items[1].texto).toContain('Sin permiso');
  });

  it('pulsosNuevos: vacío en la carga inicial; marca solo al que recibió un evento nuevo', () => {
    const a = reducirEscritorios([ING, VIG], [ev('e1', 'a3', 'observando', 5)], [], ctx());
    expect(pulsosNuevos(null, a)).toEqual([]);
    const b = reducirEscritorios([ING, VIG], [ev('e1', 'a3', 'observando', 5), ev('e2', 'a3', 'observando', 1)], [], ctx());
    expect(pulsosNuevos(a, b)).toEqual(['vigia']);
    expect(pulsosNuevos(b, b)).toEqual([]);
  });
});
