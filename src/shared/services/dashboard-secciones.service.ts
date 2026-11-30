import { Injectable, computed, effect, inject, signal } from '@angular/core';
import { PreferenciasService } from './preferencias.service';
import { ToastService } from './toast.service';
import { I18nService } from '../i18n/i18n.service';
import { SECCIONES_DASHBOARD, SeccionDashboardId, espejoLocal, normalizarOcultos } from '../utils/dashboard-secciones.util';

/**
 * EC2 — qué secciones del Dashboard oculta esta persona. La verdad vive en `usuario_preferencias.dashboard_ocultos`
 * (sigue a la persona entre dispositivos); `localStorage` es solo un espejo para pintar sin parpadeo antes de que lleguen
 * las preferencias. Por defecto todo visible.
 */
@Injectable({ providedIn: 'root' })
export class DashboardSeccionesService {
  private prefs = inject(PreferenciasService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  private _ocultos = signal<SeccionDashboardId[]>(espejoLocal.leer());
  ocultos = this._ocultos.asReadonly();
  /** Secciones ocultas con su título, en el orden del Dashboard (para la fila «Secciones ocultas»). */
  listaOcultas = computed(() => SECCIONES_DASHBOARD.filter((s) => this._ocultos().includes(s.id)));

  /** Cuando llegan las preferencias del servidor, mandan sobre el espejo local. */
  private sincronizar = effect(() => {
    const p = this.prefs.prefs();
    if (!p || !Array.isArray(p.dashboard_ocultos)) return;
    const del = normalizarOcultos(p.dashboard_ocultos);
    this._ocultos.set(del);
    espejoLocal.guardar(del);
  });

  esVisible(id: SeccionDashboardId): boolean {
    return !this._ocultos().includes(id);
  }

  async ocultar(id: SeccionDashboardId): Promise<void> {
    await this.fijar([...this._ocultos().filter((x) => x !== id), id]);
  }

  async mostrar(id: SeccionDashboardId): Promise<void> {
    await this.fijar(this._ocultos().filter((x) => x !== id));
  }

  private async fijar(nuevo: SeccionDashboardId[]): Promise<void> {
    const previo = this._ocultos();
    this._ocultos.set(nuevo); // optimista: la sección desaparece/aparece al instante
    espejoLocal.guardar(nuevo);
    try {
      await this.prefs.set('dashboard_ocultos', JSON.stringify(nuevo));
    } catch (e) {
      this._ocultos.set(previo);
      espejoLocal.guardar(previo);
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar'));
    }
  }
}
