import { BLOQUES_INGRESO, IngresoDetalle, IngresoItem } from '../../../../shared/models/rrhh-ingreso.model';

/** Ítems agrupados por bloque, en orden; sin bloques vacíos. */
export function agruparPorBloque(items: IngresoItem[]): { bloque: number; titulo: string; items: IngresoItem[] }[] {
  return BLOQUES_INGRESO
    .map((b) => ({ ...b, items: items.filter((i) => i.bloque === b.bloque).sort((x, y) => x.orden - y.orden) }))
    .filter((b) => b.items.length > 0);
}

export type AccionIngreso = 'subir' | 'ficha' | 'usuario' | 'inventario' | 'carnet' | null;

/** Qué botón lleva al dato que falta. «Imprimir carnet» aplica aunque ya esté hecho. */
export function accionDe(item: IngresoItem): AccionIngreso {
  if (item.regla_auto === 'carnet') return item.ref_id ? 'carnet' : null;
  if (item.estado !== 'pendiente') return null;
  if (item.doc_tipo) return 'subir';
  switch (item.regla_auto) {
    case 'contacto_emergencia':
    case 'afp_ars':
    case 'cuenta_banco':
    case 'correo_corporativo':
      return 'ficha';
    case 'usuario_sgc':
      return 'usuario';
    case 'laptop':
      return 'inventario';
    default:
      return null;
  }
}

function esc(v: string): string {
  return v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

/** AAAA-MM-DD → DD/MM/AAAA sin pasar por Date (no corre la zona horaria). */
function fecha(iso: string | null | undefined): string {
  const [a, m, d] = (iso ?? '').slice(0, 10).split('-');
  return a && m && d ? `${d}/${m}/${a}` : '—';
}

/** EO2-g — checklist imprimible en carta, blanco y negro, con firmas (mismo mecanismo que el carnet). */
export function construirHtmlIngreso(d: IngresoDetalle): string {
  const e = d.empleado!;
  const nombre = `${e.nombre} ${e.apellido}`;
  const bloques = agruparPorBloque(d.items ?? []).map((b) => {
    const filas = b.items.map((i) => {
      const marca = i.estado === 'completado' ? 'X' : '';
      const detalle = i.estado === 'no_aplica' ? 'No aplica'
        : i.estado === 'completado' ? (i.origen === 'auto' ? 'En el sistema' : fecha(i.completado_at)) : '';
      return `<tr><td class="caja"><span>${marca}</span></td><td>${esc(i.titulo)}</td><td class="det">${esc(detalle)}</td></tr>`;
    }).join('');
    return `<h2>${b.bloque}. ${esc(b.titulo)}</h2><table>${filas}</table>`;
  }).join('');
  const firma = (rotulo: string) => `<div class="firma"><div class="linea"></div>${rotulo}<div class="fecha">Fecha: ____ / ____ / ______</div></div>`;
  return `<!doctype html><html lang="es"><head><meta charset="utf-8"><title>Checklist de ingreso - ${esc(nombre)}</title>
    <style>
    * { box-sizing: border-box; margin: 0; padding: 0; }
    @page { size: letter; margin: 14mm; }
    body { font-family: Arial, Helvetica, sans-serif; background: #fff; color: #000; font-size: 10pt; }
    header { border-bottom: 2px solid #000; padding-bottom: 3mm; margin-bottom: 3mm; }
    h1 { font-size: 14pt; }
    .datos { margin-top: 1.5mm; line-height: 1.5; }
    h2 { font-size: 11pt; margin: 4mm 0 1.5mm; break-after: avoid; }
    table { width: 100%; border-collapse: collapse; }
    tr { break-inside: avoid; }
    td { border-bottom: 1px solid #999; padding: 1.2mm 1mm; vertical-align: middle; }
    .caja { width: 8mm; }
    .caja span { display: flex; width: 4mm; height: 4mm; border: 1px solid #000; align-items: center; justify-content: center; font-size: 8pt; font-weight: 700; }
    .det { width: 34mm; text-align: right; font-size: 8.5pt; }
    .firmas { display: flex; gap: 14mm; margin-top: 16mm; break-inside: avoid; }
    .firma { flex: 1; text-align: center; }
    .linea { border-top: 1px solid #000; margin-bottom: 1.5mm; }
    .fecha { margin-top: 3mm; font-size: 9pt; }
    </style></head><body>
    <header><h1>Constructora SD - Checklist de nuevo empleado</h1>
    <div class="datos"><b>${esc(nombre)}</b> - ${esc(e.cargo)}${e.departamento ? ' - ' + esc(e.departamento) : ''}<br>
    Fecha de ingreso: ${fecha(e.fecha_ingreso)} - Completado: ${d.completados ?? 0} de ${d.total ?? 0}</div></header>
    ${bloques}
    <div class="firmas">${firma('Empleado')}${firma('Recursos Humanos')}</div>
    <script>window.onload=function(){setTimeout(function(){window.print();},300);};</script></body></html>`;
}
