import { PersonalObra, NACIONALIDAD_LABEL } from '../../../../shared/models/personal-obra.model';

// EL1 — HTML de impresión del carnet (CR80 85,6×54 mm) como funciones puras: lo usa el componente del expediente
// (una persona) y el lote de varias personas desde la lista de Personal de obra.

export type ModoImpresion = 'carta' | 'cr80' | 'lote' | 'hoja8' | 'etiqueta' | 'etiquetas_carta';

/** Escapa texto de usuario antes de meterlo en el HTML de impresión. */
export function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function iniciales(p: PersonalObra): string {
  const n = (p.nombre ?? '').trim().charAt(0);
  const a = (p.apellido ?? '').trim().charAt(0);
  return (n + a).toUpperCase() || n.toUpperCase() || '?';
}

export function estilosCarnet(modo: ModoImpresion, papel: 'letter' | 'A4'): string {
  const pagina =
    modo === 'cr80'
      ? '@page { size: 85.6mm 53.98mm; margin: 0; }'
      : `@page { size: ${papel === 'A4' ? 'A4' : 'letter'}; margin: ${modo === 'hoja8' ? '8mm' : '12mm'}; }`;
  return `
    * { box-sizing: border-box; margin: 0; padding: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { font-family: 'Inter', Arial, Helvetica, sans-serif; background: #fff; color: #1a1a1a; }
    ${pagina}
    .card { position: relative; width: 85.6mm; height: 53.98mm; background: #fff; border-radius: 3mm; overflow: hidden;
            border: .2mm solid #bbb; break-inside: avoid; page-break-inside: avoid; flex-shrink: 0; }
    .foto { position: absolute; left: 3.5mm; top: 3.5mm; width: 22mm; height: 29mm; border-radius: 1.5mm; object-fit: cover; background: #eef1f4; }
    .ini { position: absolute; left: 3.5mm; top: 3.5mm; width: 22mm; height: 29mm; border-radius: 1.5mm; background: #1e3a5f; color: #fff;
           display: flex; align-items: center; justify-content: center; font-size: 10mm; font-weight: 700; }
    .info { position: absolute; left: 28.5mm; right: 3.5mm; top: 3.5mm; }
    .nom { font-size: 3.8mm; font-weight: 700; line-height: 1.15; margin-bottom: 1.4mm; color: #121212; }
    .row { font-size: 2.5mm; margin: .5mm 0; color: #333; }
    .row span { color: #888; }
    .numbox { position: absolute; left: 3.5mm; bottom: 4mm; }
    .num { font-size: 3.2mm; font-weight: 700; color: #f97316; }
    .numbox small { font-size: 1.9mm; color: #888; }
    .qr { position: absolute; right: 3.5mm; bottom: 3.5mm; width: 19mm; height: 19mm; }
    .back { display: flex; flex-direction: column; align-items: center; justify-content: center; text-align: center; padding: 4mm; gap: 2mm; }
    .back .qrbig { width: 24mm; height: 24mm; }
    .back p { font-size: 2.4mm; color: #333; line-height: 1.3; }
    .back .legal { font-size: 2.1mm; color: #777; }
    .par { display: flex; gap: 6mm; align-items: center; justify-content: center; break-inside: avoid; page-break-inside: avoid; }
    .par .card { outline: .25mm dashed #999; outline-offset: 1.2mm; }
    .nota { text-align: center; font-size: 3mm; color: #555; margin-bottom: 8mm; }
    .lote { display: flex; flex-direction: column; gap: 4mm; align-items: center; }
    ${modo === 'cr80' ? '.card { border: none; border-radius: 0; } .pagina { page-break-after: always; } .pagina:last-child { page-break-after: auto; }' : ''}
  `;
}

export function caraFrenteCarnet(p: PersonalObra, foto: string, qr: string): string {
  const cargo = p.cargo ? `${esc(p.cargo.nombre)} · ${esc(p.cargo.codigo)}` : '—';
  const nac = esc(NACIONALIDAD_LABEL[p.nacionalidad] ?? p.nacionalidad);
  const fotoHtml = foto
    ? `<img class="foto" src="${foto}" alt="">`
    : `<div class="ini">${esc(iniciales(p))}</div>`;
  return `<div class="card">
    ${fotoHtml}
    <div class="info">
      <div class="nom">${esc(p.nombre)} ${esc(p.apellido ?? '')}</div>
      <div class="row"><span>Cargo:</span> ${cargo}</div>
      <div class="row"><span>Obra:</span> ${esc(p.proyecto?.nombre ?? '—')}</div>
      <div class="row"><span>Nacionalidad:</span> ${nac}</div>
      <div class="row"><span>Documento:</span> ${esc(p.documento_numero ?? '—')}</div>
    </div>
    <div class="numbox"><div class="num">${esc(p.carnet_numero ?? 'SIN CARNET')}</div><small>Verifica escaneando el código</small></div>
    ${qr ? `<img class="qr" src="${qr}" alt="QR">` : ''}
  </div>`;
}

