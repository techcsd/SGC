import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { PersonalObraService } from './personal-obra.service';

/** EI3 — resultado de leer un carnet contra la obra del ingeniero. */
export type PaseListaResultado = 'misma_obra' | 'otra_obra' | 'vetado' | 'inactivo' | 'reemitido' | 'no_existe' | 'ya_marcado';

export interface PaseListaVerificacion {
  resultado: PaseListaResultado;
  personal_id?: string;
  nombre?: string;
  apellido?: string | null;
  cargo?: string | null;
  documento_numero?: string | null;
  carnet_numero?: string | null;
  obra_real?: { id: string; nombre: string | null };
  foto_persona_path?: string | null;
  foto_documento_path?: string | null;
  aseguramiento_estado?: string | null;
  tiene_contrato?: boolean | null;
  veto_categoria?: string | null;
  marcado_por?: string | null;
  marcado_at?: string | null;
}

/** EI3 — contrato de pase de lista con carnet (la app móvil usa los mismos RPC). */
@Injectable({ providedIn: 'root' })
export class PersonalPaseListaService {
  private supabase = inject(SupabaseService);
  private personal = inject(PersonalObraService);

  async verificar(texto: string, proyectoId: string): Promise<PaseListaVerificacion> {
    const { data, error } = await this.supabase.client.rpc('personal_obra_verificar_carnet', { p_texto: texto, p_proyecto_id: proyectoId });
    if (error) throw new Error(error.message);
    return data as unknown as PaseListaVerificacion;
  }

  async marcar(personalId: string, proyectoId: string): Promise<{ ok: boolean; ya_marcado: boolean }> {
    const { data, error } = await this.supabase.client.rpc('personal_obra_pase_lista_marcar', {
      p_personal_id: personalId, p_proyecto_id: proyectoId, p_origen: 'carnet',
    });
    if (error) throw new Error(error.message);
    return data as unknown as { ok: boolean; ya_marcado: boolean };
  }

  async noCoincide(personalId: string, proyectoId: string, nota?: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('personal_obra_pase_lista_no_coincide', {
      p_personal_id: personalId, p_proyecto_id: proyectoId, p_nota: nota ?? null,
    });
    if (error) throw new Error(error.message);
  }

  /** URL firmada de una foto del expediente (mismo bucket y caché que el expediente). */
  fotoUrl(path: string): Promise<string> {
    return this.personal.fotoUrl(path);
  }
}
