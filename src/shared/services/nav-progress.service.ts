import { Injectable, inject, signal } from '@angular/core';
import {
  Event as RouterEvent,
  NavigationCancel,
  NavigationEnd,
  NavigationError,
  NavigationStart,
  RouteConfigLoadEnd,
  RouteConfigLoadStart,
  Router,
} from '@angular/router';

/** Cuánto debe tardar una navegación para mostrar el indicador (evita parpadeos en las rápidas). */
export const NAV_PROGRESS_RETRASO_MS = 150;
/** Seguro: si por algún motivo no llega el fin de navegación, el indicador se apaga solo. */
export const NAV_PROGRESS_MAX_MS = 20_000;

/**
 * EG4 — «navegando…»: verdadero cuando un cambio de pantalla (o la descarga del módulo, lazy) tarda más de
 * 150 ms. Antes la pantalla vieja se quedaba quieta sin aviso mientras bajaba el código del módulo, y se
 * sentía colgado. El shell pinta un indicador con el skeleton común mientras esto es true.
 */
@Injectable({ providedIn: 'root' })
export class NavProgressService {
  private router = inject(Router);

  private _navegando = signal(false);
  readonly navegando = this._navegando.asReadonly();

  private pendientes = 0;
  private retraso: ReturnType<typeof setTimeout> | null = null;
  private seguro: ReturnType<typeof setTimeout> | null = null;

  constructor() {
    this.router.events.subscribe((e) => this.alEvento(e));
  }

  /** Separado del subscribe para poder probarlo sin Router real. */
  alEvento(e: RouterEvent) {
    if (e instanceof NavigationStart || e instanceof RouteConfigLoadStart) {
      this.iniciar();
    } else if (
      e instanceof RouteConfigLoadEnd ||
      e instanceof NavigationEnd ||
      e instanceof NavigationCancel ||
      e instanceof NavigationError
    ) {
      this.terminar(e instanceof RouteConfigLoadEnd);
    }
  }

  private iniciar() {
    this.pendientes++;
    if (!this.retraso && !this._navegando()) {
      this.retraso = setTimeout(() => {
        this.retraso = null;
        if (this.pendientes > 0) this._navegando.set(true);
      }, NAV_PROGRESS_RETRASO_MS);
    }
    if (!this.seguro) {
      this.seguro = setTimeout(() => this.apagar(), NAV_PROGRESS_MAX_MS);
    }
  }

  /** `soloCarga`: terminó la descarga lazy del módulo, pero la navegación sigue en curso. */
  private terminar(soloCarga: boolean) {
    this.pendientes = Math.max(0, this.pendientes - 1);
    if (!soloCarga || this.pendientes === 0) {
      if (!soloCarga) this.pendientes = 0;
      this.apagarSiNada();
    }
  }

  private apagarSiNada() {
    if (this.pendientes === 0) this.apagar();
  }

  private apagar() {
    this.pendientes = 0;
    if (this.retraso) { clearTimeout(this.retraso); this.retraso = null; }
    if (this.seguro) { clearTimeout(this.seguro); this.seguro = null; }
    this._navegando.set(false);
  }
}
