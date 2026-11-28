// EB-F8 — liberación de recursos de la escena 3D, sin dependencia de three (se testea con objetos falsos).
// Regla: todo lo que la escena crea (geometrías, materiales, texturas, renderer, listeners, rAF) se libera aquí.

export interface Liberable {
  dispose(): void;
}

interface NodoEscena {
  geometry?: Liberable;
  material?: unknown;
  children?: NodoEscena[];
}

const CLAVES_TEXTURA = ['map', 'emissiveMap', 'normalMap', 'roughnessMap', 'metalnessMap', 'alphaMap', 'aoMap', 'envMap', 'lightMap', 'bumpMap'];

function liberarMaterial(m: unknown, vistos: Set<unknown>): void {
  if (!m || vistos.has(m)) return;
  vistos.add(m);
  const mat = m as Record<string, unknown> & Partial<Liberable>;
  for (const k of CLAVES_TEXTURA) {
    const t = mat[k] as Partial<Liberable> | null | undefined;
    if (t && typeof t.dispose === 'function' && !vistos.has(t)) {
      vistos.add(t);
      t.dispose();
    }
  }
  mat.dispose?.();
}

/** Recorre el árbol y libera geometrías, materiales y sus texturas (cada recurso una sola vez). Devuelve cuántos liberó. */
export function liberarArbol(raiz: NodoEscena): number {
  const vistos = new Set<unknown>();
  let n = 0;
  const visitar = (o: NodoEscena): void => {
    if (o.geometry && !vistos.has(o.geometry)) {
      vistos.add(o.geometry);
      o.geometry.dispose();
      n++;
    }
    if (o.material) {
      const ms = Array.isArray(o.material) ? o.material : [o.material];
      for (const m of ms) {
        if (m && !vistos.has(m)) n++;
        liberarMaterial(m, vistos);
      }
    }
    o.children?.forEach(visitar);
  };
  visitar(raiz);
  return n;
}

/** Acumula recursos y listeners; `dispose()` es idempotente y los libera en orden inverso al de registro. */
export class Disposer {
  private tareas: (() => void)[] = [];
  private _liberado = false;

  get liberado(): boolean {
    return this._liberado;
  }

  /** Registra un recurso con dispose() y lo devuelve (para encadenar en la creación). */
  add<T extends Liberable>(recurso: T): T {
    this.tareas.push(() => recurso.dispose());
    return recurso;
  }

  /** Registra una acción de limpieza arbitraria. */
  alLiberar(fn: () => void): void {
    this.tareas.push(fn);
  }

  /** addEventListener con su removeEventListener garantizado. */
  escuchar(destino: EventTarget, tipo: string, fn: EventListenerOrEventListenerObject, opts?: AddEventListenerOptions | boolean): void {
    destino.addEventListener(tipo, fn, opts);
    this.tareas.push(() => destino.removeEventListener(tipo, fn, opts));
  }

  get pendientes(): number {
    return this.tareas.length;
  }

  dispose(): void {
    if (this._liberado) return;
    this._liberado = true;
    for (const t of this.tareas.reverse()) {
      try {
        t();
      } catch {
        // seguimos liberando el resto aunque una falle
      }
    }
    this.tareas = [];
  }
}
