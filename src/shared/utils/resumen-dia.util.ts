/** EG9 — «Resumen del día»: agrupa los hallazgos abiertos de un ámbito en tarjetas legibles. Lógica pura. */

export type SeveridadHallazgo = 'baja' | 'media' | 'alta' | 'critica';

export interface HallazgoResumen {
  id: string;
  severidad: string;
  titulo: string;
  detalle: string | null;
  ruta: string | null;
  origen?: string | null;
}

export interface ItemResumen {
  /** Texto principal; en un grupo repetido es el patrón común («21 conduces con A cancelado en Odoo»). */
  titulo: string;
  detalle: string | null;
  severidad: SeveridadHallazgo;
  urgente: boolean;
  ruta: string | null;
  /** Cuántos hallazgos iguales agrupa (1 = uno solo). */
  cantidad: number;
  /** Los títulos individuales cuando agrupa varios («Ver los 21»). */
  miembros: { id: string; titulo: string; ruta: string | null }[];
}

export interface GrupoResumen {
  clave: 'requisiciones' | 'conduces' | 'odoo' | 'bajo_minimo' | 'combustible' | 'documentos_vehiculo' | 'vehiculos_uso' | 'mantenimiento' | 'otros';
  titulo: string;
  total: number;
  urgentes: number;
  items: ItemResumen[];
}

const TITULOS: Record<GrupoResumen['clave'], string> = {
  requisiciones: 'Requisiciones atascadas',
  conduces: 'Conduces por cerrar',
  odoo: 'Discrepancias con Odoo',
  bajo_minimo: 'Bajo mínimo',
  combustible: 'Combustible',
  documentos_vehiculo: 'Documentos del vehículo',
  vehiculos_uso: 'Vehículos y uso',
  mantenimiento: 'Mantenimiento',
  otros: 'Otros',
};
const ORDEN_GRUPOS: GrupoResumen['clave'][] = ['requisiciones', 'conduces', 'odoo', 'bajo_minimo', 'combustible', 'documentos_vehiculo', 'vehiculos_uso', 'mantenimiento', 'otros'];

const esUrgente = (s: SeveridadHallazgo) => s === 'alta' || s === 'critica';

/** «1776 h» → «74 días»; menos de 48 h se deja en horas. */
export function horasADias(texto: string | null | undefined): string {
  if (!texto) return '';
  return texto.replace(/(\d+)\s*h\b/g, (_m, n: string) => {
    const h = Number(n);
    if (h < 48) return `${h} h`;
    const d = Math.round(h / 24);
    return `${d} días`;
  });
}

export function claveDeGrupo(h: Pick<HallazgoResumen, 'titulo' | 'origen' | 'ruta'>): GrupoResumen['clave'] {
  const t = h.titulo.toLowerCase();
  const o = (h.origen ?? '').toLowerCase();
  if (o === 'odoo_discrepancias' || t.startsWith('discrepancia con odoo')) return 'odoo';
  if (o === 'solicitudes_material' || /(solicitud|requisici)\S*.*atascada/.test(t)) return 'requisiciones';
  // EH15 — grupos de Flota (origen que escribe agentes-ambito-reglas.ts)
  if (o === 'registros_combustible' || /echada/.test(t)) return 'combustible';
  if (/(matr[ií]cula|seguro|marbete|licencia).*(vencid|por vencer)/.test(t)) return 'documentos_vehiculo';
  if (/mantenimiento/.test(t) && o !== 'articulos') return 'mantenimiento';
  if (['chofer_ultima_posicion', 'checklists_vehiculo', 'conduce_transferencias'].includes(o)) return 'vehiculos_uso';
  if (/bajo m[ií]nimo/.test(t)) return 'bajo_minimo';
  if (/conduces?\b.*(por cerrar|sin cerrar|pendiente)/.test(t) || o === 'salidas_inventario') return 'conduces';
  return 'otros';
}

/** Firma para agrupar repetidos: sin códigos de documento ni números sueltos. */
function firma(h: HallazgoResumen): string {
  const t = h.titulo.replace(/\b(CND|REQ|OC|SM)-?[A-Z0-9]+\b/gi, '#').replace(/\b[A-Z]{1,3}\d{4,}\b/g, '#').replace(/\(\d{4}-\d{2}-\d{2}\)/g, '');
  const d = (h.detalle ?? '').replace(/\d+/g, '#');
  return `${t}|${d}`;
}

/** EH15 — «Vehículo en uso sin señal: L571938» → «vehículos en uso sin señal GPS» (sin la placa del primero). */
function pluralizar(titulo: string): string {
  const base = titulo.replace(/\s*\(\d{4}-\d{2}-\d{2}\)/g, '').replace(/:\s*\S+\s*$/, '').trim();
  const t = base.toLowerCase();
  if (t.startsWith('vehículo en uso sin señal')) return 'vehículos en uso sin señal GPS';
  if (t.startsWith('inspección sin completar')) return 'inspecciones sin completar';
  if (t.startsWith('echada anormal')) return 'echadas anormales';
  const doc = /^(.+?) (vencido|por vencer)$/.exec(t);
  if (doc) return `${doc[1]}s ${doc[2] === 'vencido' ? 'vencidos' : 'por vencer'}`;
  return `× ${base}`;
}

