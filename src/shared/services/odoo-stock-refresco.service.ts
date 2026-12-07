import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

export interface RefrescoStockResultado {
  /** true = la copia se actualizó con la cantidad real de Odoo. */
  odoo: boolean;
  motivo?: string;
}

/**
 * EG7 — antes de validar existencias (aprobar una requisición, despachar), refresca desde Odoo la cantidad de
 * los artículos del pedido en ese almacén. Si Odoo tiene el material, la persona no queda bloqueada por una
 * copia de hasta 5 minutos. NUNCA bloquea: si Odoo no responde (5 s) o falla, se sigue con la última lectura.
 */
@Injectable({ providedIn: 'root' })
export class OdooStockRefrescoService {
  private supabase = inject(SupabaseService);

  async refrescar(bodegaId: string | null | undefined, articuloIds: (string | null | undefined)[]): Promise<RefrescoStockResultado> {
    const ids = [...new Set(articuloIds.filter((x): x is string => !!x))];
    if (!bodegaId || ids.length === 0) return { odoo: false, motivo: 'sin_datos' };
    try {
      const { data, error } = await Promise.race([
        this.supabase.client.functions.invoke('odoo-stock-refrescar', { body: { bodega_id: bodegaId, articulo_ids: ids } }),
        new Promise<{ data: null; error: Error }>((resolve) => setTimeout(() => resolve({ data: null, error: new Error('timeout') }), 7000)),
      ]);
      if (error || !data) return { odoo: false, motivo: 'no_disponible' };
      const d = data as { odoo?: boolean; motivo?: string };
      return { odoo: !!d.odoo, motivo: d.motivo };
    } catch {
      return { odoo: false, motivo: 'no_disponible' };
    }
  }
}
