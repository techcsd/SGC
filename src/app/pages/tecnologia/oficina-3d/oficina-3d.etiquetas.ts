/** EG10 — evita que las etiquetas flotantes (CSS2D) se encimen en pantalla. Lógica pura (se prueba sin WebGL). */
export interface CajaEtiqueta {
  id: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Devuelve cuántos píxeles bajar (dy > 0) cada etiqueta para que ninguna choque con otra. Voraz: ordena de arriba
 * a abajo y, si una etiqueta se encima con otra ya colocada, la baja justo debajo de ella (`sep` px de aire).
 */
export function desplazarEtiquetas(cajas: readonly CajaEtiqueta[], sep = 4): Map<string, number> {
  const out = new Map<string, number>();
  const colocadas: CajaEtiqueta[] = [];
  const orden = [...cajas].sort((a, b) => a.y - b.y || a.x - b.x);
  for (const c of orden) {
    let y = c.y;
    let movio = true;
    let guardia = 0;
    while (movio && guardia++ < 20) {
      movio = false;
      for (const o of colocadas) {
        const chocaX = c.x < o.x + o.w && o.x < c.x + c.w;
        const chocaY = y < o.y + o.h + sep && o.y < y + c.h + sep;
        if (chocaX && chocaY) {
          y = o.y + o.h + sep;
          movio = true;
        }
      }
    }
    out.set(c.id, y - c.y);
    colocadas.push({ ...c, y });
  }
  return out;
}
