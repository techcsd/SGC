import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** EM16a — interruptor «solo artículos de Odoo». Apagado por defecto; se enciende en el servidor (sgc.config_entorno). */
@Injectable({ providedIn: 'root' })
export class SoloOdooService {
  private supabase = inject(SupabaseService);
  private _activo = signal(false);
  readonly activo = this._activo.asReadonly();
  private cargado = false;

  /** Carga el valor una sola vez (best-effort: si falla, queda apagado y no se esconde nada). */
  async asegurar(): Promise<void> {
    if (this.cargado) return;
    this.cargado = true;
    try {
      const { data } = await this.supabase.client.rpc('solo_articulos_odoo');
      this._activo.set(data === true);
    } catch { /* apagado */ }
  }
}

/** ¿Se puede elegir este artículo? Con el interruptor encendido, solo los vinculados a Odoo (o el que ya estaba elegido). */
export function articuloSeleccionable(a: { id: string; odoo_product_id?: number | null }, soloOdoo: boolean, seleccionadoId: string | null): boolean {
  return !soloOdoo || !!a.odoo_product_id || a.id === seleccionadoId;
}
