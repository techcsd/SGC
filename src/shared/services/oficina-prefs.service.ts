import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

export type AmbitoOficinaPref = 'flota' | 'inventario' | 'sistema';

/**
 * EG9/EG10 — preferencias de la Oficina de agentes por persona (Resumen oculto, vista 3D/lista). La verdad vive en
 * `usuario_preferencias.oficina_prefs` (sigue a la persona entre dispositivos); localStorage es solo un espejo para
 * pintar sin parpadeo antes de que lleguen.
 */
@Injectable({ providedIn: 'root' })
export class OficinaPrefsService {
  private supabase = inject(SupabaseService);

  private _prefs = signal<Record<string, string>>({});
  readonly prefs = this._prefs.asReadonly();
  private cargada = false;

  /** Carga una vez (idempotente); si falla, queda el espejo local. */
  async cargar(): Promise<void> {
    if (this.cargada) return;
    try {
      const { data, error } = await this.supabase.client.rpc('mi_oficina_prefs');
      if (!error && data && typeof data === 'object') {
        this._prefs.set(data as Record<string, string>);
        this.cargada = true;
      }
    } catch { /* sin conexión: se usa el espejo local */ }
  }

  private espejo(clave: string): string | null {
    try { return localStorage.getItem(`oficina_pref:${clave}`); } catch { return null; }
  }

  leer(clave: string): string | null {
    return this._prefs()[clave] ?? this.espejo(clave);
  }

  async guardar(clave: string, valor: string): Promise<void> {
    this._prefs.update((p) => ({ ...p, [clave]: valor }));
    try { localStorage.setItem(`oficina_pref:${clave}`, valor); } catch { /* sin storage */ }
    try {
      await this.supabase.client.rpc('set_mi_oficina_pref', { p_clave: clave, p_valor: valor });
    } catch { /* queda en el espejo; se reintenta en la próxima acción */ }
  }
}
