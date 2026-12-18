import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { invokeEdge } from '../utils/edge.util';
import { CalendarioEstadoModel, CalendarioEventoModel } from '../models/calendario.model';

/** Datos del espejo que la RPC no devuelve: el id REAL de Google (la RPC expone `g:<uuid del espejo>`). */
export interface DetalleGoogleEspejo { id: string; google_id: string; organizador: string | null; participantes: number }

/** EK2 — Calendario unificado: lee del ESPEJO local (Google ya sincronizado + SGC + agente),
 *  nunca de Google en vivo. La sincronización la corre el servidor; «Sincronizar ahora»
 *  solo la adelanta. */
@Injectable({ providedIn: 'root' })
export class CalendarioService {
  private supabase = inject(SupabaseService);

  /** Estado de la conexión con Google del usuario. */
  async miEstado(): Promise<CalendarioEstadoModel> {
    const { data, error } = await this.supabase.client.rpc('calendario_mi_estado');
    if (error) throw new Error(error.message);
    return data as CalendarioEstadoModel;
  }

  /** Eventos de las 3 capas en [desde, hasta). */
  async misEventos(desde: string, hasta: string): Promise<CalendarioEventoModel[]> {
    const { data, error } = await this.supabase.client.rpc('calendario_mis_eventos', { p_desde: desde, p_hasta: hasta });
    if (error) throw new Error(error.message);
    return (data ?? []) as CalendarioEventoModel[];
  }

  /** Adelanta la sincronización de Google (JWT del usuario). Lanza `Error` con mensaje humano. */
  async sincronizarAhora(): Promise<void> {
    await invokeEdge(this.supabase.client, 'calendario-sync', { modo: 'ahora' });
  }

  /** Id real de Google + organizador + nº de asistentes de eventos del espejo (por `ref_id` de la RPC).
   *  RLS: solo el dueño lee `calendario_eventos`. */
  async detallesGoogle(refIds: string[]): Promise<Map<string, DetalleGoogleEspejo>> {
    const out = new Map<string, DetalleGoogleEspejo>();
    if (!refIds.length) return out;
    const { data, error } = await this.supabase.client
      .from('calendario_eventos').select('id, google_id, organizador, asistentes').in('id', refIds);
    if (error) throw new Error(error.message);
    for (const r of (data ?? []) as { id: string; google_id: string; organizador: string | null; asistentes: unknown }[]) {
      out.set(r.id, { id: r.id, google_id: r.google_id, organizador: r.organizador, participantes: Array.isArray(r.asistentes) ? r.asistentes.length : 0 });
    }
    return out;
  }
}
