import { Injectable, inject, signal, computed } from '@angular/core';
import { RealtimeChannel } from '@supabase/supabase-js';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { ToastService } from './toast.service';

/** A single row from sgc.notificaciones (per-user, RLS-scoped inbox item). */
export interface Notif {
  id: string;
  tipo: string;
  titulo: string;
  mensaje: string | null;
  ruta: string | null;
  leida: boolean;
  created_at: string;
  /** EM17 — a qué elemento se refiere el aviso (para abrir el punto exacto). */
  referencia_id?: string | null;
  referencia_tipo?: string | null;
}

/** EM17 — parámetro de URL con el que cada pantalla destino abre el elemento al llegar. */
const PARAM_POR_REFERENCIA: Record<string, string> = { requisicion: 'req', echada: 'echada', reporte: 'id' };

/**
 * EM17 — un aviso nunca debe llevar solo al módulo: si la ruta no trae el elemento y el aviso sabe a cuál se refiere,
 * se agrega (`?req=<id>`, `?echada=<id>`). Si la ruta ya trae query, se respeta tal cual.
 */
export function rutaDeNotificacion(n: Pick<Notif, 'ruta' | 'referencia_id' | 'referencia_tipo'>): string | null {
  if (!n.ruta) return null;
  if (n.ruta.includes('?') || !n.referencia_id || !n.referencia_tipo) return n.ruta;
  const param = PARAM_POR_REFERENCIA[n.referencia_tipo];
  return param ? `${n.ruta}?${param}=${encodeURIComponent(n.referencia_id)}` : n.ruta;
}

/** Notification Center — the header bell's inbox. This is a SEPARATE concern
 *  from NotificacionesService (which drives the nav red-dot pending counts).
 *  Here we hold the user's recent personal notifications (sgc.notificaciones),
 *  expose an unread count, and keep the list live via realtime INSERTs. */
@Injectable({ providedIn: 'root' })
export class NotificacionesCentroService {
  private supabase = inject(SupabaseService);
  private toast = inject(ToastService);

  private _items = signal<Notif[]>([]);
  items = this._items.asReadonly();

  /** Unread count, derived from the loaded items. */
  noLeidas = computed(() => this._items().filter((n) => !n.leida).length);

  private channel: RealtimeChannel | null = null;

  // AT23 — tipos de aviso que el usuario silenció: se ocultan de la bandeja Y del
  // badge, SOLO para él (no cambia a quién le llega el evento). Cache en memoria.
  private _silenciados = signal<Set<string>>(new Set());
  private prefsCargadas = false;

  /** AT23 — carga (una vez) los tipos silenciados del usuario. Best-effort. */
  private async asegurarPrefs(): Promise<Set<string>> {
    if (this.prefsCargadas) return this._silenciados();
    try {
      const { data } = await this.supabase.client.rpc('mis_notif_prefs');
      const s = new Set<string>();
      for (const r of (data as { tipo: string; silenciado: boolean }[]) ?? []) {
        if (r.silenciado) s.add(r.tipo);
      }
      this._silenciados.set(s);
    } catch {
      /* best-effort: sin prefs, no se silencia nada */
    }
    this.prefsCargadas = true;
    return this._silenciados();
  }

  /** AT23 — todas las preferencias del usuario (para la pantalla de Ajustes). */
  async misNotifPrefs(): Promise<{ tipo: string; silenciado: boolean }[]> {
    const { data, error } = await this.supabase.client.rpc('mis_notif_prefs');
    if (error) throw new Error(error.message);
    return (data as { tipo: string; silenciado: boolean }[]) ?? [];
  }

  /** BK1 — tipos informativos que el usuario puede silenciar (del catálogo tabla
   *  notif_tipo, no de una lista hardcodeada). Las operativas se excluyen. */
  async catalogoInformativas(): Promise<{ tipo: string; etiqueta: string; descripcion: string | null }[]> {
    const { data, error } = await this.supabase.client
      .from('notif_tipo')
      .select('tipo, etiqueta, descripcion, es_operativa, activo, orden')
      .eq('activo', true)
      .eq('es_operativa', false)
      .order('orden');
    if (error) throw new Error(error.message);
    return (data ?? []) as { tipo: string; etiqueta: string; descripcion: string | null }[];
  }

  /** BT6 — alarmas operativas con su estado por usuario: `silenciable` = el usuario puede
   *  apagarla (admin/gerencia/lista); `activa` = notif_permitida hoy. */
  async notifOperativas(): Promise<
    { tipo: string; etiqueta: string; descripcion: string | null; silenciable: boolean; activa: boolean; silenciada_por_admin?: boolean }[]
  > {
    const { data, error } = await this.supabase.client.rpc('mis_notif_operativas');
    if (error) throw new Error(error.message);
    return (data as { tipo: string; etiqueta: string; descripcion: string | null; silenciable: boolean; activa: boolean; silenciada_por_admin?: boolean }[]) ?? [];
  }

