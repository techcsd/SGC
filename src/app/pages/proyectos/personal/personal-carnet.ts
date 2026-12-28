import { Component, ChangeDetectionStrategy, input, signal, effect } from '@angular/core';
import QRCode from 'qrcode';
import { PersonalObra, NACIONALIDAD_LABEL } from '../../../../shared/models/personal-obra.model';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { imprimirEtiquetas } from './etiquetas-impresion';
import { ModoImpresion, caraDorsoCarnet, caraFrenteCarnet, construirHtmlHoja8, esc, estilosCarnet, iniciales } from './carnet-html.util';

export type { ModoImpresion } from './carnet-html.util';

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

  iniciales(p: PersonalObra): string { return iniciales(p); }

  /** HTML de impresión (público para probarlo: carta/A4 = 1 hoja; CR80 = 2 páginas exactas). */
  construirHtmlImpresion(modo: ModoImpresion, foto: string, qr: string, telefono = '', papel: 'letter' | 'A4' = 'letter'): string {
    const p = this.personal();
    if (modo === 'hoja8') return construirHtmlHoja8(Array.from({ length: 8 }, () => ({ persona: p, foto, qr })), telefono, 1, papel);
    const frente = caraFrenteCarnet(p, foto, qr);
    const dorso = caraDorsoCarnet(p, qr, telefono);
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
      <style>${estilosCarnet(modo, papel)}</style></head><body>${cuerpo}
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
