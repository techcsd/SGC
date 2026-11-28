import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** EB-09 — una ubicación (sub-almacén de Odoo) de un almacén. */
export interface UbicacionBodegaOpcion {
  id: string;
  nombre: string;
  ruta: string;
  principal: boolean;
}

@Injectable({ providedIn: 'root' })
export class UbicacionesBodegaService {
  private supabase = inject(SupabaseService);

  /** Ubicaciones activas de un almacén. Con 0 o 1 no hay nada que elegir (el selector no se muestra). */
  async deBodega(bodegaId: string): Promise<UbicacionBodegaOpcion[]> {
    const { data, error } = await this.supabase.client
      .from('bodega_ubicaciones')
      .select('id, nombre, ruta, principal')
      .eq('bodega_id', bodegaId)
      .eq('activa', true)
      .order('ruta');
    if (error) throw new Error(error.message);
    return (data ?? []) as UbicacionBodegaOpcion[];
  }
}
