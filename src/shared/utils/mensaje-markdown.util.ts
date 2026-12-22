/**
 * EM13 — los informes del agente llegan como markdown (`## Título`, listas, tablas). El chat no lo interpretaba y se veía
 * `##` y `|---|`. Aquí se convierte a bloques que el chat pinta con etiquetas normales (sin innerHTML: nada se inyecta).
 */
export type BloqueMd =
  | { t: 'h2' | 'h3'; texto: string }
  | { t: 'p'; texto: string }
  | { t: 'ul'; items: string[] }
  | { t: 'tabla'; cabecera: string[]; filas: string[][] };

const celdas = (l: string) => l.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());

/** ¿Parece un informe en markdown (y no un mensaje normal que casualmente lleva un `-`)? */
export function pareceMarkdown(texto: string | null | undefined): boolean {
  if (!texto) return false;
  return /^#{2,3} /m.test(texto) || /^\|.+\|\s*\n\|[-\s|:]+\|/m.test(texto);
}

export function parsearMarkdown(texto: string): BloqueMd[] {
  const out: BloqueMd[] = [];
  const lineas = texto.replace(/\r/g, '').split('\n');
  let i = 0;
  while (i < lineas.length) {
    const l = lineas[i].trimEnd();
    if (!l.trim()) { i++; continue; }
    if (l.startsWith('### ')) { out.push({ t: 'h3', texto: l.slice(4) }); i++; continue; }
    if (l.startsWith('## ')) { out.push({ t: 'h2', texto: l.slice(3) }); i++; continue; }
    if (l.startsWith('|')) {
      const filas: string[][] = [];
      while (i < lineas.length && lineas[i].trim().startsWith('|')) {
        if (!/^\|[-\s|:]+\|$/.test(lineas[i].trim())) filas.push(celdas(lineas[i]));
        i++;
      }
      if (filas.length) out.push({ t: 'tabla', cabecera: filas[0], filas: filas.slice(1) });
      continue;
    }
    if (l.startsWith('- ')) {
      const items: string[] = [];
      while (i < lineas.length && lineas[i].trimStart().startsWith('- ')) { items.push(lineas[i].trim().slice(2)); i++; }
      out.push({ t: 'ul', items });
      continue;
    }
    const parrafo: string[] = [];
    while (i < lineas.length && lineas[i].trim() && !/^(#{2,3} |\||- )/.test(lineas[i].trim())) { parrafo.push(lineas[i].trim()); i++; }
    out.push({ t: 'p', texto: parrafo.join(' ') });
  }
  return out;
}
