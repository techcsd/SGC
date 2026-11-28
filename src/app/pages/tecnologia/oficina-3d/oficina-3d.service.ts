import { Injectable, computed, inject, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AgentesService, AgenteClave } from '../../../../shared/services/agentes.service';
import { IngenieroService } from '../../../../shared/services/ingeniero.service';
import { EventoAgente } from './oficina-3d.reductor';

const MAX_EVENTOS = 300;
const DEBOUNCE_RECARGA_MS = 700;
const SONDEO_SIN_REALTIME_MS = 30_000;
const RECONEXION_MAX_MS = 30_000;

export type AccionAuditada = 'aprobar_zona_roja' | 'rechazar_zona_roja' | 'relanzar_tarea' | 'rechazar_tarea' | 'abrir_pr';

/**
 * EB-F8 — datos y acciones de la Oficina 3D. UN SOLO canal Realtime (rt-oficina-3d) para todos los agentes,
 * con reconexión con backoff y sondeo de respaldo mientras no hay canal. Reutiliza los servicios que ya
 * existen (AgentesService, IngenieroService) para catálogo, tareas, aprobaciones y config; solo añade lo propio:
 * eventos recientes, pausa por agente y rastro en auditoría. Todas las acciones exigen admin en el SERVIDOR.
 */
@Injectable({ providedIn: 'root' })
export class Oficina3dService {
  private supabase = inject(SupabaseService);
  private agentesSvc = inject(AgentesService);
  private ingeniero = inject(IngenieroService);

  private _eventos = signal<EventoAgente[]>([]);
  private _pausas = signal<Record<string, boolean>>({});
  private _conectado = signal(false);
  private _cargando = signal(true);
  private _error = signal<unknown>(null);

  eventos = this._eventos.asReadonly();
  pausas = this._pausas.asReadonly();
  conectado = this._conectado.asReadonly();
  cargando = this._cargando.asReadonly();
  error = this._error.asReadonly();

  agentes = this.agentesSvc.agentes;
  tareas = this.ingeniero.tareas;
  aprobaciones = this.agentesSvc.aprobacionesPendientes;
  hallazgosHoy = this.agentesSvc.hallazgosHoy;
  accionesHoy = this.agentesSvc.accionesHoy;
  informeHoy = this.agentesSvc.informeHoy;
  prodHoy = this.ingeniero.prodHoy;
  costoHoy = this.ingeniero.costoHoy;
  /** Interruptor global: sigue mandando sobre la pausa por agente. */
  pausaTotal = computed(() => this.ingeniero.config().agentes_pausa_total);

  claveDeAgenteId = computed(() => Object.fromEntries(this.agentes().map((a) => [a.id, a.clave])) as Record<string, AgenteClave>);

  private canal: RealtimeChannel | null = null;
  private detenido = true;
  private intentos = 0;
  private timerReconexion: ReturnType<typeof setTimeout> | null = null;
  private timerRecarga: ReturnType<typeof setTimeout> | null = null;
  private timerSondeo: ReturnType<typeof setInterval> | null = null;

  /** Carga todo y abre el canal. Idempotente. */
  async iniciar(): Promise<void> {
    this.detenido = false;
    this._cargando.set(true);
    this._error.set(null);
    try {
      await this.cargarTodo();
    } catch (e) {
      this._error.set(e);
    } finally {
      this._cargando.set(false);
    }
    this.suscribir();
    if (!this.timerSondeo) {
      this.timerSondeo = setInterval(() => {
        if (!this._conectado()) void this.cargarTodo().catch(() => undefined);
      }, SONDEO_SIN_REALTIME_MS);
    }
  }

  detener(): void {
    this.detenido = true;
    if (this.timerReconexion) clearTimeout(this.timerReconexion);
    if (this.timerRecarga) clearTimeout(this.timerRecarga);
    if (this.timerSondeo) clearInterval(this.timerSondeo);
    this.timerReconexion = this.timerRecarga = null;
    this.timerSondeo = null;
    this.cerrarCanal();
    this._conectado.set(false);
  }

  async cargarTodo(): Promise<void> {
    const [, , evRes, pausasRes] = await Promise.all([
      this.agentesSvc.cargar(),
      this.ingeniero.cargar().catch(() => undefined), // si la migración EA3 no está aplicada, la oficina sigue
      this.supabase.client.from('agente_eventos').select('*').order('creado_en', { ascending: false }).limit(MAX_EVENTOS),
      this.supabase.client.rpc('agentes_pausas_leer'),
    ]);
    if (evRes.error) throw new Error(evRes.error.message);
    this._eventos.set((evRes.data ?? []) as EventoAgente[]);
    this._pausas.set(pausasRes.error ? {} : ((pausasRes.data as Record<string, boolean> | null) ?? {}));
  }

