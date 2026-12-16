import QRCode from 'qrcode';
import { PersonalObra } from '../../../../shared/models/personal-obra.model';
import { construirHtmlEtiquetas, contenidoQrEtiqueta, EtiquetaDatos, ModoEtiqueta } from '../../../../shared/utils/etiqueta-carnet.util';

/** EJ5 — arma los datos de cada etiqueta (el QR lleva SOLO el número de carnet). */
export async function datosEtiquetas(personas: PersonalObra[]): Promise<EtiquetaDatos[]> {
  const out: EtiquetaDatos[] = [];
  for (const p of personas) {
    const codigo = contenidoQrEtiqueta(p.carnet_numero);
    if (!codigo) continue; // sin carnet emitido no hay etiqueta
    const qr = await QRCode.toDataURL(codigo, { width: 300, margin: 0, errorCorrectionLevel: 'M' });
    out.push({
      nombre: `${p.nombre} ${p.apellido ?? ''}`.trim(),
      obra: p.proyecto?.nombre ?? '—',
      documento: p.documento_numero ?? '—',
      codigo,
      qr,
    });
  }
  return out;
}

/** Abre la ventana de impresión con las etiquetas de estas personas (las que no tienen carnet se omiten). Devuelve cuántas se imprimen. */
export async function imprimirEtiquetas(personas: PersonalObra[], modo: ModoEtiqueta, inicio = 1): Promise<number> {
  const datos = await datosEtiquetas(personas);
  if (!datos.length) return 0;
  const win = window.open('', '_blank', 'width=900,height=700');
  if (!win) return 0;
  win.document.write(construirHtmlEtiquetas(datos, modo, inicio));
  win.document.close();
  return datos.length;
}
