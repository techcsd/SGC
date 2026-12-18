import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { BovedaEntrada, BovedaAccesoFila, BovedaAccesosContadores, BovedaAccesosFiltro, BovedaTipo } from '../models/boveda.model';

export interface BovedaRevelado {
  valor: string;
  visible_segundos: number;
}

/** CZ3/CZ9 — cliente de la edge `boveda`. Nunca persiste el valor en claro más
 *  allá de la memoria del componente que lo pidió (el que lo oculta a los 30 s). */
@Injectable({ providedIn: 'root' })
export class BovedaService {
  private supabase = inject(SupabaseService);

  private async invocar<T = unknown>(accion: string, payload: Record<string, unknown> = {}): Promise<T> {
    const { data, error } = await this.supabase.client.functions.invoke('boveda', { body: { accion, ...payload } });
    if (error) {
      // supabase-js entrega el Response en `context`: el motivo en palabras simples viene en su JSON ({ ok:false, error }).
      const ctx = (error as { context?: Response }).context;
      try {
        const parsed = await ctx?.clone().json();
        if (parsed && typeof parsed === 'object' && 'error' in parsed) throw new Error(String((parsed as { error: unknown }).error));
      } catch (e) {
        if (e instanceof Error && e.message && !/JSON|Unexpected|body/i.test(e.message)) throw e;
      }
      throw new Error(error.message);
    }
    const d = data as { ok: boolean; error?: string };
    if (!d.ok) throw new Error(d.error ?? 'No se pudo completar la operación.');
    return data as T;
  }

  // ── Metadata (lista/detalle, sin pasar por la edge — no es secreta) ───────
  async listar(): Promise<BovedaEntrada[]> {
    const { data, error } = await this.supabase.client
      .from('boveda_entradas')
      .select('id, tipo, nombre, sitio_url, usuario_texto, responsable_id, responsable:usuarios!boveda_entradas_responsable_id_fkey(nombre), archivo_path, archivo_nombre, archivo_mime, etiquetas, rotar_cada_dias, ultima_rotacion, notas, creado_por, created_at, updated_at')
      .order('updated_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []).map((e: Record<string, unknown>) => ({
      ...e,
      responsable_nombre: (e['responsable'] as { nombre: string } | null)?.nombre ?? null,
    })) as unknown as BovedaEntrada[];
  }

  /** EJ3 — registro paginado con nombres (RPC solo-admin). */
  async accesosPagina(f: BovedaAccesosFiltro = {}): Promise<BovedaAccesoFila[]> {
    const { data, error } = await this.supabase.client.rpc('boveda_accesos_listar', {
      p_desde: f.desde ?? null, p_hasta: f.hasta ?? null, p_accion: f.accion ?? null, p_usuario: f.usuario ?? null,
      p_entrada: f.entrada ?? null, p_buscar: f.buscar ?? null, p_limit: f.limit ?? 50, p_offset: f.offset ?? 0,
    });
    if (error) throw new Error(error.message);
    return ((data ?? []) as Array<BovedaAccesoFila & { total: number | string }>).map((r) => ({ ...r, total: Number(r.total) }));
  }

  async accesosContadores(): Promise<BovedaAccesosContadores> {
    const { data, error } = await this.supabase.client.rpc('boveda_accesos_contadores');
    if (error) throw new Error(error.message);
    const r = ((data ?? [])[0] ?? {}) as Record<string, number | string>;
    return { aperturas_7d: Number(r['aperturas_7d'] ?? 0), reveladas_7d: Number(r['reveladas_7d'] ?? 0), fallos_7d: Number(r['fallos_7d'] ?? 0), bloqueos_7d: Number(r['bloqueos_7d'] ?? 0) };
  }

  async sesionVigenteHasta(): Promise<Date | null> {
    const { data, error } = await this.supabase.client.rpc('boveda_sesion_vigente');
    if (error || !data) return null;
    return new Date(data as string);
  }

  // ── Edge (reautenticación + cifrado) ───────────────────────────────────────
  async abrirSesion(password: string): Promise<{ expira_at: string }> {
    return this.invocar('sesion_abrir', { password });
  }

  async crear(payload: {
    tipo: BovedaTipo; nombre: string; sitio_url?: string | null; usuario_texto?: string | null;
    responsable_id?: string | null;
    valor?: string | null; etiquetas?: string[]; rotar_cada_dias?: number | null; notas?: string | null;
  }): Promise<{ id: string }> {
    return this.invocar('crear', payload);
  }

  async editar(entradaId: string, payload: {
    nombre?: string; sitio_url?: string | null; usuario_texto?: string | null; responsable_id?: string | null; valor?: string | null;
    etiquetas?: string[]; rotar_cada_dias?: number | null; ultima_rotacion?: string | null; notas?: string | null;
  }): Promise<void> {
    await this.invocar('editar', { entrada_id: entradaId, ...payload });
  }

  async eliminar(entradaId: string): Promise<void> {
    await this.invocar('eliminar', { entrada_id: entradaId });
  }

  async revelar(entradaId: string): Promise<BovedaRevelado> {
    return this.invocar('revelar', { entrada_id: entradaId });
  }
  async mostrarSemilla(entradaId: string): Promise<BovedaRevelado> {
    return this.invocar('mostrar_semilla', { entrada_id: entradaId });
  }
  async codigo2fa(entradaId: string): Promise<{ codigo: string; segundos_restantes: number }> {
    return this.invocar('codigo_2fa', { entrada_id: entradaId });
  }
  async registrarCopia(entradaId: string): Promise<void> {
    await this.invocar('copiar_evento', { entrada_id: entradaId });
  }

  async subirArchivo(payload: { nombre: string; archivo_nombre: string; mime: string; contenido_base64: string; etiquetas?: string[]; notas?: string | null }): Promise<{ id: string }> {
    return this.invocar('archivo_subir', payload);
  }
  async descargarArchivo(entradaId: string): Promise<{ contenido_base64: string; archivo_nombre: string; visible_segundos: number }> {
    return this.invocar('archivo_descargar', { entrada_id: entradaId });
  }
}