/** EH15 — «L571938, G661182, A123456 y 4 más» (hasta 3 placas). */
function placasDe(rep: readonly HallazgoResumen[]): string | null {
  const placas = [...new Set(rep.map((x) => /\b[A-Z]{1,3}\d{4,}\b/.exec(x.titulo)?.[0]).filter((x): x is string => !!x))];
  if (!placas.length) return null;
  return placas.length <= 3 ? placas.join(', ') : `${placas.slice(0, 3).join(', ')} y ${placas.length - 3} más`;
}

/** EH8 — «RADIO BAOFENG (INCLUYE CARGADOR): 0/5» → artículo + existencia/mínimo (solo cuando el hallazgo es de UN artículo). */
function bajoMinimoUnico(h: HallazgoResumen): { articulo: string; stock: number; minimo: number } | null {
  const m = /^(.+?):\s*([\d.,]+)\s*\/\s*([\d.,]+)\s*$/.exec((h.detalle ?? '').trim());
  if (!m) return null;
  const num = (x: string) => Number(x.replace(/,/g, ''));
  return { articulo: m[1].trim(), stock: num(m[2]), minimo: num(m[3]) };
}

/** Título legible de un grupo repetido: «21 conduces con A cancelado en Odoo». */
function tituloRepetido(clave: GrupoResumen['clave'], muestra: HallazgoResumen, n: number): string {
  if (clave === 'odoo') {
    const tipo = /\(([^)]+)\)/.exec(muestra.titulo)?.[1] ?? 'diferencia';
    const cancel = /cancel/i.test(muestra.detalle ?? '');
    return cancel ? `${n} conduces con A cancelado en Odoo` : `${n} discrepancias con Odoo (${tipo})`;
  }
  if (clave === 'requisiciones') return `${n} requisiciones atascadas`;
  return `${n} ${pluralizar(muestra.titulo)}`;
}

export function agruparResumenDia(hallazgos: readonly HallazgoResumen[]): GrupoResumen[] {
  const porGrupo = new Map<GrupoResumen['clave'], HallazgoResumen[]>();
  for (const h of hallazgos) {
    const k = claveDeGrupo(h);
    (porGrupo.get(k) ?? porGrupo.set(k, []).get(k)!).push(h);
  }
  const grupos: GrupoResumen[] = [];
  for (const clave of ORDEN_GRUPOS) {
    const lista = porGrupo.get(clave);
    if (!lista?.length) continue;
    const porFirma = new Map<string, HallazgoResumen[]>();
    const items: ItemResumen[] = [];
    let resto = lista;
    if (clave === 'bajo_minimo') {
      // EH8 — el mismo artículo en N almacenes es UNA fila («RADIO BAOFENG — 12 almacenes»), no N.
      const porArticulo = new Map<string, HallazgoResumen[]>();
      resto = [];
      for (const h of lista) {
        const u = bajoMinimoUnico(h);
        if (!u) { resto.push(h); continue; }
        (porArticulo.get(u.articulo) ?? porArticulo.set(u.articulo, []).get(u.articulo)!).push(h);
      }
      for (const [articulo, rep] of porArticulo) {
        if (rep.length < 2) { resto.push(...rep); continue; }
        const sin = rep.filter((x) => (bajoMinimoUnico(x)?.stock ?? 0) <= 0).length;
        const sev = rep.map((x) => sevDe(x.severidad)).sort((a, b) => ORD[a] - ORD[b])[0];
        items.push({
          titulo: `${articulo} — ${rep.length} almacenes`,
          detalle: sin === rep.length ? 'Sin existencia en todos.' : `Sin existencia en ${sin}; el resto por debajo del mínimo.`,
          severidad: sev, urgente: esUrgente(sev), ruta: rep[0].ruta, cantidad: rep.length,
          miembros: rep.map((x) => ({ id: x.id, titulo: x.titulo, ruta: x.ruta })),
        });
      }
    }
    for (const h of resto) (porFirma.get(firma(h)) ?? porFirma.set(firma(h), []).get(firma(h))!).push(h);
    for (const rep of porFirma.values()) {
      const m = rep[0];
      const miembros = rep.map((x) => ({ id: x.id, titulo: x.titulo, ruta: x.ruta }));
      if (rep.length >= 3) {
        const sev = rep.map((x) => sevDe(x.severidad)).sort((a, b) => ORD[a] - ORD[b])[0];
        items.push({
          titulo: tituloRepetido(clave, m, rep.length), detalle: placasDe(rep) ?? horasADias(m.detalle), severidad: sev,
          urgente: esUrgente(sev), ruta: m.ruta, cantidad: rep.length, miembros,
        });
      } else {
        for (const x of rep) {
          items.push({
            titulo: horasADias(x.titulo), detalle: horasADias(x.detalle), severidad: sevDe(x.severidad), urgente: esUrgente(sevDe(x.severidad)),
            ruta: x.ruta, cantidad: 1, miembros: [{ id: x.id, titulo: x.titulo, ruta: x.ruta }],
          });
        }
      }
    }
    items.sort((a, b) => ORD[a.severidad] - ORD[b.severidad] || b.cantidad - a.cantidad);
    grupos.push({ clave, titulo: TITULOS[clave], total: lista.length, urgentes: lista.filter((x) => esUrgente(sevDe(x.severidad))).length, items });
  }
  return grupos;
}

const ORD: Record<SeveridadHallazgo, number> = { critica: 0, alta: 1, media: 2, baja: 3 };
function sevDe(s: string): SeveridadHallazgo {
  return (s in ORD ? s : 'media') as SeveridadHallazgo;
}
