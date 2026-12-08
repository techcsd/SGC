import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { comprimirImagen } from '../utils/comprimir-imagen.util';
import { invokeEdge } from '../utils/edge.util';
import { nombreSeguro } from '../utils/reporte-adjunto.util';
import { ReporteUsuario, ReporteEstado, ReporteTipo, ReporteIaResumen } from '../models/reporte-usuario.model';

// usuarios is joined twice (usuario_id, asignado_a) — must be disambiguated
// with !fkey_name or PostgREST rejects the embed as ambiguous.
const SELECT_QUERY =
  '*, usuario:usuarios!reportes_usuario_usuario_id_fkey(nombre, email), asignado:usuarios!reportes_usuario_asignado_a_fkey(nombre), fotos:reportes_usuario_fotos(*), adjuntos:reportes_usuario_adjuntos(*)';

@Injectable({ providedIn: 'root' })
export class ReportesUsuarioService {
  private supabase = inject(SupabaseService);

  /** DB6 — resume el reporte con IA (nota de ronda + prompt de hotfix). El resultado
   *  queda guardado con el reporte; `forzar` = «Volver a leer». Solo admin/Tecnología. */
  async resumir(reporteId: string, forzar = false): Promise<{ resumen: ReporteIaResumen; cacheado: boolean }> {
    const res = await invokeEdge<{ ok: boolean; resumen?: ReporteIaResumen; cacheado?: boolean; error?: string }>(
      this.supabase.client, 'resumir-reporte', { reporte_id: reporteId, forzar },
    );
    if (!res.ok || !res.resumen) throw new Error(res.error || 'No se pudo resumir el reporte.');
    return { resumen: res.resumen, cacheado: !!res.cacheado };
  }

  /** RLS scopes this: regular users see only their own reports. */
  async getMisReportes(): Promise<ReporteUsuario[]> {
    const { data, error } = await this.supabase.client
      .from('reportes_usuario')
      .select(SELECT_QUERY)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as ReporteUsuario[];
  }

