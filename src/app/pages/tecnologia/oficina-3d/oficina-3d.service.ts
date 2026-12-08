import { Injectable, computed, inject, signal } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../../../core/services/supabase.service';
import { AgentesService, AgenteClave } from '../../../../shared/services/agentes.service';
import { IngenieroService } from '../../../../shared/services/ingeniero.service';
import { EventoAgente, HallazgoMin } from './oficina-3d.reductor';
import { AmbitoOficina, ESCRITORIOS_POR_AMBITO } from './oficina-3d.theme';

const MAX_EVENTOS = 300;
const DEBOUNCE_RECARGA_MS = 700;
const SONDEO_SIN_REALTIME_MS = 30_000;
const RECONEXION_MAX_MS = 30_000;

export type AccionAuditada =
  | 'aprobar_zona_roja' | 'rechazar_zona_roja' | 'relanzar_tarea' | 'rechazar_tarea' | 'abrir_pr'
  // ED F9 — acciones de las oficinas de ámbito (Raykler)
  | 'ejecutar_ahora' | 'ver_hallazgo' | 'confirmar_borrador';

/** Hallazgo abierto de un agente de ámbito. */
export interface HallazgoAbierto extends HallazgoMin {
  id: string;
  titulo: string;
  detalle: string | null;
  ruta: string | null;
  /** EG9 — tabla/fuente que originó el hallazgo (agrupa el Resumen del día). */
  origen?: string | null;
}

/** Un borrador preparado (Claude/Compa) que la persona confirma con un clic en /borrador/:id. */
export interface BorradorPendiente {
  id: string;
  tool: string;
  resumen: string | null;
  creado_en: string;
}

/** Informe diario de un ámbito (sgc.agente_informes_ambito). */
export interface InformeAmbito {
  fecha: string;
  contenido_md: string;
}

const CANAL_POR_AMBITO: Record<AmbitoOficina, string> = {
  sistema: 'rt-oficina-3d',
  flota: 'rt-oficina-flota',
  inventario: 'rt-oficina-inventario',
};

/**
 * EB-F8 — datos y acciones de la Oficina 3D. UN SOLO canal Realtime (rt-oficina-3d) para todos los agentes,
 * con reconexión con backoff y sondeo de respaldo mientras no hay canal. Reutiliza los servicios que ya
 * existen (AgentesService, IngenieroService) para catálogo, tareas, aprobaciones y config; solo añade lo propio:
 * eventos recientes, pausa por agente y rastro en auditoría. Todas las acciones exigen admin en el SERVIDOR.
 *
 * ED F9 — parametrizado por ámbito (sistema | flota | inventario): un canal por oficina (rt-oficina-flota,
 * rt-oficina-inventario), sin cargar nada del Ingeniero fuera de «sistema»; en los ámbitos de Raykler se suman
 * los hallazgos abiertos, el informe del día y los borradores pendientes de confirmar.
 */
/** EH5 — estado del chip: gris mientras conecta, verde en vivo, ámbar si el canal en vivo no se logró (sondeo cada 30 s). */
export type EstadoConexion = 'conectando' | 'en_vivo' | 'sondeo';
export function estadoDeConexion(conectado: boolean, primerIntento: boolean): EstadoConexion {
  return conectado ? 'en_vivo' : primerIntento ? 'conectando' : 'sondeo';
}

@Injectable({ providedIn: 'root' })
export class Oficina3dService {
  private supabase = inject(SupabaseService);
  private agentesSvc = inject(AgentesService);
  private ingeniero = inject(IngenieroService);

  private _eventos = signal<EventoAgente[]>([]);
  private _pausas = signal<Record<string, boolean>>({});
  private _conectado = signal(false);
  /** EH5 — true hasta que el canal falla por primera vez: «Conectando…» no es «sin conexión». */
  private _primerIntento = signal(true);
  private _cargando = signal(true);
  private _error = signal<unknown>(null);
  private _ambito = signal<AmbitoOficina>('sistema');
  private _hallazgosAbiertos = signal<HallazgoAbierto[]>([]);
  private _informeAmbito = signal<InformeAmbito | null>(null);
  private _borradores = signal<BorradorPendiente[]>([]);

