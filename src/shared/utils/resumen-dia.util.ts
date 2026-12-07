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
  clave: 'requisiciones' | 'conduces' | 'odoo' | 'bajo_minimo' | 'otros';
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
  otros: 'Otros',
};
const ORDEN_GRUPOS: GrupoResumen['clave'][] = ['requisiciones', 'conduces', 'odoo', 'bajo_minimo', 'otros'];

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
  if (/bajo m[ií]nimo/.test(t)) return 'bajo_minimo';
  if (/conduces?\b.*(por cerrar|sin cerrar|pendiente)/.test(t) || o === 'salidas_inventario') return 'conduces';
  return 'otros';
}

/** Firma para agrupar repetidos: sin códigos de documento ni números sueltos. */
function firma(h: HallazgoResumen): string {
  const t = h.titulo.replace(/\b(CND|REQ|OC|SM)-?[A-Z0-9]+\b/gi, '#').replace(/\b[A-Z]{1,3}\d{4,}\b/g, '#');
  const d = (h.detalle ?? '').replace(/\d+/g, '#');
  return `${t}|${d}`;
}

/** Título legible de un grupo repetido: «21 conduces con A cancelado en Odoo». */
function tituloRepetido(clave: GrupoResumen['clave'], muestra: HallazgoResumen, n: number): string {
  if (clave === 'odoo') {
    const tipo = /\(([^)]+)\)/.exec(muestra.titulo)?.[1] ?? 'diferencia';
    const cancel = /cancel/i.test(muestra.detalle ?? '');
    return cancel ? `${n} conduces con A cancelado en Odoo` : `${n} discrepancias con Odoo (${tipo})`;
  }
  if (clave === 'requisiciones') return `${n} requisiciones atascadas`;
  return `${n} × ${muestra.titulo.replace(/#/g, '').replace(/[:—-]\s*$/, '').trim()}`;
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
    for (const h of lista) (porFirma.get(firma(h)) ?? porFirma.set(firma(h), []).get(firma(h))!).push(h);
    const items: ItemResumen[] = [];
    for (const rep of porFirma.values()) {
      const m = rep[0];
      const miembros = rep.map((x) => ({ id: x.id, titulo: x.titulo, ruta: x.ruta }));
      if (rep.length >= 3) {
        const sev = rep.map((x) => sevDe(x.severidad)).sort((a, b) => ORD[a] - ORD[b])[0];
        items.push({
          titulo: tituloRepetido(clave, m, rep.length), detalle: horasADias(m.detalle), severidad: sev,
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
