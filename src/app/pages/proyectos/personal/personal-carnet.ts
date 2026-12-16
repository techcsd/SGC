import { Component, ChangeDetectionStrategy, input, signal, effect } from '@angular/core';
import QRCode from 'qrcode';
import { PersonalObra, NACIONALIDAD_LABEL } from '../../../../shared/models/personal-obra.model';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { imprimirEtiquetas } from './etiquetas-impresion';

export type ModoImpresion = 'carta' | 'cr80' | 'lote' | 'etiqueta' | 'etiquetas_carta';

/** Escapa texto de usuario antes de meterlo en el HTML de impresión. */
function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/**
 * AR1/CE3/CE5/EI3b/EI9 — Carnet imprimible del personal de obra.
 * EI3b: sin banda azul ni logo; solo la parte blanca con foto, datos, número y QR grande.
 * EI9: impresión en UNA hoja carta (A4 opcional) con frente y dorso a tamaño real CR80 lado a lado y
 *   línea de corte; modo «impresora de carnets» (2 páginas CR80 exactas) y modo lote (4 pares por hoja).
 *   QR verificable a /verificar/<carnet> (página pública mínima).
 */
@Component({
  selector: 'app-personal-carnet',
  imports: [TranslatePipe],
  templateUrl: './personal-carnet.html',
  styleUrl: './personal-carnet.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalCarnet {
  personal = input.required<PersonalObra>();
  fotoDataUrl = input<string | null>(null);
  verifyUrl = input<string>('');

  readonly nacionalidadLabel = NACIONALIDAD_LABEL;

  qr = signal<string>('');

  constructor() {
    // estados-carga: ignorar — este effect solo dibuja el QR en el cliente, no carga datos.
    effect(() => {
      const url = this.verifyUrl();
      if (url) {
        void QRCode.toDataURL(url, { width: 400, margin: 0 }).then((d) => this.qr.set(d), () => undefined);
      }
    });
  }

  iniciales(p: PersonalObra): string {
    const n = (p.nombre ?? '').trim().charAt(0);
    const a = (p.apellido ?? '').trim().charAt(0);
    return (n + a).toUpperCase() || n.toUpperCase() || '?';
  }

  // ── CSS de impresión: carta (normal), CR80 (impresora de carnets) y lote ──
  private estilos(modo: ModoImpresion, papel: 'letter' | 'A4'): string {
    const pagina =
      modo === 'cr80'
        ? '@page { size: 85.6mm 53.98mm; margin: 0; }'
        : `@page { size: ${papel === 'A4' ? 'A4' : 'letter'}; margin: 12mm; }`;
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

  private caraFrente(p: PersonalObra, foto: string, qr: string): string {
    const cargo = p.cargo ? `${esc(p.cargo.nombre)} · ${esc(p.cargo.codigo)}` : '—';
    const nac = esc(this.nacionalidadLabel[p.nacionalidad] ?? p.nacionalidad);
    const fotoHtml = foto
      ? `<img class="foto" src="${foto}" alt="">`
      : `<div class="ini">${esc(this.iniciales(p))}</div>`;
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

  private caraDorso(p: PersonalObra, qr: string, telefono: string): string {
    // EI-H5 — sin teléfono configurado se omite la frase «llama al…» (antes imprimía un relleno).
    const llama = telefono ? ` Si lo encuentras, llama al ${esc(telefono)}.` : '';
    return `<div class="card back">
      ${qr ? `<img class="qrbig" src="${qr}" alt="QR">` : ''}
      <p><b>${esc(p.carnet_numero ?? '')}</b></p>
      <p class="legal">Este carnet es propiedad de Constructora SD.${llama}</p>
      <p class="legal">Válido mientras el portador esté activo en la obra.</p>
    </div>`;
  }

  /** HTML de impresión (público para probarlo: carta/A4 = 1 hoja; CR80 = 2 páginas exactas). */
  construirHtmlImpresion(modo: ModoImpresion, foto: string, qr: string, telefono = '', papel: 'letter' | 'A4' = 'letter'): string {
    const p = this.personal();
    const frente = this.caraFrente(p, foto, qr);
    const dorso = this.caraDorso(p, qr, telefono);
    const nota = '<p class="nota">Imprimir al 100 %, sin ajustar a la página. Recortar por la línea punteada.</p>';
    let cuerpo: string;
    if (modo === 'cr80') {
      cuerpo = `<div class="pagina">${frente}</div><div class="pagina">${dorso}</div>`;
    } else if (modo === 'lote') {
      cuerpo = `${nota}<div class="lote">${Array.from({ length: 4 }, () => `<div class="par">${frente}${dorso}</div>`).join('')}</div>`;
    } else {
      cuerpo = `${nota}<div class="par">${frente}${dorso}</div>`;
    }
    return `<!doctype html><html><head><meta charset="utf-8"><title>Carnet ${esc(p.nombre)} ${esc(p.apellido ?? '')}</title>
      <style>${this.estilos(modo, papel)}</style></head><body>${cuerpo}
      <script>window.onload=function(){setTimeout(function(){window.print();},300);};</script>
      </body></html>`;
  }

  /** EI9 — imprime el carnet: hoja carta (por omisión), impresora de carnets CR80 o lote de 4 pares. */
  async imprimir(modo: ModoImpresion = 'carta', telefono = '', inicioEtiqueta = 1) {
    // EJ5 — etiqueta simple 2×1: sin «Constructora SD», QR = solo el número (otro HTML, otro util).
    if (modo === 'etiqueta' || modo === 'etiquetas_carta') {
      await imprimirEtiquetas([this.personal()], modo, inicioEtiqueta);
      return;
    }
    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) return;
    win.document.write(this.construirHtmlImpresion(modo, this.fotoDataUrl() || '', this.qr(), telefono));
    win.document.close();
  }
}
