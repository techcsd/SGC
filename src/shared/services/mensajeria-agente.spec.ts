// EK1 — «Mi agente» en Mensajes: se fija arriba, sus mensajes cuentan como recibidos aunque lleven autor_id = yo,
// y asegurarMiAgente nunca rompe el chat.
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { MensajeriaService } from './mensajeria.service';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { SignedUrlCache } from './signed-url-cache.service';

type Fila = Record<string, unknown>;

function fakeSupabase(tablas: Record<string, Fila[]>, rpc: () => Promise<unknown> = async () => ({ data: null, error: null })) {
  const chain = (rows: Fila[]) => {
    const c: Record<string, unknown> = {};
    for (const m of ['select', 'eq', 'in', 'order', 'limit']) c[m] = () => c;
    c['then'] = (ok: (v: unknown) => unknown) => Promise.resolve({ data: rows, error: null }).then(ok);
    return c;
  };
  return { client: { from: (t: string) => chain(tablas[t] ?? []), rpc: vi.fn(rpc) } };
}

function montar(sb: ReturnType<typeof fakeSupabase>) {
  TestBed.resetTestingModule();
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseService, useValue: sb },
      { provide: SignedUrlCache, useValue: { signed: async () => '' } },
    ],
  });
  return TestBed.inject(MensajeriaService);
}

describe('MensajeriaService · Mi agente (EK1)', () => {
  const yo = 'yo';
  const ayer = '2026-12-17T10:00:00Z';
  const hoy = '2026-12-18T10:00:00Z';

  it('fija «Mi agente» arriba aunque otra conversación sea más reciente y la nombra «Mi agente»', async () => {
    const svc = montar(fakeSupabase({
      conversacion_participantes: [
        { conversacion_id: 'c1', usuario_id: yo, last_read_at: ayer, last_delivered_at: null, conversacion: { id: 'c1', tipo: 'directa', nombre: null, creado_por: yo, created_at: ayer } },
        { conversacion_id: 'c2', usuario_id: yo, last_read_at: ayer, last_delivered_at: null, conversacion: { id: 'c2', tipo: 'agente', nombre: 'Mi agente', creado_por: yo, created_at: ayer } },
      ],
      mensajes: [{ id: 'm1', conversacion_id: 'c1', autor_id: 'otro', created_at: hoy, contenido: 'hola' }],
    }));
    const convs = await svc.getConversaciones(yo, new Map());
    expect(convs.map((c) => c.id)).toEqual(['c2', 'c1']);
    expect(convs[0].tituloMostrado).toBe('Mi agente');
  });

  it('un mensaje del agente (autor_id = yo, remitente_agente) cuenta como no leído; uno mío normal no', async () => {
    const svc = montar(fakeSupabase({
      conversacion_participantes: [
        { conversacion_id: 'c2', usuario_id: yo, last_read_at: ayer, last_delivered_at: null, conversacion: { id: 'c2', tipo: 'agente', nombre: 'Mi agente', creado_por: yo, created_at: ayer } },
      ],
      mensajes: [
        { id: 'a1', conversacion_id: 'c2', autor_id: yo, remitente_agente: true, created_at: hoy, contenido: 'Te falta la bitácora' },
        { id: 'a2', conversacion_id: 'c2', autor_id: yo, remitente_agente: false, created_at: hoy, contenido: 'ok' },
      ],
    }));
    const [c] = await svc.getConversaciones(yo, new Map());
    expect(c.noLeidos).toBe(1);
  });

  it('asegurarMiAgente devuelve el id y nunca lanza si la RPC falla', async () => {
    const ok = montar(fakeSupabase({}, async () => ({ data: 'conv-1', error: null })));
    expect(await ok.asegurarMiAgente()).toBe('conv-1');
    const mal = montar(fakeSupabase({}, async () => { throw new Error('boom'); }));
    expect(await mal.asegurarMiAgente()).toBeNull();
  });
});