  /** AT23 — silencia/reactiva un tipo; actualiza la cache y re-filtra la bandeja. */
  async setNotifPref(tipo: string, silenciado: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_notif_pref', {
      p_tipo: tipo,
      p_silenciado: silenciado,
    });
    if (error) throw new Error(error.message);
    this._silenciados.update((s) => {
      const next = new Set(s);
      if (silenciado) next.add(tipo);
      else next.delete(tipo);
      return next;
    });
    this.prefsCargadas = true;
    await this.cargar(); // re-filtra la bandeja + badge con la nueva preferencia
  }

  /** CK10 — manda un push de prueba al propio usuario (ignora la matriz de silencios).
   *  Devuelve cuántos dispositivos activos tiene; el resultado real se lee después. */
  async probarNotificacion(): Promise<{ dispositivos: number }> {
    const { data, error } = await this.supabase.client.rpc('probar_notificacion');
    if (error) throw new Error(error.message);
    return (data ?? { dispositivos: 0 }) as { dispositivos: number };
  }

  /** CK10 — últimas entregas del propio usuario (para ver el resultado de la prueba). */
  async misEntregas(limite = 5): Promise<{ estado: string; motivo: string | null; titulo: string | null; created_at: string }[]> {
    const { data, error } = await this.supabase.client.rpc('mis_notif_entregas', { p_limite: limite });
    if (error) return [];
    return (data ?? []) as { estado: string; motivo: string | null; titulo: string | null; created_at: string }[];
  }

  /** Loads the 30 most recent notifications for the current user. RLS scopes
   *  the result to usuario_id = auth.uid(), so no explicit filter is needed.
   *  AT23 — oculta los tipos que el usuario silenció. */
  async cargar(): Promise<void> {
    const silenciados = await this.asegurarPrefs();
    const { data, error } = await this.supabase.client
      .from('notificaciones')
      .select('id, tipo, titulo, mensaje, ruta, leida, created_at, referencia_id, referencia_tipo')
      .order('created_at', { ascending: false })
      .limit(30);

    if (error) {
      console.error('NotificacionesCentroService.cargar error:', error.message);
      return;
    }
    this._items.set(((data as Notif[]) ?? []).filter((n) => !silenciados.has(n.tipo)));
  }

  /** Marks one notification as read (optimistic local update + DB write). */
  async marcarLeida(id: string): Promise<void> {
    const target = this._items().find((n) => n.id === id);
    if (!target || target.leida) return;

    this._items.update((list) => list.map((n) => (n.id === id ? { ...n, leida: true } : n)));

    const { error } = await this.supabase.client
      .from('notificaciones')
      .update({ leida: true })
      .eq('id', id);

    if (error) {
      console.error('NotificacionesCentroService.marcarLeida error:', error.message);
      // Roll back the optimistic change on failure.
      this._items.update((list) => list.map((n) => (n.id === id ? { ...n, leida: false } : n)));
    }
  }

  /** Marks every currently-unread notification as read. */
  async marcarTodasLeidas(): Promise<void> {
    const unreadIds = this._items().filter((n) => !n.leida).map((n) => n.id);
    if (unreadIds.length === 0) return;

    this._items.update((list) => list.map((n) => ({ ...n, leida: true })));

    const { error } = await this.supabase.client
      .from('notificaciones')
      .update({ leida: true })
      .in('id', unreadIds);

    if (error) {
      console.error('NotificacionesCentroService.marcarTodasLeidas error:', error.message);
      await this.cargar();
    }
  }

  /** Subscribes (once) to realtime INSERTs on sgc.notificaciones for this user.
   *  Realtime respects RLS, so only rows the user can SELECT arrive here. Each
   *  new row is prepended to the list and surfaced as a toast. */
  escuchar(userId: string): void {
    if (this.channel || !userId) return;

    this.channel = this.supabase.client
      .channel('rt-notif-centro')
      .on(
        'postgres_changes',
        { event: 'INSERT', schema: 'sgc', table: 'notificaciones', filter: `usuario_id=eq.${userId}` },
        (p) => {
          const n = p.new as Notif;
          // AT23 — un tipo silenciado no entra a la bandeja ni dispara toast.
          if (this._silenciados().has(n.tipo)) return;
          this._items.update((list) => [n, ...list].slice(0, 30));
          this.toast.info(n.titulo, n.mensaje ?? undefined, n.ruta ?? undefined);
        },
      )
      .subscribe();
  }

  stop(): void {
    if (this.channel) {
      void this.supabase.client.removeChannel(this.channel);
      this.channel = null;
    }
    this._items.set([]);
  }
}
