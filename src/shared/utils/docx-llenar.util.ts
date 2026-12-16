// EJ6 — Llena el .docx ORIGINAL (mismo formato, mismas páginas): cada espacio `____` (3+ guiones bajos) se reemplaza, EN ORDEN DE
// APARICIÓN, por el valor que le toca. Un valor vacío/null deja la raya como estaba (p. ej. líneas de firma).
// Trabaja sobre word/document.xml sin tocar estilos: un espacio puede venir partido en varios <w:r>/<w:t>; el valor se escribe en el
// primer nodo que lo toca y se borran las rayas de los demás. Sin DOM: solo texto, para que corra igual en el navegador, en vitest y en una edge.
import JSZip from 'jszip';

const RE_PARRAFO = /<w:p[ >][\s\S]*?<\/w:p>/g;
const RE_NODO_T = /<w:t((?:\s[^>]*)?)>([\s\S]*?)<\/w:t>/g;
// Tabuladores y saltos entre dos textos separan dos huecos distintos (líneas de firma «____⇥⇥____»).
const RE_TOKEN = /<w:t((?:\s[^>]*)?)>([\s\S]*?)<\/w:t>|<w:tab\/>|<w:br\/>|<w:cr\/>/g;
const RE_HUECO = /_{3,}/g;

function escXml(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}
function unescXml(v: string): string {
  return v.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&');
}

interface Nodo { ini: number; fin: number; attrs: string; texto: string }

/** Rellena los huecos de un document.xml. Devuelve el XML nuevo y cuántos huecos había. */
export function llenarHuecosXml(xml: string, valores: (string | null | undefined)[]): { xml: string; huecos: number } {
  let contador = 0;
  const salida = xml.replace(RE_PARRAFO, (parrafo) => {
    const nodos: Nodo[] = [];
    const offs: number[] = [];
    let completo = '';
    for (const m of parrafo.matchAll(RE_TOKEN)) {
      if (m[0].startsWith('<w:t>') || m[0].startsWith('<w:t ')) { // OJO: «<w:tab/>» también empieza con «<w:t»
        const texto = unescXml(m[2] ?? '');
        nodos.push({ ini: m.index!, fin: m.index! + m[0].length, attrs: m[1] ?? '', texto });
        offs.push(completo.length);
        completo += texto;
      } else {
        completo += '	'; // separador virtual: no pertenece a ningún nodo
      }
    }
    if (!nodos.length) return parrafo;
    if (!RE_HUECO.test(completo)) { RE_HUECO.lastIndex = 0; return parrafo; }
    RE_HUECO.lastIndex = 0;

    const nuevos = nodos.map((n) => n.texto.split(''));
    const marcados = nodos.map(() => false);

    for (const m of completo.matchAll(RE_HUECO)) {
      const idx = contador++;
      const v = valores[idx];
      if (v == null || String(v).trim() === '') continue; // se deja la raya
      const ini = m.index!;
      const fin = ini + m[0].length;
      let primero = true;
      for (let k = 0; k < nodos.length; k++) {
        const a = Math.max(ini, offs[k]);
        const b = Math.min(fin, offs[k] + nodos[k].texto.length);
        if (a >= b) continue;
        const la = a - offs[k];
        const lb = b - offs[k];
        for (let c = la; c < lb; c++) nuevos[k][c] = '';
        if (primero) { nuevos[k][la] = String(v); primero = false; }
        marcados[k] = true;
      }
    }

    // Reconstruye el párrafo de atrás hacia adelante para no mover offsets.
    let out = parrafo;
    for (let k = nodos.length - 1; k >= 0; k--) {
      if (!marcados[k]) continue;
      const n = nodos[k];
      const attrs = /xml:space=/.test(n.attrs) ? n.attrs : `${n.attrs} xml:space="preserve"`;
      out = out.slice(0, n.ini) + `<w:t${attrs}>${escXml(nuevos[k].join(''))}</w:t>` + out.slice(n.fin);
    }
    return out;
  });
  return { xml: salida, huecos: contador };
}

/** Cuántos espacios `____` tiene el Word. */
export function contarHuecosXml(xml: string): number {
  return llenarHuecosXml(xml, []).huecos;
}

/** Llena un .docx completo y devuelve los bytes del .docx nuevo (listo para descargar o subir). */
export async function llenarDocx(docx: ArrayBuffer | Uint8Array, valores: (string | null | undefined)[]): Promise<Uint8Array> {
  const zip = await JSZip.loadAsync(docx);
  const archivo = zip.file('word/document.xml');
  if (!archivo) throw new Error('El archivo no parece un Word (.docx) válido.');
  const xml = await archivo.async('string');
  const { xml: nuevo } = llenarHuecosXml(xml, valores);
  zip.file('word/document.xml', nuevo);
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

export async function contarHuecosDocx(docx: ArrayBuffer | Uint8Array): Promise<number> {
  const zip = await JSZip.loadAsync(docx);
  const archivo = zip.file('word/document.xml');
  if (!archivo) throw new Error('El archivo no parece un Word (.docx) válido.');
  return contarHuecosXml(await archivo.async('string'));
}

/** Texto plano (para pruebas y vista rápida). */
export async function textoPlanoDocx(docx: ArrayBuffer | Uint8Array): Promise<string> {
  const zip = await JSZip.loadAsync(docx);
  const xml = (await zip.file('word/document.xml')!.async('string'));
  return [...xml.matchAll(RE_PARRAFO)].map((p) => [...p[0].matchAll(RE_NODO_T)].map((m) => unescXml(m[2])).join('')).join('\n');
}
