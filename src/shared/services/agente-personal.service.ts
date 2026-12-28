import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import {
  AJUSTES_POR_DEFECTO,
  AgenteAjustes,
  AgenteEntregable,
  AgenteEquipoDetalle,
  AgenteEquipoFila,
  AgenteMemoria,
  AgentePanel,
  AgentePlantillaRol,
  RecordatorioRepetir,
  RolConAgentes,
} from '../models/agente-personal.model';

/** Mezcla los ajustes guardados (parciales) sobre los valores por defecto. */
export function ajustesCompletos(parcial: Partial<AgenteAjustes> | null | undefined): AgenteAjustes {
  const p = parcial ?? {};
  return {
    canales: { ...AJUSTES_POR_DEFECTO.canales, ...(p.canales ?? {}) },
    silencio: { ...AJUSTES_POR_DEFECTO.silencio, ...(p.silencio ?? {}) },
    hora_reportes: p.hora_reportes ?? null,
    avisos_mensajes_en: p.avisos_mensajes_en ?? AJUSTES_POR_DEFECTO.avisos_mensajes_en,
    recordar_evento_min: p.recordar_evento_min ?? AJUSTES_POR_DEFECTO.recordar_evento_min,
  };
}

/** Normaliza el panel que devuelve `agente_mi_panel()` (listas siempre presentes, contadores en 0). */
export function normalizarPanel(raw: unknown): AgentePanel | null {
  if (!raw || typeof raw !== 'object') return null;
  const r = raw as Partial<AgentePanel>;
  return {
    agente: r.agente ?? null,
    entregas: r.entregas ?? [],
    recordatorios: r.recordatorios ?? [],
    solicitudes: r.solicitudes ?? [],
    informes: r.informes ?? [],
    contadores: {
      por_entregar: Number(r.contadores?.por_entregar ?? 0),
      atrasadas: Number(r.contadores?.atrasadas ?? 0),
      recordatorios: Number(r.contadores?.recordatorios ?? 0),
      preguntas: Number(r.contadores?.preguntas ?? 0),
    },
  };
}

/** Suma `costo_estimado` por rol: cada fila de uso cuenta una vez por cada rol de la persona. */
export function costoPorRol(
  usos: { usuario_id: string | null; costo_estimado: number | null }[],
  rolesPorUsuario: Map<string, number[]>,
): Map<number, number> {
  const out = new Map<number, number>();
  for (const u of usos) {
    if (!u.usuario_id) continue;
    for (const rolId of rolesPorUsuario.get(u.usuario_id) ?? []) {
      out.set(rolId, (out.get(rolId) ?? 0) + Number(u.costo_estimado ?? 0));
    }
  }
  return out;
}

/**
 * EK1 — agente personal. Todas las escrituras pasan por RPCs (el servidor valida dueño y estado);
 * lo único que se escribe directo son plantillas/entregables (RLS: solo admin).
 */
@Injectable({ providedIn: 'root' })
export class AgentePersonalService {
  private supabase = inject(SupabaseService);

  // ── Mi agente ──────────────────────────────────────────────────────────────
  async panel(): Promise<AgentePanel | null> {
    const { data, error } = await this.supabase.client.rpc('agente_mi_panel');
    if (error) throw error;
    return normalizarPanel(data);
  }

  /** Vacío si la persona no es jefe de nadie (entonces no se muestra la pestaña «Mi equipo»). */
  async equipo(): Promise<AgenteEquipoFila[]> {
    const { data, error } = await this.supabase.client.rpc('agente_mi_equipo');
    if (error) throw error;
    return (data ?? []) as AgenteEquipoFila[];
  }

  /** EN3 — null si la persona no es de tu equipo (la puerta está en el servidor). */
  async equipoDetalle(usuarioId: string): Promise<AgenteEquipoDetalle | null> {
    const { data, error } = await this.supabase.client.rpc('agente_equipo_detalle', { p_usuario: usuarioId });
    if (error) throw error;
    return (data ?? null) as AgenteEquipoDetalle | null;
  }

