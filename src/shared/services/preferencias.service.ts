import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** BS3 — preferencias del usuario (Configuración). El idioma vive en usuarios.idioma
 *  (canónico, compartido con la app); el resto en usuario_preferencias. */
export interface MisPreferencias {
  idioma: 'es' | 'en' | 'ht';
  tema: 'claro' | 'oscuro' | 'sistema';
  densidad: 'compacta' | 'normal' | 'comoda';
  tamano_letra: 'pequena' | 'normal' | 'grande';
  modulo_inicio: string | null;
  idioma_elegido_at: string | null;
  /** DG8 — Compa flotante (burbuja → ventana) visible en todo el sistema. Default true. */
  compa_flotante: boolean;
  /** DG8 — si está en true, la posición/tamaño de la ventana se recuerdan en localStorage. */
  compa_flotante_recordar_posicion: boolean;
  /** EC2 — ids de secciones del Dashboard que la persona ocultó (lista cerrada; vacío = todo visible). */
  dashboard_ocultos: string[];
  /** EC5 — animación junto al título de cada pantalla. Default true. */
  animaciones_cabecera: boolean;
}

export type ClavePreferencia =
  | 'idioma' | 'tema' | 'densidad' | 'tamano_letra' | 'modulo_inicio'
  | 'compa_flotante' | 'compa_flotante_recordar_posicion' | 'dashboard_ocultos' | 'animaciones_cabecera';

/**
 * BS3 — servicio de preferencias de Configuración. Lee/escribe vía RPCs
 * `mis_preferencias()` / `set_mi_preferencia(clave, valor)` (RLS: solo el propio
 * usuario). Cachea la última lectura en un signal para la UI.
 */
@Injectable({ providedIn: 'root' })
export class PreferenciasService {
  private supabase = inject(SupabaseService);

  private _prefs = signal<MisPreferencias | null>(null);
  prefs = this._prefs.asReadonly();

  private enVuelo: Promise<MisPreferencias | null> | null = null;
  private cargadoEn = 0;

  /** EH13 — varios componentes la piden al arrancar: una sola llamada en vuelo y 15 s de cache (`forzar` la salta). */
  async cargar(forzar = false): Promise<MisPreferencias | null> {
    if (this.enVuelo) return this.enVuelo;
    if (!forzar && this._prefs() && Date.now() - this.cargadoEn < 15_000) return this._prefs();
    this.enVuelo = (async () => {
      try {
        const { data, error } = await this.supabase.client.rpc('mis_preferencias');
        if (error) throw new Error(error.message);
        const p = (data ?? null) as MisPreferencias | null;
        this._prefs.set(p);
        this.cargadoEn = Date.now();
        return p;
      } finally {
        this.enVuelo = null;
      }
    })();
    return this.enVuelo;
  }

  async set(clave: ClavePreferencia, valor: string): Promise<void> {
    const { data, error } = await this.supabase.client.rpc('set_mi_preferencia', {
      p_clave: clave,
      p_valor: valor,
    });
    if (error) throw new Error(error.message);
    if (data) this._prefs.set(data as MisPreferencias);
  }
}
