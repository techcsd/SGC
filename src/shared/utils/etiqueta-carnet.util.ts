// EJ5 — Etiqueta simple del personal de obra (2×1 pulgadas = 51×25 mm) para impresora de etiquetas o para hoja carta 3×10.
// Reglas de negocio (Xaviel, 16-dic-2026): lleva SOLO QR, nombre, obra, documento y código CSD-######.
// NUNCA lleva «Constructora SD», logo, dorso, foto, cargo ni nacionalidad: si la persona hace algo en la calle con la
// etiqueta puesta, no debe poder relacionarse con la empresa. Por eso el QR codifica SOLO el número (no una URL).

export type ModoEtiqueta = 'etiqueta' | 'etiquetas_carta';

export interface EtiquetaDatos {
  nombre: string;
  obra: string;
  documento: string;
  /** `CSD-######` (también es el contenido del QR). */
  codigo: string;
  /** Data URL del QR (ya generado por quien llama). */
  qr: string;
}

export const ETIQUETA_ANCHO_MM = 51;
export const ETIQUETA_ALTO_MM = 25;
export const ETIQUETAS_POR_HOJA = 30; // 3 columnas × 10 filas en carta

function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** El nombre baja de 3,2 mm a 2,4 mm según el largo, para que quepa en 2 líneas en ~26 mm. */
export function tamanoNombreMm(nombre: string): number {
  const n = nombre.trim().length;
  if (n <= 16) return 3.2;
  if (n <= 24) return 2.9;
  if (n <= 32) return 2.6;
  return 2.4;
}

/** Lo que codifica el QR de la etiqueta: solo el número de carnet. */
export function contenidoQrEtiqueta(carnetNumero: string | null | undefined): string {
  return (carnetNumero ?? '').trim();
}

function celda(d: EtiquetaDatos | null): string {
  if (!d) return '<div class="et et--vacia"></div>';
  return `<div class="et">
    ${d.qr ? `<img class="et-qr" src="${d.qr}" alt="">` : ''}
    <div class="et-txt">
      <div class="et-nom" style="font-size:${tamanoNombreMm(d.nombre)}mm">${esc(d.nombre)}</div>
      <div class="et-lin">${esc(d.obra)}</div>
      <div class="et-lin">${esc(d.documento)}</div>
      <div class="et-cod">${esc(d.codigo)}</div>
    </div>
  </div>`;
}

const ESTILOS_COMUNES = `
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body { font-family: Arial, Helvetica, sans-serif; background: #fff; color: #000; }
  .et { width: ${ETIQUETA_ANCHO_MM}mm; height: ${ETIQUETA_ALTO_MM}mm; padding: 2mm; display: flex; gap: 1.6mm; align-items: center; overflow: hidden;
        break-inside: avoid; page-break-inside: avoid; }
  .et-qr { width: 21mm; height: 21mm; flex-shrink: 0; image-rendering: pixelated; }
  .et-txt { flex: 1; min-width: 0; display: flex; flex-direction: column; justify-content: center; gap: .5mm; }
  .et-nom { font-weight: 700; line-height: 1.1; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; word-break: break-word; }
  .et-lin { font-size: 2.1mm; line-height: 1.15; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .et-cod { font-size: 2.8mm; font-weight: 800; letter-spacing: .1mm; margin-top: .4mm; }
`;

/**
 * HTML de impresión.
 *  - `etiqueta`: una página de 51×25 mm (sin márgenes) por etiqueta, para impresora de etiquetas.
 *  - `etiquetas_carta`: hoja carta con rejilla 3×10 (30 casillas); `inicio` (1–30) deja vacías las casillas anteriores
 *    (para reaprovechar una hoja ya usada). Si hay más de 30, sigue en otra hoja.
 *  - `copias` (1–10): repite cada etiqueta (EL1, varias personas × varias copias).
 */
export const COPIAS_MAX = 10;

/** EL1 — repite cada persona `copias` veces SEGUIDAS (A, A, A, B, B, B). Copias fuera de 1–10 se ajustan. */
export function repetirCopias<T>(items: readonly T[], copias = 1): T[] {
  const n = Math.min(Math.max(Math.floor(copias) || 1, 1), COPIAS_MAX);
  return items.flatMap((it) => Array.from({ length: n }, () => it));
}

export function construirHtmlEtiquetas(items: EtiquetaDatos[], modo: ModoEtiqueta, inicio = 1, copias = 1): string {
  items = repetirCopias(items, copias);
  const titulo = 'Etiquetas';
  let estilos: string;
  let cuerpo: string;
  if (modo === 'etiqueta') {
    estilos = `@page { size: ${ETIQUETA_ANCHO_MM}mm ${ETIQUETA_ALTO_MM}mm; margin: 0; }
      ${ESTILOS_COMUNES}
      .pag { width: ${ETIQUETA_ANCHO_MM}mm; height: ${ETIQUETA_ALTO_MM}mm; page-break-after: always; break-after: page; }
      .pag:last-child { page-break-after: auto; break-after: auto; }`;
    cuerpo = items.map((d) => `<div class="pag">${celda(d)}</div>`).join('');
  } else {
    const saltar = Math.min(Math.max(Math.floor(inicio) || 1, 1), ETIQUETAS_POR_HOJA) - 1;
    const celdas: (EtiquetaDatos | null)[] = [...Array.from({ length: saltar }, () => null), ...items];
    const hojas: (EtiquetaDatos | null)[][] = [];
    for (let i = 0; i < celdas.length; i += ETIQUETAS_POR_HOJA) hojas.push(celdas.slice(i, i + ETIQUETAS_POR_HOJA));
    if (!hojas.length) hojas.push([]);
    // Carta: 215,9 × 279,4 mm. Rejilla 3 × 51 = 153 mm (márgenes laterales 31,45) y 10 × 25 = 250 mm (márgenes 14,7).
    estilos = `@page { size: letter; margin: 14.7mm 31.45mm; }
      ${ESTILOS_COMUNES}
      .hoja { display: grid; grid-template-columns: repeat(3, ${ETIQUETA_ANCHO_MM}mm); grid-auto-rows: ${ETIQUETA_ALTO_MM}mm; page-break-after: always; break-after: page; }
      .hoja:last-child { page-break-after: auto; break-after: auto; }
      .et--vacia { visibility: hidden; }`;
    cuerpo = hojas.map((h) => `<div class="hoja">${h.map((d) => celda(d)).join('')}</div>`).join('');
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>${titulo}</title><style>${estilos}</style></head><body>${cuerpo}
    <script>window.onload=function(){setTimeout(function(){window.print();},300);};</script></body></html>`;
}
