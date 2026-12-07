import { LecturaCotizacion } from '../models/solicitud.model';

/** EG2/EG3 — lógica pura para rellenar el formulario de cotización desde la lectura de la IA. */

export interface ProveedorOpcion {
  id: string;
  nombre: string;
  nombre_comercial?: string | null;
}

export interface CotizacionFormValores {
  titulo: string;
  proveedor: string | null;
  fecha: string | null;
  moneda: 'DOP' | 'USD';
  subtotal: number | null;
  itbis: number | null;
  total: number | null;
  notas: string | null;
  numero: string | null;
  vigencia: string | null;
  condiciones: string | null;
  detalle_texto: string | null;
}

const SUFIJOS = new Set(['srl', 'sa', 'sas', 'eirl', 'ltd', 'llc', 'inc', 'cxa', 'sociedad', 'anonima']);

/** Igual idea que `sgc.tec_normalizar_proveedor`: sin tildes, mayúsculas, puntuación ni SRL/SA/EIRL. */
export function normalizarProveedor(texto: string | null | undefined): string {
  return (texto ?? '')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/\./g, '')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .split(/\s+/)
    .filter((t) => t && !SUFIJOS.has(t))
    .join(' ');
}

/** Proveedor del directorio que coincide con el texto, SOLO si hay uno único (si no, no adivina). */
export function buscarProveedorPorNombre<T extends ProveedorOpcion>(catalogo: readonly T[], nombre: string | null | undefined): T | null {
  const n = normalizarProveedor(nombre);
  if (!n) return null;
  const coincidencias = catalogo.filter(
    (p) => normalizarProveedor(p.nombre) === n || (!!p.nombre_comercial && normalizarProveedor(p.nombre_comercial) === n),
  );
  return coincidencias.length === 1 ? coincidencias[0] : null;
}

/** Suma de renglones (cantidad × precio; sin cantidad cuenta 1). null si ningún renglón trae precio. */
export function sumaRenglones(l: Pick<LecturaCotizacion, 'articulos'> | null | undefined): number | null {
  let suma = 0;
  let hay = false;
  for (const a of l?.articulos ?? []) {
    if (typeof a.precio === 'number' && Number.isFinite(a.precio)) {
      suma += (a.cantidad && a.cantidad > 0 ? a.cantidad : 1) * a.precio;
      hay = true;
    }
  }
  return hay ? Math.round(suma * 100) / 100 : null;
}

/** Subtotal: el leído; si falta, total − ITBIS; si no, la suma de renglones. */
export function subtotalDesdeLectura(l: LecturaCotizacion): number | null {
  if (typeof l.subtotal === 'number') return l.subtotal;
  if (typeof l.total === 'number' && typeof l.itbis === 'number') return Math.round((l.total - l.itbis) * 100) / 100;
  if (typeof l.subtotal_calculado === 'number') return l.subtotal_calculado;
  return sumaRenglones(l);
}

/** true si subtotal + ITBIS no cuadra con el total (±1). null si no hay datos para decidir. */
export function montosNoCuadran(v: Pick<CotizacionFormValores, 'subtotal' | 'itbis' | 'total'>): boolean | null {
  if (v.subtotal == null || v.total == null) return null;
  return Math.abs(v.subtotal + (v.itbis ?? 0) - v.total) > 1;
}

/** «Vigencia: … · Condiciones: …» para el campo Notas (sin pisar lo que el usuario ya escribió). */
export function notasDesdeLectura(l: LecturaCotizacion, actual: string | null): string | null {
  if (actual && actual.trim()) return actual;
  const partes: string[] = [];
  if (l.vigencia?.trim()) partes.push(`Vigencia: ${l.vigencia.trim()}`);
  if (l.condiciones?.trim()) partes.push(`Condiciones: ${l.condiciones.trim()}`);
  return partes.length ? partes.join('\n') : null;
}

/**
 * Valores del formulario a partir de la lectura. Lo que el usuario ya escribió no se pisa
 * (excepto el título que aún es el nombre del archivo). Devuelve también el proveedor emparejado.
 */
export function valoresDesdeLectura(
  l: LecturaCotizacion,
  actual: CotizacionFormValores,
  nombreArchivo: string,
  catalogo: readonly ProveedorOpcion[],
): { valores: CotizacionFormValores; proveedor: ProveedorOpcion | null } {
  const emparejado = buscarProveedorPorNombre(catalogo, l.proveedor);
  const tituloActual = actual.titulo.trim();
  const tituloEsArchivo = !tituloActual || tituloActual === nombreArchivo;
  const moneda: 'DOP' | 'USD' = l.moneda === 'USD' ? 'USD' : l.moneda === 'DOP' ? 'DOP' : actual.moneda;
  const valores: CotizacionFormValores = {
    titulo: tituloEsArchivo ? (l.titulo?.trim() || tituloActual || nombreArchivo) : tituloActual,
    proveedor: emparejado?.nombre ?? l.proveedor ?? actual.proveedor,
    fecha: l.fecha ?? actual.fecha,
    moneda,
    subtotal: subtotalDesdeLectura(l) ?? actual.subtotal,
    itbis: l.itbis ?? actual.itbis,
    total: l.total ?? actual.total,
    notas: notasDesdeLectura(l, actual.notas),
    numero: l.numero ?? actual.numero,
    vigencia: l.vigencia ?? actual.vigencia,
    condiciones: l.condiciones ?? actual.condiciones,
    detalle_texto: l.texto_detalle ?? actual.detalle_texto,
  };
  return { valores, proveedor: emparejado };
}