  /** EN3 — «Recordarle»: el servidor deja 1 al día por persona. */
  async recordarEquipo(para: string, pregunta: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_solicitud_crear', {
      p_para: para,
      p_pregunta: pregunta,
      p_contexto: { origen: 'recordatorio_equipo' },
    });
    if (error) throw error;
  }

  async recordatorioCrear(texto: string, cuando: Date, repetir: RecordatorioRepetir): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_recordatorio_crear', {
      p_texto: texto,
      p_cuando: cuando.toISOString(),
      p_repetir: repetir,
      p_origen: 'usuario',
    });
    if (error) throw error;
  }

  async recordatorioHecho(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_recordatorio_hecho', { p_id: id });
    if (error) throw error;
  }

  async recordatorioPosponer(id: string, minutos: number): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_recordatorio_posponer', { p_id: id, p_minutos: minutos });
    if (error) throw error;
  }

  async recordatorioCancelar(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_recordatorio_cancelar', { p_id: id });
    if (error) throw error;
  }

  async solicitudCrear(para: string, pregunta: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_solicitud_crear', {
      p_para: para,
      p_pregunta: pregunta,
      p_contexto: {},
    });
    if (error) throw error;
  }

  async solicitudResponder(id: string, respuesta: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_solicitud_responder', { p_id: id, p_respuesta: respuesta });
    if (error) throw error;
  }

  async solicitudCancelar(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_solicitud_cancelar', { p_id: id });
    if (error) throw error;
  }

  async entregaMarcarManual(id: string, nota: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_entrega_marcar_manual', { p_id: id, p_nota: nota || null });
    if (error) throw error;
  }

  async ajustesGuardar(ajustes: Partial<AgenteAjustes>, pausado: boolean | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('agente_ajustes_guardar', { p_ajustes: ajustes, p_pausado: pausado });
    if (error) throw error;
  }

  // ── Reportes ───────────────────────────────────────────────────────────────
  /** Plantillas de los roles de la persona (la RLS solo deja ver las propias). */
  async plantillasMias(): Promise<AgentePlantillaRol[]> {
    const { data, error } = await this.supabase.client.from('agente_plantillas_rol').select('*').eq('activo', true);
    if (error) throw error;
    return (data ?? []) as AgentePlantillaRol[];
  }

  async informeContenido(id: string): Promise<string> {
    const { data, error } = await this.supabase.client
      .from('agente_informes_personales')
      .select('contenido_md')
      .eq('id', id)
      .maybeSingle();
    if (error) throw error;
    return (data as { contenido_md?: string } | null)?.contenido_md ?? '';
  }

  // ── Memoria (assistant_memory: cada quien ve y borra SOLO la suya) ─────────
  async memoria(miId: string): Promise<AgenteMemoria[]> {
    const { data, error } = await this.supabase.client
      .from('assistant_memory')
      .select('id, clave, valor, updated_at')
      .eq('usuario_id', miId)
      .order('updated_at', { ascending: false });
    if (error) throw error;
    return (data ?? []) as AgenteMemoria[];
  }

  async memoriaBorrar(id: string, miId: string): Promise<void> {
    const { error } = await this.supabase.client.from('assistant_memory').delete().eq('id', id).eq('usuario_id', miId);
    if (error) throw error;
  }

  // ── Admin › Agentes por rol ────────────────────────────────────────────────
  async rolesConAgentes(): Promise<RolConAgentes[]> {
    const [roles, vinculos, plantillas] = await Promise.all([
      this.supabase.client.from('roles').select('id, codigo, nombre').order('nombre'),
      this.supabase.client.from('usuarios_roles').select('rol_id, usuario_id'),
      this.supabase.client.from('agente_plantillas_rol').select('*'),
    ]);
    if (roles.error) throw roles.error;
    if (vinculos.error) throw vinculos.error;
    if (plantillas.error) throw plantillas.error;
    const personas = new Map<number, Set<string>>();
    for (const v of (vinculos.data ?? []) as { rol_id: number; usuario_id: string }[]) {
      (personas.get(v.rol_id) ?? personas.set(v.rol_id, new Set()).get(v.rol_id)!).add(v.usuario_id);
    }
    const pl = new Map((plantillas.data as AgentePlantillaRol[] | null ?? []).map((p) => [p.rol_id, p]));
    return ((roles.data ?? []) as { id: number; codigo: string; nombre: string }[])
      .map((r) => ({ ...r, personas: personas.get(r.id)?.size ?? 0, plantilla: pl.get(r.id) ?? null }))
      .sort((a, b) => b.personas - a.personas || a.nombre.localeCompare(b.nombre));
  }

  async plantillaGuardar(rolId: number, cambios: Partial<Pick<AgentePlantillaRol, 'tope_diario_usd' | 'persona_puede_cambiar_hora'>>): Promise<void> {
    const { error } = await this.supabase.client
      .from('agente_plantillas_rol')
      .update({ ...cambios, updated_at: new Date().toISOString() })
      .eq('rol_id', rolId);
    if (error) throw error;
  }

  /** Una propuesta (semilla EK) deja de serlo cuando un admin la confirma. */
  async plantillaConfirmar(rolId: number): Promise<void> {
    const { error } = await this.supabase.client
      .from('agente_plantillas_rol')
      .update({ semilla_ek: false, updated_at: new Date().toISOString() })
      .eq('rol_id', rolId);
    if (error) throw error;
  }

  async entregablesDeRol(rolId: number): Promise<AgenteEntregable[]> {
    const { data, error } = await this.supabase.client
      .from('agente_entregables')
      .select('id, rol_id, usuario_id, nombre, frecuencia, dias, hora_limite, detector, espera_rol_id, activo, semilla_ek')
      .eq('rol_id', rolId)
      .order('nombre');
    if (error) throw error;
    return (data ?? []) as AgenteEntregable[];
  }

  async entregableGuardar(e: Partial<AgenteEntregable> & { rol_id: number }): Promise<void> {
    const fila = {
      nombre: e.nombre,
      frecuencia: e.frecuencia,
      dias: e.dias,
      hora_limite: e.hora_limite,
      detector: e.detector,
      espera_rol_id: e.espera_rol_id ?? null,
      activo: e.activo ?? true,
    };
    const q = e.id
      ? this.supabase.client.from('agente_entregables').update(fila).eq('id', e.id)
      : this.supabase.client.from('agente_entregables').insert({ ...fila, rol_id: e.rol_id });
    const { error } = await q;
    if (error) throw error;
  }

  async entregableActivo(id: string, activo: boolean): Promise<void> {
    const { error } = await this.supabase.client.from('agente_entregables').update({ activo }).eq('id', id);
    if (error) throw error;
  }

  async entregableConfirmar(id: string): Promise<void> {
    const { error } = await this.supabase.client.from('agente_entregables').update({ semilla_ek: false }).eq('id', id);
    if (error) throw error;
  }

  /**
   * Costo de IA del mes por rol (uso_ia.funcion = 'agente_personal'). Solo lo lee admin/tecnología (RLS);
   * si la RLS lo bloquea devuelve null y la pantalla muestra «—» (no se amplían permisos).
   */
  async costoMesPorRol(): Promise<Map<number, number> | null> {
    const ini = new Date();
    ini.setDate(1);
    ini.setHours(0, 0, 0, 0);
    const [usos, vinculos] = await Promise.all([
      this.supabase.client.from('uso_ia').select('usuario_id, costo_estimado').eq('funcion', 'agente_personal').gte('created_at', ini.toISOString()),
      this.supabase.client.from('usuarios_roles').select('rol_id, usuario_id'),
    ]);
    if (usos.error || vinculos.error) return null;
    const porUsuario = new Map<string, number[]>();
    for (const v of (vinculos.data ?? []) as { rol_id: number; usuario_id: string }[]) {
      (porUsuario.get(v.usuario_id) ?? porUsuario.set(v.usuario_id, []).get(v.usuario_id)!).push(v.rol_id);
    }
    return costoPorRol((usos.data ?? []) as { usuario_id: string | null; costo_estimado: number | null }[], porUsuario);
  }
}
