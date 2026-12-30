import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { invokeEdge } from '../utils/edge.util';
import { CalendarioService, DetalleGoogleEspejo } from './calendario.service';
import { CalendarioEstadoModel, CalendarioEventoModel } from '../models/calendario.model';

/** CP8 — tipo de reunión configurable (con agenda por defecto). */
export interface ReunionTipo {
  id: string;
  codigo: string;
  nombre: string;
  color: string;
  agenda_default: string[];
  activo: boolean;
  orden: number;
}

export type ReunionModalidad = 'presencial' | 'meet' | 'mixta';
export type ReunionEstado = 'programada' | 'en_curso' | 'acta_borrador' | 'acta_aprobada' | 'cancelada';
export type ReunionFiltro = 'proximas' | 'acta_pendiente' | 'pasadas' | 'mias';
/** CT1 — estado real de la sincronización con Google Calendar (lo escribe la edge en cada intento). */
export type CalendarSyncEstado = 'no_conectado' | 'sincronizado' | 'error' | 'pendiente';

/** CS10 — un evento del calendario de Google propio (solo lectura). */
export interface EventoGoogle {
  id: string;
  titulo: string;
  inicio: string | null;
  fin: string | null;
  lugar: string | null;
  enlace_meet: string | null;
  organizador: string | null;
  participantes: number | null;
  privado: boolean;
}
export interface MiCalendarioGoogle {
  conectado: boolean;
  motivo?: 'no_configurado' | 'sin_cuenta_google' | 'error_google';
  mensaje?: string;
  eventos?: EventoGoogle[];
  actualizado_en?: string;
}

/** EK2 — un evento del ESPEJO de Google (capa google de `calendario_mis_eventos`) con la forma que ya
 *  usa «Mi calendario de Google». El id de la RPC (`g:<uuid>`) NO es el de Google: «Llevar al SGC» necesita
 *  el `google_id` real, que viene de `detalle` (CalendarioService.detallesGoogle). */
export function eventoGoogleDesdeEspejo(ev: CalendarioEventoModel, detalle: DetalleGoogleEspejo): EventoGoogle {
  return {
    id: detalle.google_id,
    titulo: ev.titulo,
    inicio: ev.inicio,
    fin: ev.fin,
    lugar: ev.privado ? null : ev.lugar,
    enlace_meet: ev.privado ? null : ev.enlace,
    organizador: ev.privado ? null : detalle.organizador,
    participantes: ev.privado ? null : detalle.participantes,
    privado: ev.privado,
  };
}

/** EK2 — aviso amable (nunca técnico) cuando el espejo no está `conectado`. */
export function mensajeEstadoCalendario(e: CalendarioEstadoModel): string {
  switch (e.estado) {
    case 'no_empresa': return 'Tu cuenta no es del dominio de la empresa, así que no hay calendario de Google que mostrar aquí.';
    case 'sin_permiso': return e.ultimo_error ?? 'Google no nos dejó leer tu calendario. Avisa a Tecnología para reconectarlo.';
    case 'error': return e.ultimo_error ?? 'No pudimos sincronizar tu calendario de Google por ahora. Inténtalo más tarde.';
    default: return 'Calendar no conectado.';
  }
}

export interface ReunionListado {
  id: string;
  tipo_codigo: string;
  tipo_nombre: string;
  tipo_color: string;
  titulo: string;
  inicio: string;
  fin: string;
  modalidad: ReunionModalidad;
  lugar: string | null;
  enlace: string | null;
  proyecto_id: string | null;
  proyecto_nombre: string | null;
  organizador_id: string;
  organizador_nombre: string;
  estado: ReunionEstado;
  fireflies_id: string | null;
  participantes_n: number;
  acuerdos_n: number;
  acta_lista: boolean;
  /** CS10 — para cruzar con «Mi calendario de Google» (EN EL SGC / SOLO EN GOOGLE). */
  google_event_id: string | null;
  calendar_sync_estado: CalendarSyncEstado;
}