  /** ED19 — un reporte propio, fresco (estado, respuesta del equipo, fotos y adjuntos). RLS: solo el autor (o admin). */
  async getReporte(id: string): Promise<ReporteUsuario> {
    const { data, error } = await this.supabase.client
      .from('reportes_usuario')
      .select(SELECT_QUERY)
      .eq('id', id)
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) throw new Error('No se encontró el reporte.');
    return data as unknown as ReporteUsuario;
  }

  /** EH7a — el autor corrige asunto/descripción mientras esté abierto y sin tomar (lo valida el servidor). */
  async editarMio(id: string, asunto: string, descripcion: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('reporte_usuario_editar', { p_id: id, p_asunto: asunto, p_descripcion: descripcion });
    if (error) throw new Error(error.message);
  }

  /** EH7a — admin/Tecnología: lo cierra enlazado al reporte original. */
  async marcarDuplicado(id: string, originalId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('reporte_usuario_marcar_duplicado', { p_id: id, p_original: originalId });
    if (error) throw new Error(error.message);
  }

  /** Admin-only in practice (RLS): every report, for the management view. */
  async getAll(): Promise<ReporteUsuario[]> {
    const { data, error } = await this.supabase.client
      .from('reportes_usuario')
      .select(SELECT_QUERY)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as ReporteUsuario[];
  }

  /** Signed URL for a report photo (private `reportes` bucket). */
  async getSignedUrl(path: string): Promise<string> {
    const { data, error } = await this.supabase.client.storage
      .from('reportes')
      .createSignedUrl(path, 3600);
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }

  /** DX10 — sube los documentos y los registra (el servidor re-valida tipo, tamaño y cupo). Devuelve los que fallaron. */
  private async subirDocumentos(usuarioId: string, reporteId: string, docs: File[]): Promise<string[]> {
    const fallidos: string[] = [];
    for (const file of docs) {
      try {
        const path = `${usuarioId}/${reporteId}/${crypto.randomUUID()}-${nombreSeguro(file.name)}`;
        const { error: upErr } = await this.supabase.client.storage.from('reportes').upload(path, file, { contentType: file.type || 'application/octet-stream' });
        if (upErr) throw new Error(upErr.message);
        const { error } = await this.supabase.client.rpc('agregar_adjunto_reporte', {
          p_reporte_id: reporteId, p_storage_path: path, p_nombre: file.name, p_mime: file.type || 'application/octet-stream', p_tamano: file.size,
        });
        if (error) throw new Error(error.message);
      } catch {
        fallidos.push(file.name);
      }
    }
    return fallidos;
  }

  /** DX10 — URL firmada que descarga con el NOMBRE ORIGINAL del archivo (no el de storage). */
  async getAdjuntoUrl(path: string, descargarComo: string): Promise<string> {
    const { data, error } = await this.supabase.client.storage.from('reportes').createSignedUrl(path, 3600, { download: descargarComo });
    if (error) throw new Error(error.message);
    return data.signedUrl;
  }

  async crear(
    payload: { usuario_id: string; tipo: ReporteTipo; asunto: string; descripcion: string },
    fotos: File[] = [],
    documentos: File[] = [],
  ): Promise<ReporteUsuario & { adjuntosFallidos?: string[] }> {
    const creado = await this.crearConFotos(payload, fotos);
    if (documentos.length === 0) return creado;
    const fallidos = await this.subirDocumentos(payload.usuario_id, creado.id, documentos);
    const { data } = await this.supabase.client.from('reportes_usuario').select(SELECT_QUERY).eq('id', creado.id).single();
    return { ...((data as unknown as ReporteUsuario) ?? creado), adjuntosFallidos: fallidos };
  }

  private async crearConFotos(
    payload: { usuario_id: string; tipo: ReporteTipo; asunto: string; descripcion: string },
    fotos: File[] = [],
  ): Promise<ReporteUsuario> {
    // Con fotos: mismo flujo que la app (crear_reporte_app inserta reporte + fotos
    // vía SECURITY DEFINER). Sin fotos: insert directo (RLS permite el propio).
    if (fotos.length > 0) {
      const id = crypto.randomUUID();
      const fotoPaths: { storage_path: string }[] = [];
      for (const file of fotos) {
        const comprimido = await comprimirImagen(file, 'evidencia');
        const path = `${payload.usuario_id}/${id}/${crypto.randomUUID()}.jpg`;
        const { error: upErr } = await this.supabase.client.storage.from('reportes').upload(path, comprimido);
        if (upErr) throw new Error(upErr.message);
        fotoPaths.push({ storage_path: path });
      }
      const { error: rpcErr } = await this.supabase.client.rpc('crear_reporte_app', {
        p_id: id,
        p_tipo: payload.tipo,
        p_asunto: payload.asunto,
        p_descripcion: payload.descripcion,
        p_fotos: fotoPaths,
      });
      if (rpcErr) throw new Error(rpcErr.message);
      const { data, error } = await this.supabase.client
        .from('reportes_usuario')
        .select(SELECT_QUERY)
        .eq('id', id)
        .single();
      if (error) throw new Error(error.message);
      return data as unknown as ReporteUsuario;
    }

    const { data, error } = await this.supabase.client
      .from('reportes_usuario')
      .insert(payload)
      .select(SELECT_QUERY)
      .single();

    if (error) throw new Error(error.message);
    return data as unknown as ReporteUsuario;
  }

  /** Marks a report as "being worked on" by the given admin. */
  async tomar(id: string, adminId: string): Promise<void> {
    const { error } = await this.supabase.client
      .from('reportes_usuario')
      .update({ estado: 'en_progreso', asignado_a: adminId, updated_at: new Date().toISOString() })
      .eq('id', id);

    if (error) throw new Error(error.message);
  }

  async actualizarEstado(
    id: string,
    payload: { estado: ReporteEstado; respuesta_admin?: string | null },
  ): Promise<void> {
    const isClosing = payload.estado === 'resuelto' || payload.estado === 'descartado';
    const { error } = await this.supabase.client
      .from('reportes_usuario')
      .update({
        estado: payload.estado,
        respuesta_admin: payload.respuesta_admin ?? null,
        updated_at: new Date().toISOString(),
        resuelto_en: isClosing ? new Date().toISOString() : null,
      })
      .eq('id', id);

    if (error) throw new Error(error.message);
  }
}
