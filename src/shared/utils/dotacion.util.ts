// EF5 — lógica pura de Dotación (filtros, pendientes de devolver, hoja del acta). Sin red ni DOM para poder probarla.
import { PdfBloque } from './pdf-simple.util';

export type DotacionEstado = 'asignado' | 'devuelto' | 'perdido' | 'dañado';

export interface DotacionFila {
  id: string;
  empleado_id: string;
  item_nombre: string;
  categoria: string | null;
  cantidad: number;
  talla: string | null;
  estado: DotacionEstado;
  asignado_en: string;
  devuelto_en: string | null;
  notas: string | null;
  acta_id: string | null;
  empleado?: { nombre: string; apellido: string; cedula: string | null; cargo: string | null; activo: boolean } | null;
}

export interface DotacionFiltros {
  texto: string;
  item: string;
  talla: string;
  estado: string;
  categoria: string;
}

export const FILTROS_VACIOS: DotacionFiltros = { texto: '', item: '', talla: '', estado: '', categoria: '' };

const norm = (s: string | null | undefined) => (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();

export function nombreEmpleado(f: Pick<DotacionFila, 'empleado'>): string {
  return f.empleado ? `${f.empleado.nombre} ${f.empleado.apellido}`.trim() : '—';
}

/** Filtra lo entregado por empleado (texto), ítem, talla, estado y categoría. Vacío = sin filtro. */
export function filtrarDotacion(filas: DotacionFila[], f: DotacionFiltros): DotacionFila[] {
  const texto = norm(f.texto);
  const item = norm(f.item);
  const talla = norm(f.talla);
  return filas.filter((x) => {
    if (texto && !norm(nombreEmpleado(x) + ' ' + (x.empleado?.cedula ?? '')).includes(texto)) return false;
    if (item && !norm(x.item_nombre).includes(item)) return false;
    if (talla && norm(x.talla) !== talla) return false;
    if (f.estado && x.estado !== f.estado) return false;
    if (f.categoria && (x.categoria ?? '') !== f.categoria) return false;
    return true;
  });
}

/** Ítems que siguen «asignados» a empleados que ya no están activos: hay que recuperarlos. */
export function pendientesDeDevolver(filas: DotacionFila[]): DotacionFila[] {
  return filas.filter((x) => x.estado === 'asignado' && x.empleado && x.empleado.activo === false);
}

export interface ActaPdfDatos {
  empleado: string;
  cedula: string | null;
  cargo: string | null;
  fecha: string;
  entregadoPor: string | null;
  recibidoPor: string | null;
  notas: string | null;
  lineas: { item: string; categoria: string | null; cantidad: number; talla: string | null }[];
}

const ANCHOS = [0.46, 0.2, 0.14, 0.2];

/** Hoja imprimible de la entrega, con línea de firma de quien recibe. */
export function bloquesActaDotacion(d: ActaPdfDatos): PdfBloque[] {
  const b: PdfBloque[] = [
    { tipo: 'texto', texto: 'Constructora SD', negrita: true },
    { tipo: 'titulo', texto: 'Acta de entrega de dotacion' },
    { tipo: 'texto', texto: `Empleado: ${d.empleado}${d.cedula ? '   Cedula: ' + d.cedula : ''}` },
    { tipo: 'texto', texto: `Cargo: ${d.cargo ?? '-'}   Fecha: ${d.fecha}` },
    { tipo: 'texto', texto: `Entregado por: ${d.entregadoPor ?? '-'}` },
    { tipo: 'texto', texto: 'Recibo conforme los articulos descritos a continuacion, que me comprometo a cuidar y a devolver a la empresa cuando me sean requeridos o al terminar mi relacion laboral.' },
    { tipo: 'espacio', alto: 8 },
    { tipo: 'fila', cols: ['Articulo', 'Categoria', 'Cantidad', 'Talla'], anchos: ANCHOS, negrita: true },
  ];
  for (const l of d.lineas) {
    b.push({ tipo: 'fila', anchos: ANCHOS, cols: [l.item, l.categoria ?? '', String(l.cantidad), l.talla ?? ''] });
  }
  if (d.notas) b.push({ tipo: 'espacio' }, { tipo: 'texto', texto: `Notas: ${d.notas}` });
  b.push(
    { tipo: 'espacio', alto: 44 },
    { tipo: 'fila', cols: ['_______________________________', '_______________________________'] },
    { tipo: 'fila', cols: [`Recibe: ${d.recibidoPor ?? d.empleado}`, `Entrega: ${d.entregadoPor ?? ''}`] },
  );
  return b;
}
