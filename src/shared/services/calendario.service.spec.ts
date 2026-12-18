// EK2 — CalendarioService (RPC del espejo + «Sincronizar ahora») y el puente de «Mi calendario de
// Google» en Reuniones: lee del espejo (solo capa google), cae a la edge en vivo SOLO si está `pendiente`.
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { CalendarioService } from './calendario.service';
import { ReunionesService, eventoGoogleDesdeEspejo, mensajeEstadoCalendario } from './reuniones.service';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { CalendarioEstadoModel, CalendarioEventoModel } from '../models/calendario.model';

const estado = (p: Partial<CalendarioEstadoModel> = {}): CalendarioEstadoModel => ({
  estado: 'conectado', ultimo_sync: '2026-12-18T14:00:00Z', ultimo_error: null, email: 'a@sd.com', es_empresa: true, minutos_desde_sync: 3, ...p,
});
const ev = (p: Partial<CalendarioEventoModel> = {}): CalendarioEventoModel => ({
  id: 'g1', capa: 'google', titulo: 'Coordinación', inicio: '2026-12-18T14:00:00Z', fin: '2026-12-18T15:00:00Z', todo_el_dia: false,
  lugar: 'Oficina', enlace: 'https://meet.google.com/x', estado: null, ref_tabla: null, ref_id: null, privado: false, subtipo: 'evento', ...p,
});

describe('CalendarioService', () => {
  const rpc = vi.fn();
  const invoke = vi.fn();
  const refreshSession = vi.fn();

  beforeEach(() => {
    rpc.mockReset(); invoke.mockReset(); refreshSession.mockReset();
    TestBed.configureTestingModule({
      providers: [{ provide: SupabaseService, useValue: { client: { rpc, functions: { invoke }, auth: { refreshSession } } } }],
    });
  });

  it('miEstado y misEventos llaman a las RPC con los parámetros del contrato', async () => {
    rpc.mockResolvedValueOnce({ data: estado(), error: null }).mockResolvedValueOnce({ data: [ev()], error: null });
    const s = TestBed.inject(CalendarioService);
    expect((await s.miEstado()).estado).toBe('conectado');
    expect(rpc).toHaveBeenCalledWith('calendario_mi_estado');
    expect(await s.misEventos('a', 'b')).toHaveLength(1);
    expect(rpc).toHaveBeenLastCalledWith('calendario_mis_eventos', { p_desde: 'a', p_hasta: 'b' });
  });

  it('misEventos devuelve [] si la RPC trae null y lanza si hay error', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: null }).mockResolvedValueOnce({ data: null, error: { message: 'boom' } });
    const s = TestBed.inject(CalendarioService);
    expect(await s.misEventos('a', 'b')).toEqual([]);
    await expect(s.misEventos('a', 'b')).rejects.toThrow('boom');
  });

  it('sincronizarAhora invoca calendario-sync con modo ahora y no filtra texto técnico', async () => {
    invoke.mockResolvedValueOnce({ data: { ok: true }, error: null });
    await TestBed.inject(CalendarioService).sincronizarAhora();
    expect(invoke).toHaveBeenCalledWith('calendario-sync', { body: { modo: 'ahora' } });

    invoke.mockResolvedValueOnce({ data: { error: 'x', error_code: 'no_autorizado' }, error: null });
    await expect(TestBed.inject(CalendarioService).sincronizarAhora()).rejects.toThrow(/permiso/i);
  });
});

