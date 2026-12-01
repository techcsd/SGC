import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import {
  PERSONA_VETADA, VetadoEnObra, VetoAlertaCandidato, VetoCategoria, VetoConsulta, VetoListado,
} from '../models/veto-personal.model';

/** ¿El error de PostgREST/Postgres es el bloqueo de veto? (mensaje estable `persona_vetada`). */
export function esErrorPersonaVetada(e: unknown): boolean {
  const o = (e ?? {}) as { message?: unknown };
  return typeof o.message === 'string' && o.message.includes(PERSONA_VETADA);
}
/** Motivo que viaja en el DETAIL del error del trigger (PostgREST: `details`). */
export function motivoDeErrorVeto(e: unknown): string | null {
  const o = (e ?? {}) as { details?: unknown };
  return typeof o.details === 'string' && o.details.trim() ? o.details.trim() : null;
}

/** ED — veto de personal de obra: consulta preventiva, vetar/levantar y alertas por obra. */
@Injectable({ providedIn: 'root' })
export class VetoPersonalService {
  private supabase = inject(SupabaseService);
  private get client() { return this.supabase.client; }

  /** Vetados activos en alguna obra visible. Se recarga con `cargarVetadosActivos()`. */
  private _vetadosActivos = signal<VetadoEnObra[]>([]);
  vetadosActivos = this._vetadosActivos.asReadonly();

  async cargarVetadosActivos(proyectoId?: string | null): Promise<VetadoEnObra[]> {
    const { data, error } = await this.client.rpc('personal_obra_vetados_en_obra', { p_proyecto_id: proyectoId ?? null });
    if (error) throw error;
    const list = (data ?? []) as VetadoEnObra[];
    if (!proyectoId) this._vetadosActivos.set(list);
    return list;
  }

  /** ¿Esta ficha está vetada? (requiere haber cargado `cargarVetadosActivos()`). */
  vetoDe(personalId: string): VetadoEnObra | undefined {
    return this._vetadosActivos().find((v) => v.personal_id === personalId);
  }

  async consultar(
    tipo: string, numero: string | null, nombre?: string | null, apellido?: string | null, contexto = 'consulta',
  ): Promise<VetoConsulta> {
    const { data, error } = await this.client.rpc('personal_obra_veto_consultar', {
      p_tipo: tipo, p_numero: numero, p_nombre: nombre ?? null, p_apellido: apellido ?? null, p_contexto: contexto,
    });
    if (error) throw error;
    return data as VetoConsulta;
  }

  async vetar(personalId: string, categoria: VetoCategoria, motivo: string): Promise<{ veto_id: string; notificados: number }> {
    const { data, error } = await this.client.rpc('personal_obra_vetar', {
      p_personal_obra_id: personalId, p_categoria: categoria, p_motivo: motivo,
    });
    if (error) throw error;
    return data as { veto_id: string; notificados: number };
  }

  async levantar(vetoId: string, motivo: string): Promise<void> {
    const { error } = await this.client.rpc('personal_obra_veto_levantar', { p_veto_id: vetoId, p_motivo: motivo });
    if (error) throw error;
  }

  /** Tras `persona_vetada` en un insert/levantamiento directo: deja el evento (la transacción original se revirtió). */
  async registrarIntento(tipo: string, numero: string | null, proyectoId: string | null, origen: string): Promise<void> {
    try {
      await this.client.rpc('personal_obra_veto_registrar_intento', {
        p_tipo: tipo, p_numero: numero, p_proyecto_id: proyectoId, p_origen: origen,
      });
    } catch { /* el rastro nunca debe tapar el aviso al usuario */ }
  }

  async listar(estado: 'vigente' | 'levantado' | 'todos', proyectoId: string | null, buscar: string | null): Promise<VetoListado[]> {
    const { data, error } = await this.client.rpc('personal_obra_vetos_listar', {
      p_estado: estado, p_proyecto_id: proyectoId, p_buscar: buscar && buscar.trim() ? buscar.trim() : null,
    });
    if (error) throw error;
    return (data ?? []) as VetoListado[];
  }

  /** Vista previa de importación: cuáles documentos del lote están vetados (vigentes). */
  async consultarLote(
    rows: { tipo_documento: string; documento_numero: string | null }[], proyectoId: string | null,
  ): Promise<{ documento: string; veto_id: string; nombre: string; categoria: VetoCategoria; motivo: string }[]> {
    const { data, error } = await this.client.rpc('personal_obra_veto_consultar_lote', { p_rows: rows, p_proyecto_id: proyectoId });
    if (error) throw error;
    return (data ?? []) as { documento: string; veto_id: string; nombre: string; categoria: VetoCategoria; motivo: string }[];
  }

  async alertaCandidato(candidatoId: string, documento?: string | null): Promise<VetoAlertaCandidato> {
    const { data, error } = await this.client.rpc('rrhh_candidato_veto_alerta', {
      p_candidato_id: candidatoId, p_documento: documento ?? null,
    });
    if (error) throw error;
    return data as VetoAlertaCandidato;
  }
}
