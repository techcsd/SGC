import { bloquesRequisicion, RequisicionPdfDatos } from './requisicion-pdf.util';
import { construirPdf } from './pdf-simple.util';
import { SolicitudMaterial } from '../models/solicitud.model';

function datos(n: number): RequisicionPdfDatos {
  const solicitud = {
    id: 'x', folio: 123, proyecto_id: 'p', proyecto: { nombre: 'Torre Norte' }, solicitante_id: 'u',
    solicitante: { nombre: 'Ana Perez', roles: [{ rol: { codigo: 'ing', nombre: 'Ingeniero de campo' } }] },
    estado: 'por_despachar', urgencia: 'urgente', notas: 'Entregar en la puerta 2', salida_id: null, solicitud_compra_id: null,
    bodega_id: null, atendido_por: null, atendido_en: null, created_at: '2026-12-01',
  } as SolicitudMaterial;
  return {
    solicitud, estadoLabel: 'Por despachar', almacen: 'Almacen central', fechaCreada: '01/12/2026', fechaNecesidad: '05/12/2026',
    lineas: Array.from({ length: n }, (_, i) => ({ descripcion: `Articulo ${i + 1}`, unidad: 'und', talla: i === 0 ? 'L' : null, solicitado: 10, despachado: 4, pendiente: 6, codigo: `C${i}` })),
  };
}

describe('requisicion-pdf.util (EF6)', () => {
  it('arma encabezado, renglones y firmas', () => {
    const b = bloquesRequisicion(datos(1));
    const textos = b.map((x) => ('texto' in x ? x.texto : 'cols' in x ? x.cols.join('|') : '')).join('\n');
    expect(textos).toContain('REQ-000123');
    expect(textos).toContain('Torre Norte');
    expect(textos).toContain('Ana Perez (Ingeniero de campo)');
    expect(textos).toContain('Articulo 1 (Talla L)');
    expect(textos).toContain('Entregar en la puerta 2');
    expect(textos).toContain('Solicitante|Aprobo|Recibio');
  });

  it('1 renglón → 1 página; 40 renglones → varias páginas válidas', () => {
    const contar = (n: number) => {
      const pdf = construirPdf(bloquesRequisicion(datos(n)), 'Requisicion');
      const txt = new TextDecoder('latin1').decode(pdf);
      expect(txt.startsWith('%PDF-1.4')).toBe(true);
      expect(txt.trimEnd().endsWith('%%EOF')).toBe(true);
      return Number(/\/Count (\d+)/.exec(txt)![1]);
    };
    expect(contar(1)).toBe(1);
    expect(contar(40)).toBeGreaterThanOrEqual(2);
  });
});
