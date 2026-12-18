// EK1 — «Mi agente»: contadores, «Ya lo entregué» (marcar_manual con nota), responder una pregunta recibida y
// recordatorios (hecho / +1 h). Sin red: el servicio y el resto de dependencias se simulan.
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { MiAgente } from './mi-agente';
import { AgentePersonalService } from '../../../shared/services/agente-personal.service';
import { UserService } from '../../core/services/user.service';
import { ToastService } from '../../../shared/services/toast.service';
import { MotionService } from '../../../shared/services/motion.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { TelemetryService } from '../../../shared/services/telemetry.service';
import { AgentePanel } from '../../../shared/models/agente-personal.model';

function panelBase(): AgentePanel {
  return {
    agente: { usuario_id: 'yo', activo: true, pausado: false, ajustes: {} },
    entregas: [
      { id: 'en1', nombre: 'Bitácora diaria', frecuencia: 'diaria', detector: 'bitacora_dia', periodo: '2026-12-18', vence_at: '2026-12-18T21:00:00Z', estado: 'pendiente', entregado_at: null, detectado_por: null },
      { id: 'en2', nombre: 'Informe semanal de obra', frecuencia: 'semanal', detector: 'informe_semanal_obra', periodo: '2026-12-14', vence_at: '2026-12-17T21:00:00Z', estado: 'atrasado', entregado_at: null, detectado_por: null },
    ],
    recordatorios: [{ id: 'r1', texto: 'Llamar a la ferretería', cuando: '2026-12-18T19:00:00Z', repetir: null, origen: 'usuario', estado: 'pendiente' }],
    solicitudes: [
      { id: 's1', de_usuario: 'otro', de_nombre: 'Raykler', para_usuario: 'yo', para_nombre: 'Yo', pregunta: '¿Ya enviaste la requisición?', estado: 'abierta', respuesta: null, respondida_por: null, intentos: 1, created_at: '2026-12-18T14:00:00Z' },
    ],
    informes: [],
    contadores: { por_entregar: 1, atrasadas: 1, recordatorios: 1, preguntas: 1 },
  };
}

describe('MiAgente', () => {
  let servicio: Record<string, ReturnType<typeof vi.fn>>;

  beforeEach(() => {
    servicio = {
      panel: vi.fn(async () => panelBase()),
      equipo: vi.fn(async () => []),
      entregaMarcarManual: vi.fn(async () => undefined),
      solicitudResponder: vi.fn(async () => undefined),
      recordatorioHecho: vi.fn(async () => undefined),
      recordatorioPosponer: vi.fn(async () => undefined),
      plantillasMias: vi.fn(async () => []),
      memoria: vi.fn(async () => []),
    };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AgentePersonalService, useValue: servicio },
        { provide: UserService, useValue: { profile: signal({ id: 'yo', roles: [{ rol: { nombre: 'Ingeniero de Campo' } }] }), roles: signal([]), esDesarrollador: signal(false) } },
        { provide: ToastService, useValue: { success: vi.fn(), errorFrom: vi.fn(), error: vi.fn() } },
        { provide: MotionService, useValue: { momento: vi.fn() } },
        { provide: TelemetryService, useValue: { reportCaught: vi.fn() } },
        { provide: SupabaseService, useValue: { client: { rpc: async () => ({ data: [] }) } } },
      ],
    });
  });

  async function crear() {
    const fixture = TestBed.createComponent(MiAgente);
    fixture.detectChanges();
    // los mocks resuelven en microtareas fuera de la zona: se espera a que termine la carga inicial
    await vi.waitFor(() => expect(fixture.componentInstance.cargando()).toBe(false));
    fixture.detectChanges();
    return fixture;
  }

  it('pinta los cuatro contadores y no muestra «Mi equipo» si no es jefe', async () => {
    const f = await crear();
    const el = f.nativeElement as HTMLElement;
    expect(el.querySelectorAll('.ma__kpi').length).toBe(4);
    expect(el.textContent).toContain('Lo que te toca entregar');
    expect(el.querySelector('[role="tab"]')).toBeNull();
  });

  it('«Ya lo entregué» manda la nota (o null) a marcar_manual y dispara el momento', async () => {
    const f = await crear();
    const c = f.componentInstance;
    const entrega = c.entregas().abiertas.find((e) => e.id === 'en1')!;
    c.abrirEntrega(entrega);
    c.notaEntrega.setValue('  Se lo di al ing. Pérez  ');
    await c.yaLoEntregue(entrega);
    expect(servicio['entregaMarcarManual']).toHaveBeenCalledWith('en1', 'Se lo di al ing. Pérez');
    expect(c.entregaAbierta()).toBeNull();
  });

  it('las atrasadas salen antes que las pendientes', async () => {
    const f = await crear();
    expect(f.componentInstance.entregas().abiertas.map((e) => e.id)).toEqual(['en2', 'en1']);
  });

  it('responder una pregunta recibida llama a la RPC y limpia el formulario', async () => {
    const f = await crear();
    const c = f.componentInstance;
    expect(c.paraMi().map((s) => s.id)).toEqual(['s1']);
    c.respondiendoId.set('s1');
    c.respuestaTexto.setValue('Sí, REQ-0412');
    await c.responder('s1');
    expect(servicio['solicitudResponder']).toHaveBeenCalledWith('s1', 'Sí, REQ-0412');
    expect(c.respondiendoId()).toBeNull();
  });

  it('no responde con texto vacío', async () => {
    const f = await crear();
    const c = f.componentInstance;
    c.respuestaTexto.setValue('   ');
    await c.responder('s1');
    expect(servicio['solicitudResponder']).not.toHaveBeenCalled();
  });

  it('recordatorio: hecho y posponer 1 h', async () => {
    const f = await crear();
    const c = f.componentInstance;
    await c.hecho('r1');
    await c.posponerUnaHora('r1');
    expect(servicio['recordatorioHecho']).toHaveBeenCalledWith('r1');
    expect(servicio['recordatorioPosponer']).toHaveBeenCalledWith('r1', 60);
  });

  it('muestra la pestaña «Mi equipo» solo cuando hay equipo', async () => {
    servicio['equipo'].mockResolvedValue([{ usuario_id: 'u2', nombre: 'Juan', roles: 'Ingeniero', entregadas_semana: 3, pendientes: 1, atrasadas: 0, preguntas_sin_respuesta: 0 }]);
    const f = await crear();
    expect((f.nativeElement as HTMLElement).querySelectorAll('[role="tab"]').length).toBe(2);
  });

  it('si la carga falla muestra el estado de error (sin jerga) y no revienta', async () => {
    servicio['panel'].mockRejectedValue({ message: 'boom', code: '42501' });
    const f = await crear();
    expect(f.componentInstance.loadError()).toBeTruthy();
  });
});
