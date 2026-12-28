import { ChangeDetectionStrategy, Component, effect, input, output, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { Articulo } from '../../models/articulo.model';
import { Categoria } from '../../models/categoria.model';
import { SolicitudMaterial } from '../../models/solicitud.model';
import { ArticuloPicker, ArticuloPickerSelection } from '../articulo-picker/articulo-picker';
import { QtyStepper } from '../qty-stepper/qty-stepper';
import { Icon } from '../icon/icon';
import { mejorCoincidenciaArticulo } from '../../utils/articulo-match.util';
import { RequisicionAvanceItem } from '../../services/solicitudes-material.service';
import { ModoRenglon } from '../../utils/requisicion-modo.util';
import { TranslatePipe } from '../../i18n/translate.pipe';

/** AT7 — un renglón de la requisición mapeado al catálogo durante la aprobación.
 *  `match_source`: 'origen' (venía del catálogo desde la app), 'sugerido' (fuzzy —
 *  verificar), 'manual' (lo cambió el aprobador), 'agregado' (renglón añadido),
 *  null (sin artículo → compra). `score` = confianza de la sugerencia. */
export interface ReqItemMap {
  descripcion: string;
  unidad: string | null;
  articulo_id: string | null;
  cantidad: number;
  talla: string | null;
  match_source: 'origen' | 'sugerido' | 'manual' | 'agregado' | null;
  score: number;
  // CJ7 — id del renglón de la requisición (solicitud_material_items). Permite que
  // aprobar_requisicion guarde articulo_despacho_id y origen_item_id (renglones LIBRE).
  // null en renglones que agrega el aprobador (aún no existen en la requisición).
  item_id?: string | null;
  // DB9 — desglose del renglón cuando parte ya se despachó o la cubrió material
  // llegado a la obra (BV4/CD7): la cantidad sembrada es el PENDIENTE, no el pedido.
  solicitado?: number;
  despachado?: number;
  cubierto?: number;
  // ED18 — «despachar» (del almacén, defecto) | «comprar» (va completo a la solicitud de compra).
  modo?: ModoRenglon;
}

/** AT7 — mapea los renglones de una requisición al catálogo, con preselección del
 *  `articulo_id` que trae la app, sugerencia difusa del texto libre y edición del
 *  aprobador (cambiar artículo, cantidad, agregar/quitar renglón). "Sin artículo
 *  (comprar)" es el último recurso, nunca el default cuando hay coincidencia.
 *
 *  Componente COMPARTIDO por las dos superficies de aprobación (bandeja global de
 *  Requisiciones y Salidas › atender), para que el mapeo y AS8 (nombres largos vía
 *  el picker) sean idénticos en ambas. Emite `itemsChange` en cada cambio; el padre
 *  guarda la última lista y la envía a `aprobar_requisicion`. */
@Component({
  selector: 'app-requisicion-items-mapper',
  imports: [DecimalPipe, ArticuloPicker, QtyStepper, Icon, TranslatePipe],
  templateUrl: './requisicion-items-mapper.html',
  styleUrl: './requisicion-items-mapper.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RequisicionItemsMapper {
  solicitud = input<SolicitudMaterial | null>(null);
  articulos = input<Articulo[]>([]);
  categorias = input<Categoria[]>([]);
  /** Stock disponible por articulo_id en el almacén elegido (para decidir despacho vs compra). */
  stock = input<Record<string, number>>({});
  /** EM16c — cantidad que Odoo reporta ahora en ese almacén; si difiere de la del SGC se avisa. */
  stockOdoo = input<Record<string, number>>({});
  /** EM16c — nombre del almacén de despacho elegido: el stock se rotula «En Bodega Central: 204», no un número suelto. */
  bodegaNombre = input<string | null>(null);
  /** EI12 — texto «N en otro almacén» cuando el almacén elegido no tiene existencia. */
  hayEnOtros = input<(articuloId: string | null) => string | null>(() => null);
  /** DB9 — avance por renglón (solicitado/despachado/cubierto/pendiente). Cuando está,
   *  la cantidad se siembra con el PENDIENTE real (el pedido menos lo despachado y lo
   *  cubierto por material llegado a la obra), no con el solicitado — era la causa del
   *  reporte #e665fd63: Raykler veía 200 cuando el pendiente real era 185. */
  avance = input<RequisicionAvanceItem[]>([]);

  /** ED18 — muestra el selector «Del almacén / Comprar» por renglón y los atajos (solo la bandeja de Requisiciones). */
  permitirComprar = input(false);

  itemsChange = output<ReqItemMap[]>();

  items = signal<ReqItemMap[]>([]);
  private seededKey: string | null = null;

  constructor() {
    // (Re)construye el mapeo cuando cambia la requisición o cuando el catálogo
    // termina de cargar (la key incluye el nº de artículos y de renglones de avance
    // para reseedear una vez que llegan). No re-siembra en cada tick, para no pisar
    // las ediciones.
    effect(() => {
      const s = this.solicitud();
      const arts = this.articulos();
      const av = this.avance();
      const key = s ? `${s.id}:${arts.length}:${av.length}` : null;
      if (key === this.seededKey) return;
      this.seededKey = key;
      const built = this.construir(s, arts);
      this.items.set(built);
      this.itemsChange.emit(built);
    });
  }

  private construir(s: SolicitudMaterial | null, arts: Articulo[]): ReqItemMap[] {
    if (!s) return [];
    const activos = arts.filter((a) => a.activo);
    const byId = new Map(activos.map((a) => [a.id, a] as const));
    const avancePorItem = new Map(this.avance().filter((a) => a.item_id).map((a) => [a.item_id, a] as const));
    return (s.items ?? []).map((i) => {
      const av = i.id ? avancePorItem.get(i.id) : undefined;
      // DB9 — con avance: a despachar = pendiente real; sin avance (aún cargando
      // o RPC vacío), el solicitado de siempre.
      const cantidad = av ? Math.max(0, av.pendiente) : i.cantidad;
      const base = {
        descripcion: i.descripcion, unidad: i.unidad ?? null, cantidad, talla: i.talla ?? null, item_id: i.id ?? null,
        solicitado: av?.solicitado ?? i.cantidad, despachado: av?.despachado ?? 0, cubierto: av?.cubierto ?? 0,
      };
      // 0) ya se eligió el artículo a despachar («Cambiar artículo» / aprobación
      //    anterior): manda sobre el de origen, si no el stock sale del equivocado.
      if (i.articulo_despacho_id && byId.has(i.articulo_despacho_id)) {
        return { ...base, articulo_id: i.articulo_despacho_id, match_source: 'manual' as const, score: 1 };
      }
      // 1) el renglón ya trae el artículo del catálogo desde el origen (lo eligió
      //    quien creó la requisición en la app): se preselecciona tal cual.
      if (i.articulo_id && byId.has(i.articulo_id)) {
        return { ...base, articulo_id: i.articulo_id, match_source: 'origen' as const, score: 1 };
      }
      // 2) texto libre: coincidencia difusa (>=0.5). "Sin artículo" es el último recurso.
      const best = mejorCoincidenciaArticulo(i.descripcion, activos, 0.5);
      if (best) {
        return { ...base, articulo_id: best.articulo.id, match_source: 'sugerido' as const, score: best.score };
      }
      return { ...base, articulo_id: null, match_source: null, score: 0 };
    });
  }

  private commit(next: ReqItemMap[]) {
    this.items.set(next);
    this.itemsChange.emit(next);
  }

  updateArticulo(index: number, sel: ArticuloPickerSelection) {
    const art = sel.articuloId ? this.articulos().find((a) => a.id === sel.articuloId) : null;
    this.commit(
      this.items().map((it, i) => {
        if (i !== index) return it;
        // En un renglón agregado por el aprobador, la descripción es solo una etiqueta:
        // al elegir el artículo se refleja su nombre real.
        const descripcion = it.match_source === 'agregado' && art ? art.nombre : it.descripcion;
        return {
          ...it,
          descripcion,
          articulo_id: sel.articuloId,
          match_source: (sel.articuloId
            ? it.match_source === 'agregado' ? 'agregado' : 'manual'
            : it.match_source === 'agregado' ? 'agregado' : null) as ReqItemMap['match_source'],
          score: sel.articuloId ? 1 : 0,
        };
      }),
    );
  }

  /** ED18 — cambia el modo de un renglón. */
  setModo(index: number, modo: string) {
    const m: ModoRenglon = modo === 'comprar' ? 'comprar' : 'despachar';
    this.commit(this.items().map((it, i) => (i === index ? { ...it, modo: m } : it)));
  }

  /** ED18 — atajo: todos los renglones al mismo modo. */
  setTodos(modo: ModoRenglon) {
    this.commit(this.items().map((it) => ({ ...it, modo })));
  }

  updateCantidad(index: number, value: number | string) {
    const cantidad = Number(value);
    this.commit(this.items().map((it, i) => (i === index ? { ...it, cantidad } : it)));
  }

  /** El aprobador agrega un renglón que la obra no pidió pero hace falta. */
  add() {
    this.commit([
      ...this.items(),
      { descripcion: 'Renglón agregado por el aprobador', unidad: null, articulo_id: null, cantidad: 1, talla: null, match_source: 'agregado', score: 0 },
    ]);
  }

  remove(index: number) {
    // BT8 — quitar ≠ poner en cero. La X saca el renglón de la requisición (el
    // solicitante lo verá como no aprobado); poner 0 lo deja pendiente para otro despacho.
    const it = this.items()[index];
    const nombre = it?.descripcion?.trim() || 'este renglón';
    if (!confirm(`¿Quitar «${nombre}» de la requisición? El solicitante lo verá como no aprobado. (Para dejarlo pendiente, ponlo en cero en vez de quitarlo.)`)) return;
    this.commit(this.items().filter((_, i) => i !== index));
  }

  /** Stock disponible del artículo mapeado en el almacén elegido. */
  /** Cantidad de Odoo solo cuando NO coincide con la del SGC. */
  difiereOdoo(articuloId: string | null): number | null {
    if (!articuloId) return null;
    const odoo = this.stockOdoo()[articuloId];
    const sgc = this.stockOf(articuloId);
    return odoo === undefined || sgc === null || Math.abs(odoo - sgc) < 0.0001 ? null : odoo;
  }

  stockOf(articuloId: string | null): number | null {
    if (!articuloId) return null;
    const m = this.stock();
    return articuloId in m ? m[articuloId] : null;
  }
}
