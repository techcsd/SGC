import { describe, it, expect } from 'vitest';
import {
  agruparEntregas, aInputLocal, cuandoPorDefecto, diasTexto, frecuenciaTexto, horaCorta, horaValida, minutosHastaManana,
  preguntasParaMi, recordatoriosVivos, repetirDeSelect, repetirTexto,
} from './agente-personal.util';
import { AgenteEntrega, AgenteRecordatorio, AgenteSolicitud } from '../models/agente-personal.model';

const ent = (o: Partial<AgenteEntrega>): AgenteEntrega => ({
  id: 'e', nombre: 'x', frecuencia: 'diaria', detector: 'manual', periodo: '2026-12-18', vence_at: null,
  estado: 'pendiente', entregado_at: null, detectado_por: null, ...o,
});

describe('minutosHastaManana', () => {
  it('cuenta hasta las 8:00 de mañana', () => {
    expect(minutosHastaManana(new Date(2026, 11, 18, 20, 0, 0))).toBe(12 * 60);
  });
  it('nunca baja de 1', () => {
    expect(minutosHastaManana(new Date(2026, 11, 18, 7, 59, 59), 0)).toBeGreaterThanOrEqual(1);
  });
});

describe('fechas de recordatorio', () => {
  it('aInputLocal da yyyy-MM-ddTHH:mm local', () => {
    expect(aInputLocal(new Date(2026, 0, 5, 9, 7))).toBe('2026-01-05T09:07');
  });
  it('cuandoPorDefecto: +1h redondeado a 5 min', () => {
    const d = cuandoPorDefecto(new Date(2026, 11, 18, 10, 2, 0));
    expect(d.getHours()).toBe(11);
    expect(d.getMinutes()).toBe(5);
  });
  it('repetir solo acepta diaria/semanal desde el select', () => {
    expect(repetirDeSelect('')).toBeNull();
    expect(repetirDeSelect('mensual')).toBeNull();
    expect(repetirDeSelect('diaria')).toEqual({ tipo: 'diaria' });
    expect(repetirTexto({ tipo: 'semanal' })).toBe('Cada semana');
    expect(repetirTexto(null)).toBeNull();
  });
});

describe('agruparEntregas', () => {
  it('atrasadas primero y entregadas aparte', () => {
    const g = agruparEntregas([
      ent({ id: 'a', nombre: 'A', estado: 'pendiente', vence_at: '2026-12-18T21:00:00Z' }),
      ent({ id: 'b', nombre: 'B', estado: 'atrasado', vence_at: '2026-12-17T21:00:00Z' }),
      ent({ id: 'c', estado: 'entregado', entregado_at: '2026-12-17T10:00:00Z' }),
      ent({ id: 'd', estado: 'exento' }),
    ]);
    expect(g.abiertas.map((e) => e.id)).toEqual(['b', 'a']);
    expect(g.cerradas.map((e) => e.id)).toEqual(['c']);
  });
  it('EM-H2: la misma entrega repetida se agrupa en una fila con contador', () => {
    const g = agruparEntregas([
      ent({ id: 'a', nombre: 'Soporte', estado: 'atrasado', vence_at: '2026-12-18T20:00:00Z' }),
      ent({ id: 'b', nombre: 'Soporte', estado: 'pendiente', vence_at: '2026-12-19T20:00:00Z' }),
      ent({ id: 'c', nombre: 'Soporte', estado: 'pendiente', vence_at: '2026-12-20T20:00:00Z' }),
      ent({ id: 'd', nombre: 'Otra', estado: 'pendiente', vence_at: '2026-12-19T20:00:00Z' }),
    ]);
    expect(g.abiertas.map((e) => e.id)).toEqual(['a', 'd']);
    expect(g.abiertas[0].otras).toBe(2);
    expect(g.abiertas[0].atrasadas_n).toBe(1);
  });
});

describe('solicitudes y recordatorios', () => {
  const sol = (o: Partial<AgenteSolicitud>): AgenteSolicitud => ({
    id: 's', de_usuario: 'u1', de_nombre: 'A', para_usuario: 'u2', para_nombre: 'B', pregunta: '?', estado: 'abierta',
    respuesta: null, respondida_por: null, intentos: 0, created_at: '', ...o,
  });
  it('preguntasParaMi: solo abiertas dirigidas a mí', () => {
    const r = preguntasParaMi([sol({ id: '1' }), sol({ id: '2', para_usuario: 'u1' }), sol({ id: '3', estado: 'respondida' })], 'u2');
    expect(r.map((s) => s.id)).toEqual(['1']);
  });
  it('recordatoriosVivos ordena y descarta cerrados', () => {
    const rec = (id: string, cuando: string, estado: AgenteRecordatorio['estado']): AgenteRecordatorio =>
      ({ id, texto: 't', cuando, repetir: null, origen: 'usuario', estado });
    const r = recordatoriosVivos([rec('b', '2026-12-19', 'pendiente'), rec('a', '2026-12-18', 'pospuesto'), rec('c', '2026-12-17', 'hecho')]);
    expect(r.map((x) => x.id)).toEqual(['a', 'b']);
  });
});

describe('horas y días', () => {
  it('horaValida / horaCorta', () => {
    expect(horaValida('18:00')).toBe(true);
    expect(horaValida('24:00')).toBe(false);
    expect(horaValida('7:00')).toBe(false);
    expect(horaValida(null)).toBe(false);
    expect(horaCorta('17:00:00')).toBe('17:00');
  });
  it('diasTexto traduce cada pieza con el traductor dado', () => {
    const en: Record<string, string> = { Lun: 'Mon', Vie: 'Fri' };
    expect(diasTexto([1, 2, 3, 4, 5], (s) => en[s] ?? s)).toBe('Mon–fri');
    expect(frecuenciaTexto('semanal')).toBe('Semanal');
    expect(frecuenciaTexto('por_evento')).toBe('Por evento');
  });
  it('diasTexto', () => {
    expect(diasTexto([1, 2, 3, 4, 5])).toBe('Lun–vie');
    expect(diasTexto([5])).toBe('Vie');
    expect(diasTexto([1, 3])).toBe('Lun, Mié');
    expect(diasTexto([1, 2, 3, 4, 5, 6, 7])).toBe('Todos los días');
  });
});