export interface ReunionParticipanteDetalle {
  id: string;
  usuario_id: string | null;
  nombre: string;
  correo_externo: string | null;
  asistio: boolean | null;
}
export interface ReunionAgendaItem { id: string; orden: number; texto: string }
export interface ReunionFoto { id: string; path: string }
export interface ReunionNota { id: string; usuario_id: string; usuario_nombre: string; texto: string; foto_path: string | null; es_mia: boolean; fotos?: ReunionFoto[] }
export interface ReunionAcuerdo {
  id: string; texto: string; responsable_id: string | null; responsable_nombre: string | null;
  fecha: string | null; tarea_id: string | null;
  /** EO7 — de la IA: si alguien lo dijo o hay que confirmarlo. */
  responsable_sugerido?: string | null; responsable_estado?: 'lo_dijo' | 'por_confirmar' | null;
}
export interface ReunionActa {
  id: string; resumen: string | null; transcripcion_url: string | null;
  version: number; aprobada_por: string | null; aprobada_at: string | null; enviada_at: string | null;
}
export interface ReunionRow {
  id: string; tipo_id: string; titulo: string; inicio: string; fin: string;
  modalidad: ReunionModalidad; lugar: string | null; enlace: string | null;
  proyecto_id: string | null; organizador_id: string; estado: ReunionEstado;
  fireflies_id: string | null; tipo_codigo: string; tipo_nombre: string; tipo_color: string;
  proyecto_nombre: string | null; organizador_nombre: string;
  calendar_sync_estado: CalendarSyncEstado; calendar_sync_error: string | null; calendar_sync_at: string | null;
}
export interface ReunionDetalle {
  reunion: ReunionRow;
  participantes: ReunionParticipanteDetalle[];
  agenda: ReunionAgendaItem[];
  notas: ReunionNota[];
  acuerdos: ReunionAcuerdo[];
  acta: ReunionActa | null;
}

export interface ParticipanteExterno { correo: string; nombre: string }

/** EJ4 — lo que la IA produjo de una grabación (reunion_actas.analisis). */
export interface AnalisisReunion {
  resumen_corto?: string;
  resumen_detallado?: { tema: string; texto: string }[];
  acuerdos?: { texto: string; responsable_nombre?: string | null; responsable_id?: string | null; fecha?: string | null; segundo?: number }[];
  decisiones?: string[];
  riesgos?: string[];
  preguntas_abiertas?: string[];
  obra_detectada?: string | null;
  palabras_clave?: string[];
  hablantes?: { etiqueta: string; nombre_probable?: string | null }[];
  cronologia?: { segundo: number; titulo: string }[];
  puntos_por_bloque?: { desde_seg: number; hasta_seg: number; puntos: string[] }[];
  cifras_y_fechas?: { dato: string; contexto?: string }[];
  menciones?: { personas?: string[]; obras?: string[]; proveedores?: string[]; sistemas?: string[] };
  sugerencias?: { tipo: string; titulo: string; detalle?: string; responsable_id?: string | null }[];
}
export interface ActaIA {
  origen: string | null;
  analisis: AnalisisReunion | null;
  transcripcion: { segundo: number; texto: string; hablante?: string }[] | null;
  costo_estimado: number | null;
  procesado_at: string | null;
}
export interface GrabacionReunion {
  id: string; estado: 'grabando' | 'subiendo' | 'procesando' | 'lista' | 'error'; error: string | null;
  partes_subidas: number; partes_esperadas: number | null; created_at: string; costo_estimado: number | null;
  duracion_seg?: number | null; audio_borrado_at?: string | null; creada_por?: string;
}
export interface ParteAudio { grabacion_id: string; orden: number; path: string; segundos: number }
export interface HablanteAsignado { etiqueta: string; usuario_id: string; usuarios?: { nombre: string } | null }
export interface ActaVersion { id: string; version: number; resumen: string | null; created_at: string; aprobada_at: string | null }
export type ModoReproceso = 'reanalizar' | 'retranscribir';
/** El proveedor de transcripción acepta hasta 25 MB por archivo. */
export const AUDIO_MAX_BYTES = 24 * 1024 * 1024;

