import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** AT23 — parámetro de notificación editable (CSV de roles). */
export interface NotifParam {
  clave: string;
  etiqueta: string;
  descripcion: string;
  valor: string; // CSV de códigos de rol
}

/** AT23 — matriz de notificaciones administrable (quién recibe qué, por rol). */
@Injectable({ providedIn: 'root' })
export class NotifMatrizService {
  private supabase = inject(SupabaseService);

  async config(): Promise<NotifParam[]> {
    const { data, error } = await this.supabase.client.rpc('notif_config');
    if (error) throw new Error(error.message);
    return (data ?? []) as NotifParam[];
  }

  async setParam(clave: string, valor: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_notif_param', { p_clave: clave, p_valor: valor });
    if (error) throw new Error(error.message);
  }

  /** BF4 — traza de entregas recientes (diagnóstico "no me llegó"). */
  async entregasRecientes(limite = 100): Promise<NotifEntrega[]> {
    const { data, error } = await this.supabase.client.rpc('notif_entregas_recientes', { p_limite: limite });
    if (error) throw new Error(error.message);
    return (data ?? []) as NotifEntrega[];
  }

  /** BK1 — tipos con sus canales (in_app/push/email) y activo, para editarlos. */
  async tiposFull(): Promise<NotifTipoFull[]> {
    const { data, error } = await this.supabase.client
      .from('notif_tipo')
      .select('tipo, etiqueta, es_operativa, canales, activo, orden, silenciable_por, silenciable_por_roles')
      .eq('activo', true)
      .order('orden');
    if (error) throw new Error(error.message);
    return (data ?? []) as NotifTipoFull[];
  }

  /** BT6 — quién puede silenciar un tipo operativo (roles + usuarios). Admin only. */
  async setTipoSilenciable(tipo: string, roles: string[], usuarios: string[]): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_notif_tipo_silenciable', {
      p_tipo: tipo, p_roles: roles, p_usuarios: usuarios,
    });
    if (error) throw new Error(error.message);
  }

  /** BK1 — set de los canales (in_app/push/email) de un tipo. */
  async setTipoCanales(tipo: string, canales: string[], activo: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_notif_tipo_canales', {
      p_tipo: tipo, p_canales: canales, p_activo: activo,
    });
    if (error) throw new Error(error.message);
  }

  /** BF4 — reglas de admin (deshabilitar un tipo por rol/global). */
  async reglas(): Promise<NotifRegla[]> {
    const { data, error } = await this.supabase.client.rpc('notif_reglas');
    if (error) throw new Error(error.message);
    return (data ?? []) as NotifRegla[];
  }

  /** BF4/BK1 — habilita/deshabilita un tipo. rol vacío + usuario null = global;
   *  usuario != null = regla por usuario (precedencia usuario > rol > global). */
  async setRegla(tipo: string, rol: string | null, habilitado: boolean, usuarioId: string | null = null): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_notif_regla', {
      p_tipo: tipo, p_rol: rol, p_habilitado: habilitado, p_usuario_id: usuarioId,
    });
    if (error) throw new Error(error.message);
  }

  /** CA1 — a qué usuarios les silenció el ADMIN este tipo (columna "Silenciada para"). */
  async silenciadaPara(tipo: string): Promise<{ id: string; nombre: string }[]> {
    const { data, error } = await this.supabase.client.rpc('notif_silenciada_para', { p_tipo: tipo });
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; nombre: string }[];
  }

  /** CA1 — el admin activa/silencia la notificación de OTRO usuario (Silenciada para). */
  async setNotifPrefDe(usuarioId: string, tipo: string, activa: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_notif_pref_de', {
      p_usuario: usuarioId, p_tipo: tipo, p_activa: activa,
    });
    if (error) throw new Error(error.message);
  }

  /** BK1 — directorio de usuarios para el buscador del panel (id + nombre). */
  async usuariosDirectorio(): Promise<{ id: string; nombre: string }[]> {
    const { data, error } = await this.supabase.client.rpc('directorio_usuarios');
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; nombre: string }[];
  }
}

/** BF4 — un tipo de aviso del catálogo. */
export interface NotifTipoCat { tipo: string; etiqueta: string; es_operativa: boolean; }
/** BK1 — un tipo con sus canales editables. */
export interface NotifTipoFull { tipo: string; etiqueta: string; es_operativa: boolean; canales: string[]; activo: boolean; orden: number; silenciable_por: string[] | null; silenciable_por_roles: string[] | null; }
/** BF4/BK1 — una regla de admin (global, por rol o por usuario). */
export interface NotifRegla {
  tipo: string;
  rol: string | null;
  usuario_id: string | null;
  usuario_nombre: string | null;
  habilitado: boolean;
  updated_at: string;
}

/** BF4 — una fila de la traza de entrega de notificaciones. */
export interface NotifEntrega {
  canal: string;
  usuario_id: string | null;
  usuario_nombre: string | null;
  tipo: string | null;
  titulo: string | null;
  destino: string | null;
  estado: 'enviada' | 'entregada' | 'fallida' | 'omitida' | 'en_espera';
  motivo: string | null;
  created_at: string;
}
