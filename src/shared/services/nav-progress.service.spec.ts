import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { NavigationCancel, NavigationEnd, NavigationStart, RouteConfigLoadEnd, RouteConfigLoadStart } from '@angular/router';
import { NAV_PROGRESS_MAX_MS, NAV_PROGRESS_RETRASO_MS, NavProgressService } from './nav-progress.service';

/** Servicio sin Router real: se arma el estado interno a mano (señal mínima). */
function servicio(): NavProgressService {
  const svc = Object.create(NavProgressService.prototype) as NavProgressService;
  let v = false;
  const sig = Object.assign(() => v, { set: (x: boolean) => { v = x; } });
  Object.assign(svc, { pendientes: 0, retraso: null, seguro: null, _navegando: sig, navegando: () => v });
  return svc;
}

describe('NavProgressService', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('una navegación rápida (<150 ms) no muestra indicador', () => {
    const s = servicio();
    s.alEvento(new NavigationStart(1, '/x'));
    vi.advanceTimersByTime(NAV_PROGRESS_RETRASO_MS - 10);
    s.alEvento(new NavigationEnd(1, '/x', '/x'));
    vi.advanceTimersByTime(500);
    expect(s.navegando()).toBe(false);
  });

  it('una navegación lenta muestra el indicador y se apaga al terminar', () => {
    const s = servicio();
    s.alEvento(new NavigationStart(1, '/x'));
    vi.advanceTimersByTime(NAV_PROGRESS_RETRASO_MS + 1);
    expect(s.navegando()).toBe(true);
    s.alEvento(new NavigationEnd(1, '/x', '/x'));
    expect(s.navegando()).toBe(false);
  });

  it('la descarga lazy del módulo no apaga el indicador; la navegación cancelada sí', () => {
    const s = servicio();
    s.alEvento(new NavigationStart(2, '/m'));
    s.alEvento(new RouteConfigLoadStart({}));
    vi.advanceTimersByTime(NAV_PROGRESS_RETRASO_MS + 1);
    expect(s.navegando()).toBe(true);
    s.alEvento(new RouteConfigLoadEnd({}));
    expect(s.navegando()).toBe(true); // la navegación sigue en curso
    s.alEvento(new NavigationCancel(2, '/m', 'x'));
    expect(s.navegando()).toBe(false);
  });

  it('el seguro apaga el indicador si nunca llega el fin', () => {
    const s = servicio();
    s.alEvento(new NavigationStart(3, '/z'));
    vi.advanceTimersByTime(NAV_PROGRESS_MAX_MS + 1);
    expect(s.navegando()).toBe(false);
  });
});