/**
 * CP8 — cliente del módulo Reuniones. Toda la lógica de permisos vive en RLS +
 * las RPCs `security definer` (ver `sql/2026-10-16-cp8-reuniones.sql`); este
 * servicio solo invoca y tipa las respuestas.
 */
@Injectable({ providedIn: 'root' })
export class ReunionesService {
  private supabase = inject(SupabaseService);
  private calendario = inject(CalendarioService);

  async tipos(): Promise<ReunionTipo[]> {
    const { data, error } = await this.supabase.client
      .from('reunion_tipos')
      .select('id, codigo, nombre, color, agenda_default, activo, orden')
      .eq('activo', true)
      .order('orden');
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as ReunionTipo[];
  }

  async listado(filtro: ReunionFiltro = 'proximas', tipoId: string | null = null, proyectoId: string | null = null): Promise<ReunionListado[]> {
    const { data, error } = await this.supabase.client.rpc('reuniones_listado', {
      p_filtro: filtro, p_tipo_id: tipoId, p_proyecto_id: proyectoId,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as ReunionListado[];
  }

  async detalle(id: string): Promise<ReunionDetalle> {
    const { data, error } = await this.supabase.client.rpc('reunion_detalle', { p_id: id });
    if (error) throw new Error(error.message);
    return data as unknown as ReunionDetalle;
  }

  async crear(p: {
    tipoId: string; titulo: string; inicio: string; fin: string;
    modalidad: ReunionModalidad; lugar?: string | null;
    proyectoId?: string | null; expedienteId?: string | null; solicitudCompraId?: string | null;
    participantesUsuarios: string[]; participantesExternos: ParticipanteExterno[];
    agenda?: string[] | null;
  }): Promise<{ id: string; calendar: { conectado: boolean; mensaje?: string; enlace?: string; motivo?: 'no_configurado' } }> {
    const { data, error } = await this.supabase.client.rpc('reunion_crear', {
      p_tipo_id: p.tipoId, p_titulo: p.titulo, p_inicio: p.inicio, p_fin: p.fin,
      p_modalidad: p.modalidad, p_lugar: p.lugar ?? null,
      p_proyecto_id: p.proyectoId ?? null, p_expediente_id: p.expedienteId ?? null, p_solicitud_compra_id: p.solicitudCompraId ?? null,
      p_participantes_usuarios: p.participantesUsuarios, p_participantes_externos: p.participantesExternos,
      p_agenda: p.agenda ?? null,
    });
    if (error) throw new Error(error.message);
    const id = data as string;
    // CP8/CT1 — crea el evento de Google Calendar (con Meet) si el módulo está
    // conectado; la reunión ya existe en el SGC aunque Calendar falle, pero el
    // resultado real ya no se descarta (antes: fire-and-forget con .catch(()=>{})).
    const calendar = await this.reintentarSincronizacion(id, 'crear');
    return { id, calendar };
  }

  // ── CS10 — "Mi calendario de Google" (lectura) ──────────────────────────────
  /** Trae los eventos del calendario de Google del usuario (solo lectura, solo
   *  el suyo). `conectado:false` con `motivo` cuando no hay nada que mostrar. */
  private async miCalendarioGoogle(): Promise<MiCalendarioGoogle> {
    const { data, error } = await this.supabase.client.functions.invoke('reuniones-mi-calendario', { body: {} });
    if (error) return { conectado: false, motivo: 'error_google', mensaje: 'No se pudo actualizar tu calendario de Google.' };
    return data as MiCalendarioGoogle;
  }

  /** EK2 — «Mi calendario de Google» desde el ESPEJO (rápido, con caché del servidor): solo la capa
   *  google, ventana −7/+60 días (la misma de la edge en vivo). Si el espejo aún está `pendiente` (primera
   *  sincronización sin hacer) cae a la edge en vivo; con cualquier otro estado devuelve el aviso amable. */
  async miCalendarioGoogleEspejo(): Promise<MiCalendarioGoogle> {
    const estado = await this.calendario.miEstado();
    if (estado.estado === 'pendiente') return this.miCalendarioGoogle();
    if (estado.estado !== 'conectado') return { conectado: false, mensaje: mensajeEstadoCalendario(estado) };
    const ahora = Date.now();
    const evs = await this.calendario.misEventos(
      new Date(ahora - 7 * 86_400_000).toISOString(),
      new Date(ahora + 60 * 86_400_000).toISOString(),
    );
    const google = evs.filter((e) => e.capa === 'google' && e.ref_id);
    const detalles = await this.calendario.detallesGoogle(google.map((e) => e.ref_id as string));
    return {
      conectado: true,
      eventos: google.filter((e) => detalles.has(e.ref_id as string)).map((e) => eventoGoogleDesdeEspejo(e, detalles.get(e.ref_id as string) as DetalleGoogleEspejo)),
      actualizado_en: estado.ultimo_sync ?? undefined,
    };
  }

  /** CS10 — convierte un evento "solo en Google" en una reunión del SGC
   *  (idempotente: el índice único de `google_event_id` evita duplicar si se
   *  pulsa dos veces). Usa el tipo "Otra" por defecto. */
  async llevarAlSgc(evento: EventoGoogle): Promise<string> {
    // Idempotencia por adelantado (evita crear un huérfano si el índice único
    // rechaza luego): si ya existe una reunión con este google_event_id, úsala.
    const { data: existente } = await this.supabase.client.from('reuniones').select('id').eq('google_event_id', evento.id).maybeSingle();
    if (existente) return existente.id as string;

    const tipos = await this.tipos();
    const tipoOtra = tipos.find((t) => t.codigo === 'otra' || t.nombre.toLowerCase() === 'otra') ?? tipos[0];
    if (!tipoOtra) throw new Error('No hay tipos de reunión configurados.');
    if (!evento.inicio) throw new Error('El evento no tiene hora de inicio.');
    const id = await this.crearSinSincronizar({
      tipoId: tipoOtra.id, titulo: evento.titulo, inicio: evento.inicio, fin: evento.fin ?? evento.inicio,
      modalidad: evento.enlace_meet ? 'meet' : 'presencial', lugar: evento.lugar ?? null,
      participantesUsuarios: [], participantesExternos: [],
    });
    const { error } = await this.supabase.client.from('reuniones').update({ google_event_id: evento.id, enlace: evento.enlace_meet }).eq('id', id);
    if (error) {
      // CS10 — idempotente: dos clics no duplican (índice único de google_event_id).
      if (error.code === '23505') throw new Error('Esta reunión ya estaba en el SGC.');
      throw new Error(error.message);
    }
    return id;
  }

  /** Igual que `crear()` pero SIN disparar la sincronización con Calendar (CS10:
   *  "Llevar al SGC" nunca debe escribir de vuelta en Google — ya existe allá). */
  private async crearSinSincronizar(p: {
    tipoId: string; titulo: string; inicio: string; fin: string;
    modalidad: ReunionModalidad; lugar?: string | null;
    participantesUsuarios: string[]; participantesExternos: ParticipanteExterno[];
  }): Promise<string> {
    const { data, error } = await this.supabase.client.rpc('reunion_crear', {
      p_tipo_id: p.tipoId, p_titulo: p.titulo, p_inicio: p.inicio, p_fin: p.fin,
      p_modalidad: p.modalidad, p_lugar: p.lugar ?? null,
      p_proyecto_id: null, p_expediente_id: null, p_solicitud_compra_id: null,
      p_participantes_usuarios: p.participantesUsuarios, p_participantes_externos: p.participantesExternos,
      p_agenda: null,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  /** CT1 — crea/actualiza/cancela el evento de Calendar de una reunión y escribe
   *  `calendar_sync_estado/error/at` en el lado del servidor. Pública: la usan
   *  `crear()`, `cancelar()` y el botón "Reintentar" de la ficha. */
  async reintentarSincronizacion(reunionId: string, accion: 'crear' | 'actualizar' | 'cancelar' = 'crear'): Promise<{ conectado: boolean; mensaje?: string; enlace?: string; motivo?: 'no_configurado' }> {
    try {
      return await invokeEdge<{ conectado: boolean; mensaje?: string; enlace?: string; motivo?: 'no_configurado' }>(
        this.supabase.client, 'reuniones-calendar', { accion, reunion_id: reunionId },
      );
    } catch (e) {
      return { conectado: false, mensaje: e instanceof Error ? e.message : 'No se pudo conectar con Calendar.' };
    }
  }

  /** CT1 — cancela la reunión en el SGC y dispara la cancelación del evento de Calendar. */
  async cancelar(reunionId: string): Promise<{ conectado: boolean; mensaje?: string; motivo?: 'no_configurado' }> {
    const { error } = await this.supabase.client.rpc('reunion_cancelar', { p_id: reunionId });
    if (error) throw new Error(error.message);
    return this.reintentarSincronizacion(reunionId, 'cancelar');
  }

  async guardarNota(reunionId: string, texto: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('reunion_nota_guardar', { p_reunion_id: reunionId, p_texto: texto });
    if (error) throw new Error(error.message);
  }

  async crearAcuerdo(reunionId: string, texto: string, responsableId: string | null, fecha: string | null): Promise<string> {
    const { data, error } = await this.supabase.client.rpc('reunion_acuerdo_crear', {
      p_reunion_id: reunionId, p_texto: texto, p_responsable_id: responsableId, p_fecha: fecha,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  async crearTareasDeAcuerdos(reunionId: string): Promise<number> {
    const { data, error } = await this.supabase.client.rpc('reunion_acuerdos_crear_tareas', { p_reunion_id: reunionId });
    if (error) throw new Error(error.message);
    return data as number;
  }

  async guardarActa(reunionId: string, resumen: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('reunion_acta_guardar', { p_reunion_id: reunionId, p_resumen: resumen });
    if (error) throw new Error(error.message);
  }

  /** Aprueba el acta (crea las tareas de los acuerdos con responsable). El correo de la minuta va aparte (enviarMinuta). */
  async aprobarActa(reunionId: string): Promise<number> {
    const { data, error } = await this.supabase.client.rpc('reunion_acta_aprobar', { p_reunion_id: reunionId });
    if (error) throw new Error(error.message);
    return data as number;
  }

  /** EK4 — manda la minuta (PDF) por correo a participantes y organizador; la edge marca `enviada_at` solo si el correo salió. */
  async enviarMinuta(reunionId: string): Promise<number> {
    const { data, error } = await this.supabase.client.functions.invoke('reunion-minuta', { body: { reunion_id: reunionId } });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      let msg = error.message;
      try { const j = await ctx?.clone().json(); if (j?.error) msg = String(j.error); } catch { /* mensaje genérico */ }
      throw new Error(msg);
    }
    const d = data as { enviados?: number; error?: string } | null;
    if (d?.error) throw new Error(d.error);
    return d?.enviados ?? 0;
  }

  // ── EJ4 — grabación de reuniones con IA ────────────────────────────────────────────────────────────
  async grabaciones(reunionId: string): Promise<GrabacionReunion[]> {
    const { data, error } = await this.supabase.client.from('reunion_grabaciones')
      .select('id, estado, error, partes_subidas, partes_esperadas, created_at, costo_estimado, duracion_seg, audio_borrado_at, creada_por').eq('reunion_id', reunionId).order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as GrabacionReunion[];
  }

  /** Las partes de audio que siguen guardadas, en orden. RLS: solo quien ve la reunión. */
  async partesAudio(grabacionIds: string[]): Promise<ParteAudio[]> {
    if (!grabacionIds.length) return [];
    const { data, error } = await this.supabase.client.from('reunion_grabacion_partes')
      .select('grabacion_id, orden, path, segundos').in('grabacion_id', grabacionIds).order('orden');
    if (error) throw new Error(error.message);
    return (data ?? []) as ParteAudio[];
  }

  async descargarAudio(path: string): Promise<Blob> {
    const { data, error } = await this.supabase.client.storage.from('reuniones-audio').download(path);
    if (error) throw new Error(error.message);
    return data;
  }

  async actaIA(reunionId: string): Promise<ActaIA | null> {
    const { data, error } = await this.supabase.client.from('reunion_actas')
      .select('origen, analisis, transcripcion, costo_estimado, procesado_at').eq('reunion_id', reunionId).maybeSingle();
    if (error) throw new Error(error.message);
    return (data as ActaIA | null) ?? null;
  }

  /**
   * Sube uno o varios audios (cada uno ≤ 24 MB; se toman como partes en orden) y dispara el procesamiento.
   * `avisoHecho` = «avisé a los presentes que se graba»: sin eso el servidor se niega (Ley 172-13).
   */
  async subirAudiosYProcesar(reunionId: string, archivos: File[], avisoHecho: boolean): Promise<void> {
    const c = this.supabase.client;
    const { data: ini, error: e1 } = await c.rpc('reunion_grabacion_crear', { p_reunion_id: reunionId, p_aviso_hecho: avisoHecho, p_origen: 'web' });
    if (e1) throw new Error(e1.message);
    const g = (ini as { grabacion_id: string }).grabacion_id;
    for (let i = 0; i < archivos.length; i++) {
      const f = archivos[i];
      const ext = (f.name.split('.').pop() || 'm4a').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 5) || 'm4a';
      const path = `${g}/${i}.${ext}`;
      const { error: up } = await c.storage.from('reuniones-audio').upload(path, f, { upsert: true, contentType: f.type || 'audio/mpeg' });
      if (up) throw new Error(up.message);
      const { error: e2 } = await c.rpc('reunion_grabacion_parte', { p_grabacion: g, p_orden: i, p_path: path, p_segundos: 0 });
      if (e2) throw new Error(e2.message);
    }
    const { error: e3 } = await c.rpc('reunion_grabacion_finalizar', { p_grabacion: g, p_partes_esperadas: archivos.length, p_duracion_seg: null, p_marcadores: [] });
    if (e3) throw new Error(e3.message);
    await this.procesarGrabacion(g);
  }

  async procesarGrabacion(grabacionId: string): Promise<void> {
    await this.invocarProcesar({ grabacion_id: grabacionId });
  }

  /** EO11 — rehacer el acta (o volver a transcribir). Devuelve el aviso si quedó en espera por el tope por hora. */
  async reprocesar(reunionId: string, modo: ModoReproceso, terminos: string[], confirmarAprobada: boolean): Promise<string | null> {
    const d = await this.invocarProcesar({ reunion_id: reunionId, modo, terminos_extra: terminos, confirmar_aprobada: confirmarAprobada });
    if (d?.ya_en_proceso) return 'Ya se está procesando. Vuelve a intentarlo en unos minutos.';
    return d?.en_espera ? d.mensaje ?? '' : null;
  }

  async puedeProcesar(reunionId: string): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('reunion_puede_procesar', { p_reunion_id: reunionId });
    if (error) throw error;
    return data === true;
  }

  async asignarResponsable(acuerdoId: string, usuarioId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('reunion_acuerdo_responsable', { p_acuerdo_id: acuerdoId, p_usuario_id: usuarioId });
    if (error) throw error;
  }

  private async invocarProcesar(body: Record<string, unknown>): Promise<{ error?: string; en_espera?: boolean; ya_en_proceso?: boolean; mensaje?: string } | null> {
    const { data, error } = await this.supabase.client.functions.invoke('reunion-procesar', { body });
    if (error) {
      // El cuerpo de la edge trae el motivo en palabras simples.
      const ctx = (error as { context?: Response }).context;
      let msg = error.message;
      try { const j = await ctx?.clone().json(); if (j?.error) msg = String(j.error); } catch { /* usa el mensaje genérico */ }
      throw new Error(msg);
    }
    const d = data as { error?: string; en_espera?: boolean; ya_en_proceso?: boolean; mensaje?: string } | null;
    if (d?.error) throw new Error(d.error);
    return d;
  }

  // ── EO6 — grabar desde la web ─────────────────────────────────────────────────────────────────
  async crearGrabacionWeb(reunionId: string): Promise<string> {
    const { data, error } = await this.supabase.client.rpc('reunion_grabacion_crear', { p_reunion_id: reunionId, p_aviso_hecho: true, p_origen: 'web_vivo' });
    if (error) throw new Error(error.message);
    return (data as { grabacion_id: string }).grabacion_id;
  }
  async subirParte(grabacionId: string, orden: number, blob: Blob, segundos: number): Promise<void> {
    const path = `${grabacionId}/${orden}.webm`;
    const { error: up } = await this.supabase.client.storage.from('reuniones-audio').upload(path, blob, { upsert: true, contentType: 'audio/webm' });
    if (up) throw new Error(up.message);
    const { error } = await this.supabase.client.rpc('reunion_grabacion_parte', { p_grabacion: grabacionId, p_orden: orden, p_path: path, p_segundos: segundos });
    if (error) throw new Error(error.message);
  }
  async finalizarGrabacion(grabacionId: string, partes: number, duracionSeg: number): Promise<void> {
    const { error } = await this.supabase.client.rpc('reunion_grabacion_finalizar', { p_grabacion: grabacionId, p_partes_esperadas: partes, p_duracion_seg: duracionSeg, p_marcadores: [] });
    if (error) throw new Error(error.message);
  }

  // ── EO4 — fotos de la nota ────────────────────────────────────────────────────────────────────
  async agregarFotos(reunionId: string, fotos: File[]): Promise<void> {
    for (const foto of fotos) {
      const path = `${reunionId}/${crypto.randomUUID()}-${foto.name.replace(/[^\w.-]+/g, '_')}`;
      const { error: up } = await this.supabase.client.storage.from('reuniones').upload(path, foto, { upsert: true });
      if (up) throw new Error(up.message);
      const { error } = await this.supabase.client.rpc('reunion_nota_foto_agregar', { p_reunion_id: reunionId, p_path: path });
      if (error) throw new Error(error.message);
    }
  }
  async quitarFoto(fotoId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('reunion_nota_foto_quitar', { p_id: fotoId });
    if (error) throw new Error(error.message);
  }

  // ── EO7 / EO11 — quién es quién y versiones del acta ──────────────────────────────────────────
  async hablantes(reunionId: string): Promise<HablanteAsignado[]> {
    const { data, error } = await this.supabase.client.from('reunion_hablantes')
      .select('etiqueta, usuario_id, usuarios:usuario_id(nombre)').eq('reunion_id', reunionId);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as HablanteAsignado[];
  }
  async guardarHablantes(reunionId: string, asignaciones: { etiqueta: string; usuario_id: string }[]): Promise<void> {
    const { error } = await this.supabase.client.rpc('reunion_hablantes_guardar', { p_reunion_id: reunionId, p_asignaciones: asignaciones });
    if (error) throw new Error(error.message);
  }
  async versiones(reunionId: string): Promise<ActaVersion[]> {
    const { data, error } = await this.supabase.client.from('reunion_actas_versiones')
      .select('id, version, resumen, created_at, aprobada_at').eq('reunion_id', reunionId).order('version', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as ActaVersion[];
  }
  // EK2 — «Pregúntale a la reunión»: responde con lo que dice el acta/transcripción de esa reunión.
  async preguntar(reunionId: string, pregunta: string, historial: { rol: 'user' | 'assistant'; texto: string }[]): Promise<string> {
    const { data, error } = await this.supabase.client.functions.invoke('reunion-preguntar', { body: { reunion_id: reunionId, pregunta, historial } });
    if (error) {
      const ctx = (error as { context?: Response }).context;
      let msg = error.message;
      try { const j = await ctx?.clone().json(); if (j?.error) msg = String(j.error); } catch { /* mensaje genérico */ }
      throw new Error(msg);
    }
    const d = data as { respuesta?: string; error?: string } | null;
    if (d?.error) throw new Error(d.error);
    return d?.respuesta ?? '';
  }

}
