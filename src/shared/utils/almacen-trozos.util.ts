import { InjectionToken } from '@angular/core';

/** EO6 — dónde esperan los trozos de audio hasta subirse (IndexedDB; en memoria si no hay). */
export interface SesionGrabacion { grabacionId: string; reunionId: string; segundos: number; partes?: number }
export interface ParteGuardada { orden: number; blob: Blob; segundos: number }
export interface AlmacenTrozos {
  agregar(g: string, orden: number, blob: Blob, segundos: number): Promise<void>;
  partes(g: string): Promise<ParteGuardada[]>;
  borrarParte(g: string, orden: number): Promise<void>;
  guardarSesion(s: SesionGrabacion): Promise<void>;
  sesion(reunionId: string): Promise<SesionGrabacion | null>;
  borrarSesion(reunionId: string): Promise<void>;
}

interface Trozo { g: string; orden: number; blob: Blob; segundos: number }
const unir = (trozos: Trozo[]): ParteGuardada[] => [...new Set(trozos.map((t) => t.orden))].sort((a, b) => a - b).map((orden) => {
  const suyos = trozos.filter((t) => t.orden === orden);
  return { orden, blob: new Blob(suyos.map((t) => t.blob), { type: 'audio/webm' }), segundos: Math.max(...suyos.map((t) => t.segundos)) };
});

export function almacenEnMemoria(): AlmacenTrozos {
  let trozos: Trozo[] = [];
  const sesiones = new Map<string, SesionGrabacion>();
  return {
    async agregar(g, orden, blob, segundos) { trozos.push({ g, orden, blob, segundos }); },
    async partes(g) { return unir(trozos.filter((t) => t.g === g)); },
    async borrarParte(g, orden) { trozos = trozos.filter((t) => t.g !== g || t.orden !== orden); },
    async guardarSesion(s) { sesiones.set(s.reunionId, { ...s }); },
    async sesion(r) { return sesiones.get(r) ?? null; },
    async borrarSesion(r) { sesiones.delete(r); },
  };
}

function almacenIndexedDb(): AlmacenTrozos {
  if (typeof indexedDB === 'undefined') return almacenEnMemoria();
  let db: Promise<IDBDatabase> | null = null;
  const abrir = () => db ??= new Promise((ok, mal) => {
    const req = indexedDB.open('sgc-grabadora', 1);
    req.onupgradeneeded = () => {
      req.result.createObjectStore('trozos', { autoIncrement: true }).createIndex('g', 'g');
      req.result.createObjectStore('sesiones', { keyPath: 'reunionId' });
    };
    req.onsuccess = () => ok(req.result);
    req.onerror = () => mal(req.error);
  });
  const tx = async <T>(store: string, modo: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T> | void): Promise<T> => {
    const t = (await abrir()).transaction(store, modo);
    const req = fn(t.objectStore(store));
    return new Promise((ok, mal) => {
      t.oncomplete = () => ok((req ? req.result : undefined) as T);
      t.onerror = () => mal(t.error);
      t.onabort = () => mal(t.error);
    });
  };
  const trozosDe = (g: string) => tx<Trozo[]>('trozos', 'readonly', (s) => s.index('g').getAll(g));
  return {
    agregar: (g, orden, blob, segundos) => tx<void>('trozos', 'readwrite', (s) => { s.add({ g, orden, blob, segundos }); }),
    async partes(g) { return unir(await trozosDe(g)); },
    borrarParte: (g, orden) => tx<void>('trozos', 'readwrite', (s) => {
      const cursor = s.index('g').openCursor(g);
      cursor.onsuccess = () => {
        const c = cursor.result;
        if (!c) return;
        if ((c.value as Trozo).orden === orden) c.delete();
        c.continue();
      };
    }),
    guardarSesion: (se) => tx<void>('sesiones', 'readwrite', (s) => { s.put(se); }),
    sesion: async (r) => (await tx<SesionGrabacion | undefined>('sesiones', 'readonly', (s) => s.get(r))) ?? null,
    borrarSesion: (r) => tx<void>('sesiones', 'readwrite', (s) => { s.delete(r); }),
  };
}

export const ALMACEN_TROZOS = new InjectionToken<AlmacenTrozos>('ALMACEN_TROZOS', { providedIn: 'root', factory: almacenIndexedDb });
