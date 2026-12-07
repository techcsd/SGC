import { Injectable, inject } from '@angular/core';
import { PreloadingStrategy, Route } from '@angular/router';
import { Observable, from, of } from 'rxjs';
import { mergeMap } from 'rxjs/operators';
import { UserService } from './services/user.service';

/** Ruta de primer nivel (hija del Shell) → módulo de permisos que la habilita. Sin entrada = de todos. */
export const MODULO_POR_RUTA: Record<string, string> = {
  inventario: 'inventario',
  admin: 'admin',
  flota: 'flota',
  bitacora: 'bitacora',
  documentos: 'documentos',
  compras: 'compras',
  rrhh: 'rrhh',
  proyectos: 'proyectos',
  legal: 'legal',
  reuniones: 'reuniones',
  tecnologia: 'tecnologia',
};

/** Rutas que no se precargan (se usan de vez en cuando). */
const NUNCA = new Set(['practica', 'demo', 'herramientas']);

/** Módulo de permisos de una ruta (primer segmento) o null si es de todos. */
export function moduloDeRuta(path: string | undefined): string | null {
  const primero = (path ?? '').split('/')[0];
  return MODULO_POR_RUTA[primero] ?? null;
}

/** Espera a que el navegador esté ocioso (máx. 4 s) para no competir con lo que el usuario acaba de pedir. */
function esperarOcio(): Promise<void> {
  return new Promise((resolve) => {
    const w = globalThis as unknown as { requestIdleCallback?: (cb: () => void, o?: { timeout: number }) => void };
    if (typeof w.requestIdleCallback === 'function') w.requestIdleCallback(() => resolve(), { timeout: 4000 });
    else setTimeout(resolve, 1500);
  });
}

/**
 * EG4 — precarga en reposo SOLO los módulos que el usuario puede ver (por permiso). Precarga el archivo de
 * rutas del módulo (`loadChildren`, liviano); cada pantalla sigue siendo perezosa. Con el módulo ya
 * descargado, el primer clic no espera la descarga del código.
 */
@Injectable({ providedIn: 'root' })
export class PreloadPorPermiso implements PreloadingStrategy {
  private user = inject(UserService);

  preload(route: Route, load: () => Observable<unknown>): Observable<unknown> {
    if (!route.loadChildren) return of(null);
    const path = route.path ?? '';
    if (NUNCA.has(path.split('/')[0])) return of(null);
    const modulo = moduloDeRuta(path);
    if (modulo && !this.user.hasModulo(modulo)) return of(null);
    return from(esperarOcio()).pipe(mergeMap(() => load()));
  }
}
