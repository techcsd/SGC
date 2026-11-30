import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** Dominios de datos que pueden operar sobre SGC (tablas) u Odoo directo. Espejo del CHECK de sgc.odoo_fuente_dominio. */
export type DominioFuente = 'proveedores' | 'ordenes_compra' | 'solicitar_compra';
export type Fuente = 'sgc' | 'odoo';

/**
 * Interruptor central A/B. Una fila por dominio en sgc.odoo_fuente_dominio decide si el dominio
 * trabaja contra las tablas de SGC o contra Odoo; el router lo consulta (ver fuenteMatch) y carga
 * la pantalla que corresponde, sin tocar ninguna de las dos. Falla cerrado hacia SGC: si la
 * lectura falla o el dominio no existe, se usa la fuente que ya funcionaba.
 */
@Injectable({ providedIn: 'root' })
export class FuenteDatosService {
  private supabase = inject(SupabaseService);

  private readonly _fuentes = signal<Partial<Record<DominioFuente, Fuente>>>({});
  readonly fuentes = this._fuentes.asReadonly();
  private carga: Promise<void> | null = null;

  /** Lee las filas una sola vez por sesión (o de nuevo con `recargar`). Nunca lanza. */
  cargar(): Promise<void> {
    this.carga ??= this.leer();
    return this.carga;
  }

  async recargar(): Promise<void> {
    this.carga = null;
    return this.cargar();
  }

  /** Fuente vigente del dominio; SGC si aún no se cargó o no hay fila. */
  fuente(dominio: DominioFuente): Fuente {
    return this._fuentes()[dominio] ?? 'sgc';
  }

  /** Admin/Tecnología: cambia la fuente de un dominio (el servidor valida rol e instancia habilitada). */
  async cambiar(dominio: DominioFuente, fuente: Fuente): Promise<void> {
    const { error } = await this.supabase.client.rpc('odoo_fuente_dominio_set', { p_dominio: dominio, p_fuente: fuente });
    if (error) throw new Error(error.message);
    await this.recargar();
  }

  private async leer(): Promise<void> {
    try {
      const { data, error } = await this.supabase.client.from('odoo_fuente_dominio').select('dominio, fuente');
      if (error || !data) return;
      const mapa: Partial<Record<DominioFuente, Fuente>> = {};
      for (const f of data as { dominio: DominioFuente; fuente: Fuente }[]) {
        if (f.fuente === 'sgc' || f.fuente === 'odoo') mapa[f.dominio] = f.fuente;
      }
      this._fuentes.set(mapa);
    } catch {
      // Falla cerrado: sin lectura se queda en SGC.
    }
  }
}