export function caraDorsoCarnet(p: PersonalObra, qr: string, telefono: string): string {
  // EI-H5 — sin teléfono configurado se omite la frase «llama al…» (antes imprimía un relleno).
  const llama = telefono ? ` Si lo encuentras, llama al ${esc(telefono)}.` : '';
  return `<div class="card back">
    ${qr ? `<img class="qrbig" src="${qr}" alt="QR">` : ''}
    <p><b>${esc(p.carnet_numero ?? '')}</b></p>
    <p class="legal">Este carnet es propiedad de Constructora SD.${llama}</p>
    <p class="legal">Válido mientras el portador esté activo en la obra.</p>
  </div>`;
}


export interface CarnetPersonaLote { persona: PersonalObra; foto: string; qr: string; }
export const CARNETS_POR_HOJA = 4;

export const CARNETS_POR_HOJA_DOBLE_CARA = 8;

/**
 * EM4/N26 — 8 carnets CR80 (2×4) por hoja, a doble cara: una página de frentes y la siguiente de dorsos.
 * Los dorsos van en espejo por columna para que caigan detrás de su frente al voltear por el borde largo.
 * Ambas páginas usan la misma rejilla (posición explícita) y no llevan texto, o se desalinearían.
 */
export function construirHtmlHoja8(items: CarnetPersonaLote[], telefono = '', copias = 1, papel: 'letter' | 'A4' = 'letter'): string {
  const n = Math.min(Math.max(Math.floor(copias) || 1, 1), 10);
  const todos = items.flatMap((it) => Array.from({ length: n }, () => it));
  const pagina = (cara: 'frente' | 'dorso', grupo: CarnetPersonaLote[]) => {
    const celdas = grupo.map((it, i) => {
      const columna = cara === 'frente' ? (i % 2) + 1 : 2 - (i % 2);
      const html = cara === 'frente' ? caraFrenteCarnet(it.persona, it.foto, it.qr) : caraDorsoCarnet(it.persona, it.qr, telefono);
      return `<div class="celda" style="grid-row:${Math.floor(i / 2) + 1};grid-column:${columna}">${html}</div>`;
    });
    return `<div class="pagina8 ${cara}">${celdas.join('')}</div>`;
  };
  const paginas: string[] = [];
  for (let i = 0; i < todos.length; i += CARNETS_POR_HOJA_DOBLE_CARA) {
    const grupo = todos.slice(i, i + CARNETS_POR_HOJA_DOBLE_CARA);
    paginas.push(pagina('frente', grupo), pagina('dorso', grupo));
  }
  return `<!doctype html><html><head><meta charset="utf-8"><title>Carnets</title>
    <style>${estilosCarnet('hoja8', papel)}
    .pagina8 { display: grid; grid-template-columns: repeat(2, 85.6mm); grid-auto-rows: 53.98mm; gap: 4mm; justify-content: center;
               align-content: start; padding-top: 2mm; break-after: page; page-break-after: always; }
    .pagina8:last-of-type { break-after: auto; page-break-after: auto; }
    .celda .card { outline: .2mm dashed #999; outline-offset: 1.2mm; }</style></head><body>${paginas.join('')}
    <script>window.onload=function(){setTimeout(function(){window.print();},300);};</script></body></html>`;
}

/** EL1 — carnets de VARIAS personas: 4 pares frente+dorso por hoja carta (EI9), cada persona con sus copias. */
export function construirHtmlLotePersonas(items: CarnetPersonaLote[], telefono = '', copias = 1, papel: 'letter' | 'A4' = 'letter'): string {
  const n = Math.min(Math.max(Math.floor(copias) || 1, 1), 10);
  const pares = items.flatMap((it) =>
    Array.from({ length: n }, () => `<div class="par">${caraFrenteCarnet(it.persona, it.foto, it.qr)}${caraDorsoCarnet(it.persona, it.qr, telefono)}</div>`));
  const hojas: string[][] = [];
  for (let i = 0; i < pares.length; i += CARNETS_POR_HOJA) hojas.push(pares.slice(i, i + CARNETS_POR_HOJA));
  const nota = '<p class="nota">Imprimir al 100 %, sin ajustar a la página. Recortar por la línea punteada.</p>';
  const cuerpo = hojas.map((h) => `<div class="hoja-carnets">${nota}<div class="lote">${h.join('')}</div></div>`).join('');
  return `<!doctype html><html><head><meta charset="utf-8"><title>Carnets</title>
    <style>${estilosCarnet('lote', papel)} .hoja-carnets { page-break-after: always; break-after: page; } .hoja-carnets:last-child { page-break-after: auto; break-after: auto; }</style></head><body>${cuerpo}
    <script>window.onload=function(){setTimeout(function(){window.print();},300);};</script></body></html>`;
}