  eventos = this._eventos.asReadonly();
  pausas = this._pausas.asReadonly();
  conectado = this._conectado.asReadonly();
  estadoConexion = computed<EstadoConexion>(() => estadoDeConexion(this._conectado(), this._primerIntento()));
  cargando = this._cargando.asReadonly();
  error = this._error.asReadonly();
  ambito = this._ambito.asReadonly();
  hallazgosAbiertos = this._hallazgosAbiertos.asReadonly();
  informeAmbito = this._informeAmbito.asReadonly();
  borradores = this._borradores.asReadonly();
  /** Agentes (claves) que pertenecen a la oficina actual. */
  clavesAmbito = computed(() => new Set(ESCRITORIOS_POR_AMBITO[this._ambito()].map((d) => d.agente as string)));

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
  async iniciar(ambito: AmbitoOficina = 'sistema'): Promise<void> {
    if (this._ambito() !== ambito) {
      this.cerrarCanal();
      this._ambito.set(ambito);
    }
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

  /** EG10 — «Reintentar»: cierra el canal caído y vuelve a abrirlo ya (sin esperar el siguiente intento automático). */
  reintentarConexion(): void {
    if (this.timerReconexion) { clearTimeout(this.timerReconexion); this.timerReconexion = null; }
    this.cerrarCanal();
    this.intentos = 0;
    this.suscribir();
    void this.cargarTodo().catch(() => undefined);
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
    const esSistema = this._ambito() === 'sistema';
    const [, , evRes, pausasRes] = await Promise.all([
      this.agentesSvc.cargar(),
      // si la migración EA3 no está aplicada (o no es la oficina de Tecnología), la oficina sigue
      esSistema ? this.ingeniero.cargar().catch(() => undefined) : Promise.resolve(undefined),
      this.supabase.client.from('agente_eventos').select('*').order('creado_en', { ascending: false }).limit(MAX_EVENTOS),
      this.supabase.client.rpc('agentes_pausas_leer'),
    ]);
    if (evRes.error) throw new Error(evRes.error.message);
    this._eventos.set((evRes.data ?? []) as EventoAgente[]);
    this._pausas.set(pausasRes.error ? {} : ((pausasRes.data as Record<string, boolean> | null) ?? {}));
    if (!esSistema) await this.cargarAmbito().catch(() => undefined);
  }

  /** ED F9 — hallazgos abiertos, informe del día y borradores pendientes de la oficina de un ámbito. */
  private async cargarAmbito(): Promise<void> {
    const claves = [...this.clavesAmbito()];
    const ids = this.agentes().filter((a) => claves.includes(a.clave)).map((a) => a.id);
    const ambito = this._ambito();
    const { data: u } = await this.supabase.client.auth.getUser();
    const [hallRes, infRes, borRes] = await Promise.all([
      ids.length
        ? this.supabase.client
            .from('agente_hallazgos')
            .select('id, agente_id, severidad, titulo, detalle, estado, ruta, origen, creado_en')
            .in('agente_id', ids)
            .in('estado', ['abierto', 'en_progreso'])
            .order('creado_en', { ascending: false })
            .limit(200)
        : Promise.resolve({ data: [] as HallazgoAbierto[] }),
      this.supabase.client
        .from('agente_informes_ambito')
        .select('fecha, contenido_md')
        .eq('ambito', ambito)
        .order('fecha', { ascending: false })
        .limit(1)
        .maybeSingle(),
      u.user?.id
        ? this.supabase.client
            .from('claude_borradores')
            .select('id, tool, resumen, creado_en')
            .eq('usuario_id', u.user.id)
            .eq('estado', 'pendiente')
            .order('creado_en', { ascending: false })
            .limit(20)
        : Promise.resolve({ data: [] as BorradorPendiente[] }),
    ]);
    this._hallazgosAbiertos.set((hallRes.data ?? []) as HallazgoAbierto[]);
    this._informeAmbito.set((infRes.data as InformeAmbito | null) ?? null);
    this._borradores.set((borRes.data ?? []) as BorradorPendiente[]);
  }

  /** Recarga ligera (tareas, aprobaciones, pausas) tras un evento en vivo. */
  private async recargarLigero(): Promise<void> {
    const esSistema = this._ambito() === 'sistema';
    const [, , pausasRes] = await Promise.all([
      this.agentesSvc.cargar(),
      esSistema ? this.ingeniero.cargar().catch(() => undefined) : Promise.resolve(undefined),
      this.supabase.client.rpc('agentes_pausas_leer'),
    ]);
    if (!pausasRes.error) this._pausas.set((pausasRes.data as Record<string, boolean> | null) ?? {});
    if (!esSistema) await this.cargarAmbito().catch(() => undefined);
  }

  private suscribir(): void {
    if (this.canal || this.detenido) return;
    this.canal = this.supabase.client
      .channel(CANAL_POR_AMBITO[this._ambito()])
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
          this._primerIntento.set(false);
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

  /** ED F9 — «Ejecutar ahora» de un agente de ámbito (sesión real; la edge exige el rol del ámbito o admin). */
  async ejecutarAhora(clave: AgenteClave): Promise<void> {
    await this.agentesSvc.ejecutarAhora(clave);
    await this.registrar('ejecutar_ahora', clave).catch(() => undefined);
    await this.cargarTodo();
  }

  /** ED F9 — rastro de que se abrió un hallazgo / borrador (no bloquea la navegación). */
  async anotarVista(accion: 'ver_hallazgo' | 'confirmar_borrador', ref: string): Promise<void> {
    await this.registrar(accion, ref).catch(() => undefined);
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
