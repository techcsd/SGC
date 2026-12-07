// EF6 — hoja imprimible de una requisición (PDF sin dependencias, mismo constructor que el conduce).
// Pura: recibe los datos ya cargados y devuelve los bloques; así se prueba sin red ni DOM.
import { PdfBloque } from './pdf-simple.util';
import { SolicitudMaterial, requisicionCodigo, solicitanteRolLabel } from '../models/solicitud.model';

export interface RequisicionPdfLinea {
  descripcion: string;
  unidad: string | null;
  talla: string | null;
  solicitado: number;
  despachado: number;
  pendiente: number;
  codigo?: string | null;
}

export interface RequisicionPdfDatos {
  solicitud: SolicitudMaterial;
  /** Texto ya traducido del estado (ej. «Por despachar»). */
  estadoLabel: string;
  almacen: string | null;
  lineas: RequisicionPdfLinea[];
  /** Fechas ya formateadas para mostrar. */
  fechaCreada: string;
  fechaNecesidad: string | null;
}

const ANCHOS = [0.14, 0.42, 0.11, 0.12, 0.11, 0.1];

export function bloquesRequisicion(d: RequisicionPdfDatos): PdfBloque[] {
  const s = d.solicitud;
  const rol = solicitanteRolLabel(s);
  const solicitante = (s.solicitante?.nombre ?? s.solicitante_nombre_dir ?? '-') + (rol ? ` (${rol})` : '');
  const b: PdfBloque[] = [
    { tipo: 'texto', texto: 'Constructora SD', negrita: true },
    { tipo: 'titulo', texto: `Requisicion ${requisicionCodigo(s)}` },
    { tipo: 'texto', texto: `Obra: ${s.proyecto?.nombre ?? '-'}` },
    { tipo: 'texto', texto: `Solicitante: ${solicitante}` },
    { tipo: 'texto', texto: `Fecha: ${d.fechaCreada}${d.fechaNecesidad ? '   Necesaria para: ' + d.fechaNecesidad : ''}` },
    { tipo: 'texto', texto: `Urgencia: ${s.urgencia === 'urgente' ? 'Urgente' : 'Normal'}   Estado: ${d.estadoLabel}` },
    { tipo: 'texto', texto: `Almacen: ${d.almacen ?? '-'}   Atendido por: ${s.atendido?.nombre ?? '-'}` },
    { tipo: 'espacio', alto: 8 },
    { tipo: 'fila', cols: ['Codigo', 'Articulo', 'Solicitado', 'Despachado', 'Pendiente', 'Unidad'], anchos: ANCHOS, negrita: true },
  ];
  for (const l of d.lineas) {
    b.push({
      tipo: 'fila',
      anchos: ANCHOS,
      cols: [
        l.codigo ?? '',
        l.descripcion + (l.talla ? ` (Talla ${l.talla})` : ''),
        String(l.solicitado),
        String(l.despachado),
        String(l.pendiente),
        l.unidad ?? '',
      ],
    });
  }
  if (s.notas) b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: `Observaciones: ${s.notas}` });
  b.push(
    { tipo: 'espacio', alto: 40 },
    { tipo: 'fila', cols: ['_______________________', '_______________________', '_______________________'] },
    { tipo: 'fila', cols: ['Solicitante', 'Aprobo', 'Recibio'] },
  );
  return b;
}
