/**
 * ED8 — pone un TOPE de tiempo a una carga: si no responde en `ms`, rechaza con un Error de «tiempo agotado»
 * (la pantalla pasa de esqueleto infinito a `app-error-state` con «Reintentar»). No cancela la petición original.
 */
export class TiempoAgotadoError extends Error {
  constructor(ms: number) {
    super(`La carga tardó más de ${Math.round(ms / 1000)} s sin responder.`);
    this.name = 'TiempoAgotadoError';
  }
}

export function conTope<T>(promesa: Promise<T>, ms = 12_000): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const t = setTimeout(() => reject(new TiempoAgotadoError(ms)), ms);
    promesa.then(
      (v) => { clearTimeout(t); resolve(v); },
      (e) => { clearTimeout(t); reject(e); },
    );
  });
}