describe('Reuniones › Mi calendario de Google desde el espejo', () => {
  const calendario = { miEstado: vi.fn(), misEventos: vi.fn(), detallesGoogle: vi.fn() };
  const invoke = vi.fn();

  beforeEach(() => {
    calendario.miEstado.mockReset(); calendario.misEventos.mockReset(); calendario.detallesGoogle.mockReset(); invoke.mockReset();
    TestBed.configureTestingModule({
      providers: [
        { provide: SupabaseService, useValue: { client: { functions: { invoke } } } },
        { provide: CalendarioService, useValue: calendario },
      ],
    });
  });

  it('conectado: solo capa google, ventana −7/+60 días, actualizado_en = último sync', async () => {
    calendario.miEstado.mockResolvedValue(estado());
    calendario.misEventos.mockResolvedValue([
      ev({ id: 'g:uuid1', ref_id: 'uuid1', ref_tabla: 'calendario_eventos' }),
      ev({ id: 'reunion:s1', capa: 'sgc', ref_id: 's1' }), ev({ id: 'rec:a1', capa: 'agente', ref_id: 'a1' }),
    ]);
    calendario.detallesGoogle.mockResolvedValue(new Map([['uuid1', { id: 'uuid1', google_id: 'GOOG123', organizador: 'x@sd.com', participantes: 4 }]]));
    const r = await TestBed.inject(ReunionesService).miCalendarioGoogleEspejo();
    expect(r.conectado).toBe(true);
    // El id que usa «Llevar al SGC» es el REAL de Google, no el `g:<uuid>` de la RPC.
    expect(r.eventos?.map((e) => e.id)).toEqual(['GOOG123']);
    expect(r.eventos?.[0]).toMatchObject({ organizador: 'x@sd.com', participantes: 4 });
    expect(calendario.detallesGoogle).toHaveBeenCalledWith(['uuid1']);
    expect(r.actualizado_en).toBe('2026-12-18T14:00:00Z');
    const [desde, hasta] = calendario.misEventos.mock.calls[0] as [string, string];
    expect(Math.round((Date.parse(hasta) - Date.parse(desde)) / 86_400_000)).toBe(67);
    expect(invoke).not.toHaveBeenCalled();
  });

  it('pendiente: cae a la edge en vivo (único caso)', async () => {
    calendario.miEstado.mockResolvedValue(estado({ estado: 'pendiente', ultimo_sync: null }));
    invoke.mockResolvedValue({ data: { conectado: true, eventos: [], actualizado_en: 'z' }, error: null });
    const r = await TestBed.inject(ReunionesService).miCalendarioGoogleEspejo();
    expect(invoke).toHaveBeenCalledWith('reuniones-mi-calendario', { body: {} });
    expect(r.conectado).toBe(true);
    expect(calendario.misEventos).not.toHaveBeenCalled();
  });

  it.each(['no_empresa', 'sin_permiso', 'error'] as const)('%s: aviso amable, sin edge en vivo ni lectura', async (e) => {
    calendario.miEstado.mockResolvedValue(estado({ estado: e }));
    const r = await TestBed.inject(ReunionesService).miCalendarioGoogleEspejo();
    expect(r.conectado).toBe(false);
    expect(r.mensaje).toBeTruthy();
    expect(invoke).not.toHaveBeenCalled();
    expect(calendario.misEventos).not.toHaveBeenCalled();
  });

  it('el mapeo conserva lo que necesita «Llevar al SGC» y oculta lo privado', () => {
    const det = { id: 'u', google_id: 'abc', organizador: 'o@x.com', participantes: 2 };
    expect(eventoGoogleDesdeEspejo(ev({ id: 'g:u' }), det)).toMatchObject({
      id: 'abc', titulo: 'Coordinación', inicio: '2026-12-18T14:00:00Z', fin: '2026-12-18T15:00:00Z', lugar: 'Oficina',
      enlace_meet: 'https://meet.google.com/x', organizador: 'o@x.com', participantes: 2, privado: false,
    });
    expect(eventoGoogleDesdeEspejo(ev({ privado: true, titulo: 'Ocupado' }), det)).toMatchObject({ lugar: null, enlace_meet: null, organizador: null, participantes: null, privado: true });
  });

  it('usa el mensaje amable del servidor si viene y uno propio si no', () => {
    expect(mensajeEstadoCalendario(estado({ estado: 'error', ultimo_error: 'Google tardó en responder.' }))).toBe('Google tardó en responder.');
    expect(mensajeEstadoCalendario(estado({ estado: 'error', ultimo_error: null }))).toMatch(/calendario de Google/);
  });
});
