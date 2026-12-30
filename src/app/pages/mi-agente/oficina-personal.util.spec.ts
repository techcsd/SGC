import { describe, it, expect } from 'vitest';
import { armarOficinaPersonal } from './oficina-personal.util';
import type { AgentePanel } from '../../../shared/models/agente-personal.model';

const panel = (o: Partial<AgentePanel> = {}): AgentePanel => ({
  agente: null, entregas: [], recordatorios: [], solicitudes: [], informes: [],
  contadores: { por_entregar: 0, atrasadas: 0, recordatorios: 0, preguntas: 0 }, ...o,
});

describe('armarOficinaPersonal (EM2)', () => {
  it('siempre trae tu escritorio, en reposo si no hay nada', () => {
    const o = armarOficinaPersonal(panel(), 'u1', 'Xaviel');
    expect(o.defs.map((d) => d.id)).toEqual(['yo']);
    expect(o.vistas[0].estado).toBe('reposo');
  });
  it('atrasadas => bloqueado; pregunta abierta suma el escritorio del compañero', () => {
    const o = armarOficinaPersonal(panel({
      contadores: { por_entregar: 1, atrasadas: 2, recordatorios: 0, preguntas: 0 },
      solicitudes: [{ id: 's', de_usuario: 'u1', de_nombre: 'Yo', para_usuario: 'u2', para_nombre: 'Raykler', pregunta: '¿Y la OC?', estado: 'abierta', respuesta: null, respondida_por: null, intentos: 0, created_at: '' }],
    }), 'u1', 'Xaviel');
    expect(o.vistas[0].estado).toBe('bloqueado');
    expect(o.defs.map((d) => d.id)).toEqual(['yo', 'u_u2']);
    expect(o.vistas[1].estado).toBe('esperando');
    expect(o.detalle['u_u2'].lineas[0]).toContain('Esperas su respuesta');
  });
  it('máximo 8 escritorios alrededor', () => {
    const solicitudes = Array.from({ length: 12 }, (_, i) => ({ id: `s${i}`, de_usuario: 'u1', de_nombre: 'Yo', para_usuario: `p${i}`, para_nombre: `P${i}`, pregunta: '?', estado: 'abierta' as const, respuesta: null, respondida_por: null, intentos: 0, created_at: '' }));
    expect(armarOficinaPersonal(panel({ solicitudes }), 'u1', 'X').defs).toHaveLength(9);
  });
});

describe('armarOficinaPersonal — detalle para el panel (EO1)', () => {
  it('marca yo / equipo / pregunta con su usuarioId', () => {
    const o = armarOficinaPersonal(panel({
      solicitudes: [{ id: 's', de_usuario: 'u1', de_nombre: 'Yo', para_usuario: 'u2', para_nombre: 'Raykler', pregunta: '?', estado: 'abierta', respuesta: null, respondida_por: null, intentos: 0, created_at: '' }],
    }), 'u1', 'Xaviel', [{ usuario_id: 'u3', nombre: 'Manuel', roles: '', entregadas_semana: 0, pendientes: 0, atrasadas: 3, preguntas_sin_respuesta: 0 }]);
    expect(o.detalle['yo']).toMatchObject({ tipo: 'yo', usuarioId: 'u1' });
    expect(o.detalle['u_u3']).toMatchObject({ tipo: 'equipo', usuarioId: 'u3', atrasadas: 3 });
    expect(o.detalle['u_u2']).toMatchObject({ tipo: 'pregunta', usuarioId: 'u2', enCurso: true });
  });
  it('quien es de tu equipo es «equipo» aunque no tenga atrasadas', () => {
    const o = armarOficinaPersonal(panel({
      solicitudes: [{ id: 's', de_usuario: 'u1', de_nombre: 'Yo', para_usuario: 'u3', para_nombre: 'Manuel', pregunta: '?', estado: 'abierta', respuesta: null, respondida_por: null, intentos: 0, created_at: '' }],
    }), 'u1', 'Xaviel', [{ usuario_id: 'u3', nombre: 'Manuel', roles: '', entregadas_semana: 0, pendientes: 0, atrasadas: 0, preguntas_sin_respuesta: 0 }]);
    expect(o.detalle['u_u3'].tipo).toBe('equipo');
  });
});