  /** Recarga ligera (tareas, aprobaciones, pausas) tras un evento en vivo. */
  private async recargarLigero(): Promise<void> {
    const [, , pausasRes] = await Promise.all([
      this.agentesSvc.cargar(),
      this.ingeniero.cargar().catch(() => undefined),
      this.supabase.client.rpc('agentes_pausas_leer'),
    ]);
    if (!pausasRes.error) this._pausas.set((pausasRes.data as Record<string, boolean> | null) ?? {});
  }

  private suscribir(): void {
    if (this.canal || this.detenido) return;
    this.canal = this.supabase.client
      .channel('rt-oficina-3d')
      .on('postgres_changes', { event: 'INSERT', schema: 'sgc', table: 'agente_eventos' }, (payload) => this.alEvento(payload.new as EventoAgente))
      .subscribe((status) => {
        if (status === 'SUBSCRIBED') {
          const eraReconexion = this.intentos > 0;
          this.intentos = 0;
          this._conectado.set(true);
          // al volver, se ponen al día los eventos que se pudieron perder
          if (eraReconexion) void this.cargarTodo().catch(() => undefined);
        } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
          this._conectado.set(false);
          this.programarReconexion();
        }
      });
  }

  private cerrarCanal(): void {
    if (this.canal) void this.supabase.client.removeChannel(this.canal);
    this.canal = null;
  }

  private programarReconexion(): void {
    if (this.detenido || this.timerReconexion) return;
    const espera = Math.min(RECONEXION_MAX_MS, 2000 * 2 ** this.intentos);
    this.intentos++;
    this.timerReconexion = setTimeout(() => {
      this.timerReconexion = null;
      this.cerrarCanal();
      this.suscribir();
    }, espera);
  }

  private alEvento(ev: EventoAgente): void {
    if (!ev?.id) return;
    this._eventos.update((lista) => (lista.some((e) => e.id === ev.id) ? lista : [ev, ...lista].slice(0, MAX_EVENTOS)));
    // un evento suele significar tarea/aprobación/pausa distintas: recarga con debounce
    if (this.timerRecarga) clearTimeout(this.timerRecarga);
    this.timerRecarga = setTimeout(() => {
      this.timerRecarga = null;
      void this.recargarLigero().catch(() => undefined);
    }, DEBOUNCE_RECARGA_MS);
  }

  // ---------- acciones (el servidor exige admin; cada una deja rastro en auditoría) ----------

  async pausar(clave: string, pausado: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_pausar', { p_clave: clave, p_pausado: pausado });
    if (error) throw error;
    this._pausas.update((p) => ({ ...p, [clave]: pausado }));
  }

  async reintentarTarea(tareaId: string): Promise<void> {
    await this.ingeniero.accion(tareaId, 'relanzar');
    await this.registrar('relanzar_tarea', tareaId);
    await this.ingeniero.cargar();
  }

  async rechazarTarea(tareaId: string): Promise<void> {
    await this.ingeniero.accion(tareaId, 'rechazar');
    await this.registrar('rechazar_tarea', tareaId);
    await this.ingeniero.cargar();
  }

  /** Aprobar/rechazar donde hoy decide el guardián-humano. Aprobar NO sube nada a prod: sigue el flujo de la Regla 18. */
  async decidirAprobacion(aprobacionId: string, tareaId: string | null, decision: 'aprobada' | 'descartada'): Promise<void> {
    await this.agentesSvc.decidirAprobacion(aprobacionId, decision);
    if (decision === 'descartada' && tareaId) await this.ingeniero.accion(tareaId, 'rechazar');
    await this.registrar(decision === 'aprobada' ? 'aprobar_zona_roja' : 'rechazar_zona_roja', aprobacionId, { tarea_id: tareaId });
    await this.recargarLigero();
  }

  /** Abrir el PR también queda anotado (rastro de quién miró qué). No bloquea: si falla, el enlace igual se abre. */
  async anotarAperturaPr(ref: string, url: string): Promise<void> {
    await this.registrar('abrir_pr', ref, { url }).catch(() => undefined);
  }

  private async registrar(accion: AccionAuditada, ref: string, detalle: Record<string, unknown> = {}): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_oficina_registrar', { p_accion: accion, p_ref: ref, p_detalle: detalle });
    if (error) throw error;
  }
}
