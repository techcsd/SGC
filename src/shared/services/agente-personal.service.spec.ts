import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AgentePersonalService, ajustesCompletos, costoPorRol, normalizarPanel } from './agente-personal.service';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { AJUSTES_POR_DEFECTO, DETECTORES } from '../models/agente-personal.model';

describe('ajustesCompletos', () => {
  it('rellena con los valores por defecto lo que falta', () => {
    const a = ajustesCompletos({ canales: { campana: true, push: false, correo: true, whatsapp: false } });
    expect(a.canales.push).toBe(false);
    expect(a.silencio).toEqual(AJUSTES_POR_DEFECTO.silencio);
    expect(a.avisos_mensajes_en).toBe('auto');
    expect(a.hora_reportes).toBeNull();
  });

  it('acepta null/undefined', () => {
    expect(ajustesCompletos(null)).toEqual(AJUSTES_POR_DEFECTO);
    expect(ajustesCompletos(undefined)).toEqual(AJUSTES_POR_DEFECTO);
  });
});

describe('normalizarPanel', () => {
  it('devuelve null si no hay panel', () => {
    expect(normalizarPanel(null)).toBeNull();
  });

  it('completa listas y contadores ausentes', () => {
    const p = normalizarPanel({ agente: null, contadores: { por_entregar: '3' } });
    expect(p?.entregas).toEqual([]);
    expect(p?.solicitudes).toEqual([]);
    expect(p?.contadores).toEqual({ por_entregar: 3, atrasadas: 0, recordatorios: 0, preguntas: 0 });
  });
});

describe('costoPorRol', () => {
  it('suma por rol y cuenta cada rol de la persona', () => {
    const roles = new Map<string, number[]>([['u1', [1, 2]], ['u2', [1]]]);
    const m = costoPorRol(
      [
        { usuario_id: 'u1', costo_estimado: 0.1 },
        { usuario_id: 'u2', costo_estimado: 0.25 },
        { usuario_id: null, costo_estimado: 9 },
        { usuario_id: 'u3', costo_estimado: 5 },
      ],
      roles,
    );
    expect(m.get(1)).toBeCloseTo(0.35);
    expect(m.get(2)).toBeCloseTo(0.1);
    expect(m.size).toBe(2);
  });
});

describe('DETECTORES', () => {
  it('es la lista cerrada del check de la base de datos', () => {
    expect([...DETECTORES]).toEqual([
      'bitacora_dia', 'informe_semanal_obra', 'requisicion_semana', 'tarea_completada', 'documento_subido',
      'personal_doc_firmado', 'combustible_registro', 'checklist_vehiculo', 'manual',
    ]);
  });
});

describe('AgentePersonalService (RPCs)', () => {
  let rpc: ReturnType<typeof vi.fn>;
  let svc: AgentePersonalService;

  beforeEach(() => {
    rpc = vi.fn(async () => ({ data: null, error: null }));
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }],
    });
    svc = TestBed.inject(AgentePersonalService);
  });

  it('recordatorioCrear manda el contrato exacto de la RPC', async () => {
    const cuando = new Date('2026-12-19T15:00:00Z');
    await svc.recordatorioCrear('Llamar a la ferretería', cuando, { tipo: 'diaria' });
    expect(rpc).toHaveBeenCalledWith('agente_recordatorio_crear', {
      p_texto: 'Llamar a la ferretería',
      p_cuando: '2026-12-19T15:00:00.000Z',
      p_repetir: { tipo: 'diaria' },
      p_origen: 'usuario',
    });
  });

  it('posponer / hecho / cancelar usan p_id', async () => {
    await svc.recordatorioPosponer('r1', 60);
    await svc.recordatorioHecho('r1');
    await svc.recordatorioCancelar('r1');
    expect(rpc).toHaveBeenNthCalledWith(1, 'agente_recordatorio_posponer', { p_id: 'r1', p_minutos: 60 });
    expect(rpc).toHaveBeenNthCalledWith(2, 'agente_recordatorio_hecho', { p_id: 'r1' });
    expect(rpc).toHaveBeenNthCalledWith(3, 'agente_recordatorio_cancelar', { p_id: 'r1' });
  });

  it('entrega manual manda la nota o null', async () => {
    await svc.entregaMarcarManual('e1', '');
    expect(rpc).toHaveBeenCalledWith('agente_entrega_marcar_manual', { p_id: 'e1', p_nota: null });
  });

  it('solicitudes: crear / responder / cancelar', async () => {
    await svc.solicitudCrear('u2', '¿Ya llegó el camión?');
    await svc.solicitudResponder('s1', 'Sí');
    await svc.solicitudCancelar('s1');
    expect(rpc).toHaveBeenNthCalledWith(1, 'agente_solicitud_crear', { p_para: 'u2', p_pregunta: '¿Ya llegó el camión?', p_contexto: {} });
    expect(rpc).toHaveBeenNthCalledWith(2, 'agente_solicitud_responder', { p_id: 's1', p_respuesta: 'Sí' });
    expect(rpc).toHaveBeenNthCalledWith(3, 'agente_solicitud_cancelar', { p_id: 's1' });
  });

  it('un error de la RPC se propaga (la pantalla lo traduce por rol)', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { message: 'permission denied', code: '42501' } });
    await expect(svc.panel()).rejects.toMatchObject({ code: '42501' });
  });

  it('equipo vacío si la RPC devuelve null', async () => {
    expect(await svc.equipo()).toEqual([]);
  });
});
