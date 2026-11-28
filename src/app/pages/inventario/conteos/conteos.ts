import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { UbicacionesBodegaService, UbicacionBodegaOpcion } from '../../../../shared/services/ubicaciones-bodega.service';
import { ConteosService, Conteo, StockBodegaRow } from '../../../../shared/services/conteos.service';
import { MotionService } from '../../../../shared/services/motion.service';
import { BodegasService } from '../../../../shared/services/bodegas.service';
import { ArticulosService } from '../../../../shared/services/articulos.service';
import { CategoriasService } from '../../../../shared/services/categorias.service';
import { Articulo } from '../../../../shared/models/articulo.model';
import { Categoria } from '../../../../shared/models/categoria.model';
import { Bodega } from '../../../../shared/models/bodega.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { ArticuloPicker, ArticuloPickerSelection } from '../../../../shared/ui/articulo-picker/articulo-picker';
import { ToastService } from '../../../../shared/services/toast.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import { UserService } from '../../../core/services/user.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { DateRangeFilter, RangoFecha } from '../../../../shared/ui/date-range-filter/date-range-filter';
import { Paginator } from '../../../../shared/ui/paginator/paginator';
import { Icon } from '../../../../shared/ui/icon/icon';
import { formatFechaHoraDisplay } from '../../../../shared/utils/fecha.util';
import { OdooSyncEstado } from '../../../../shared/ui/odoo-sync-estado/odoo-sync-estado';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

interface ChequeoRow extends StockBodegaRow {
  contada: number;
  /** CC1 — fila añadida a mano desde el catálogo (no venía con stock). */
  agregado?: boolean;
}

/** Conteo / ajuste history + registro de chequeo semanal de almacén (A5). */
@Component({
  selector: 'app-inventario-conteos',
  imports: [FormsModule, FormDrawer, Skeleton, DateRangeFilter, Paginator, Icon, ArticuloPicker, TranslatePipe, OdooSyncEstado],
  templateUrl: './conteos.html',
  styleUrl: './conteos.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Conteos implements OnInit {
  private service = inject(ConteosService);
  private ubicacionesSvc = inject(UbicacionesBodegaService);
  private motion = inject(MotionService);
  private bodegasService = inject(BodegasService);
  private articulosService = inject(ArticulosService);
  private categoriasService = inject(CategoriasService);
  private toast = inject(ToastService);
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  private datosPrueba = inject(DatosPruebaService);
  private userService = inject(UserService);
  protected i18n = inject(I18nService);

  // Z5(d) — datos de prueba (solo admin).
  esAdmin = computed(() => this.userService.hasRole('admin'));
  mostrarPrueba = this.datosPruebaViewSvc.ver;
  // AT22 — created_at con fecha + hora exacta (12h a.m./p.m.) homologado.
  readonly formatFechaHora = formatFechaHoraDisplay;

  conteos = signal<Conteo[]>([]);
  bodegas = signal<Bodega[]>([]);
  // CC1 — catálogo oficial para "Agregar artículo" en los drawers de conteo.
  catalogoArticulos = signal<Articulo[]>([]);
  categorias = signal<Categoria[]>([]);
  // AT14/AT26 — datos de prueba fuera de los selectores de almacén para no-admin.
  bodegasVisibles = computed(() => this.datosPruebaViewSvc.visibles(this.bodegas()));
  loading = signal(true);
  error = signal('');
  search = signal('');
  // R9 — filtros por almacén y rango de fecha.
  filtroBodega = signal('');
  desde = signal('');
  hasta = signal('');
  expandedId = signal<string | null>(null);

  page = signal(1);
  readonly PAGE_SIZE = 20;

  // Filtros con reset de paginación.
  onSearch(v: string) { this.search.set(v); this.page.set(1); }
  onFiltroBodega(v: string) { this.filtroBodega.set(v); this.page.set(1); }
  onRango(r: RangoFecha) { this.desde.set(r.desde ?? ''); this.hasta.set(r.hasta ?? ''); this.page.set(1); }
  hayFiltros = computed(() => !!(this.search() || this.filtroBodega() || this.desde() || this.hasta()));
  limpiarFiltros() { this.search.set(''); this.filtroBodega.set(''); this.desde.set(''); this.hasta.set(''); this.page.set(1); }

  // ── Chequeo semanal (create) ──
  drawerOpen = signal(false);
  saving = signal(false);
  saveError = signal('');
  chequeoBodegaId = signal<string>('');
  chequeoObs = signal<string>('');
  loadingStock = signal(false);
  chequeoRows = signal<ChequeoRow[]>([]);
  // CC1 — buscador + "solo con diferencia" del chequeo semanal.
  chqSearch = signal('');
  chqSoloDif = signal(false);
  chequeoRowsVisibles = computed(() => this.filtrarFilas(this.chequeoRows(), this.chqSearch(), this.chqSoloDif()));

  /** CC1 — normaliza (minúsculas, sin acentos) para búsqueda amigable. */
  private norm(s: string | null | undefined): string {
    return (s ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');
  }
  /** CC1 — filtra por nombre/código (NFD) y, opcionalmente, solo filas con diferencia. */
  private filtrarFilas(rows: ChequeoRow[], search: string, soloDif: boolean): ChequeoRow[] {
    const q = this.norm(search);
    return rows.filter((r) => {
      if (q) {
        const t = `${this.norm(r.articulo?.nombre)} ${this.norm(r.articulo?.codigo)}`;
        if (!t.includes(q)) return false;
      }
      if (soloDif && (r.contada == null || Number(r.contada) === Number(r.cantidad))) return false;
      return true;
    });
  }

  filtered = computed(() => {
    const q = this.search().toLowerCase().trim();
    const bod = this.filtroBodega();
    const desde = this.desde();
    const hasta = this.hasta();
    const verPrueba = this.esAdmin() && this.mostrarPrueba();
    return this.conteos().filter((c) => {
      if (c.es_prueba && !verPrueba) return false;
      if (q && !(c.bodega?.nombre ?? '').toLowerCase().includes(q) && !(c.creado?.nombre ?? '').toLowerCase().includes(q)) return false;
      if (bod && c.bodega_id !== bod) return false;
      // c.created_at es timestamp ISO; comparamos solo la parte de fecha.
      const fecha = (c.created_at ?? '').slice(0, 10);
      if (desde && fecha < desde) return false;
      if (hasta && fecha > hasta) return false;
      return true;
    });
  });

  paginated = computed(() => {
    const start = (this.page() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  async ngOnInit() {
    this.loading.set(true);
    try {
      const [conteos, bodegas, articulos, categorias] = await Promise.all([
        this.service.getAll(),
        this.bodegasService.getAll(),
        this.articulosService.getAll(),
        this.categoriasService.getAll(),
      ]);
      this.conteos.set(conteos);
      this.bodegas.set(bodegas.filter((b) => b.activo));
      this.catalogoArticulos.set(articulos);
      this.categorias.set(categorias);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('Error al cargar.'));
    } finally {
      this.loading.set(false);
    }
  }

  toggle(id: string) {
    this.expandedId.set(this.expandedId() === id ? null : id);
  }

  diff(antes: number, contada: number): string {
    const d = contada - antes;
    return d > 0 ? `+${d}` : `${d}`;
  }

  // R9 — % de desviación del conteo (contada vs antes).
  pctDesvio(antes: number, contada: number): string {
    if (!antes) return contada ? '—' : '0%';
    const pct = ((contada - antes) / antes) * 100;
    const r = Math.round(pct);
    return `${r > 0 ? '+' : ''}${r}%`;
  }

  // R9 — totales del conteo: ítems ajustados (Δ≠0) y ajuste neto (±).
  totales(c: Conteo): { ajustados: number; neto: number } {
    const items = c.items ?? [];
    let ajustados = 0;
    let neto = 0;
    for (const it of items) {
      const d = it.cantidad_contada - it.cantidad_antes;
      if (d !== 0) ajustados++;
      neto += d;
    }
    return { ajustados, neto };
  }

  esChequeo(c: Conteo): boolean {
    return c.tipo === 'chequeo_semanal';
  }

  // Z5(d) — marcar/desmarcar un conteo como dato de prueba (solo admin).
  async marcarPrueba(item: Conteo, valor: boolean) {
    if (!this.esAdmin()) return;
    try {
      await this.datosPrueba.marcar('conteos_inventario', item.id, valor);
      this.conteos.update((l) => l.map((x) => (x.id === item.id ? { ...x, es_prueba: valor } : x)));
      this.toast.success(this.i18n.t(valor ? 'Marcado como prueba' : 'Desmarcado'), '');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  // Z5(d) — eliminar definitivamente un conteo marcado como prueba (solo admin).
  async eliminarPrueba(item: Conteo) {
    if (!this.esAdmin() || !item.es_prueba) return;
    const nombre = item.bodega?.nombre ?? this.i18n.t('este almacén');
    if (!confirm(this.i18n.t('¿Eliminar definitivamente el conteo de "{n}"? Esta acción no se puede deshacer.', { n: nombre }))) return;
    try {
      await this.datosPrueba.eliminar('conteos_inventario', item.id);
      this.conteos.update((l) => l.filter((x) => x.id !== item.id));
      if (this.expandedId() === item.id) this.expandedId.set(null);
      this.toast.success(this.i18n.t('Conteo de prueba eliminado'), '');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  // ── Chequeo semanal ──
  openChequeo() {
    this.saveError.set('');
    this.chequeoBodegaId.set('');
    this.chequeoObs.set('');
    this.chequeoRows.set([]);
    this.chqSearch.set('');
    this.chqSoloDif.set(false);
    this.drawerOpen.set(true);
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  async onChequeoBodegaChange(bodegaId: string) {
    this.chequeoBodegaId.set(bodegaId);
    this.chequeoRows.set([]);
    if (!bodegaId) return;
    this.loadingStock.set(true);
    try {
      const stock = await this.service.getStockDeBodega(bodegaId);
      // physical count defaults to the system quantity; the user corrects it.
      this.chequeoRows.set(stock.map((s) => ({ ...s, contada: Number(s.cantidad) })));
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : this.i18n.t('Error al cargar el stock del almacén.'));
    } finally {
      this.loadingStock.set(false);
    }
  }

  updateContada(articuloId: string, value: string) {
    this.chequeoRows.update((rows) =>
      rows.map((r) => (r.articulo_id === articuloId ? { ...r, contada: Number(value) } : r)),
    );
  }

  // ── BL4 — Conteo físico (stock real, sin tocar el ledger) ──
  cfDrawerOpen = signal(false);
  cfBodegaId = signal<string>('');
  cfCiego = signal(false);
  /** EB-09 — conteo por ubicación: con más de una ubicación activa hay que elegir cuál se cuenta (hoy ninguna bodega las tiene). */
  cfUbicaciones = signal<UbicacionBodegaOpcion[]>([]);
  cfUbicacionId = signal<string>('');
  cfConteoId = signal<string>('');
  cfRows = signal<ChequeoRow[]>([]);
  cfSaving = signal(false);
  cfError = signal('');
  // CC1 — buscador, "solo con diferencia" y "agregar artículo" del conteo físico.
  cfSearch = signal('');
  cfSoloDif = signal(false);
  cfRowsVisibles = computed(() => this.filtrarFilas(this.cfRows(), this.cfSearch(), this.cfSoloDif()));
  /** CC1 — catálogo oficial (activos) sin los que ya están en la hoja. */
  cfArticulosDisponibles = computed(() => {
    const ya = new Set(this.cfRows().map((r) => r.articulo_id));
    return this.catalogoArticulos().filter((a) => a.activo && !ya.has(a.id));
  });

  openConteoFisico() {
    this.cfError.set('');
    this.cfBodegaId.set('');
    this.cfUbicaciones.set([]);
    this.cfUbicacionId.set('');
    this.cfCiego.set(false);
    this.cfConteoId.set('');
    this.cfRows.set([]);
    this.cfSearch.set('');
    this.cfSoloDif.set(false);
    this.cfDrawerOpen.set(true);
  }

  /** CC1 — agrega un artículo del catálogo a la hoja (Sistema = 0), lo enfoca. */
  cfAgregarArticulo(sel: ArticuloPickerSelection) {
    if (!sel.articuloId) return;
    const a = this.catalogoArticulos().find((x) => x.id === sel.articuloId);
    if (!a) return;
    if (this.cfRows().some((r) => r.articulo_id === a.id)) return;
    const row: ChequeoRow = {
      articulo_id: a.id,
      cantidad: 0,
      articulo: { nombre: a.nombre, codigo: a.codigo },
      contada: null as unknown as number,
      agregado: true,
    };
    this.cfRows.update((rows) => [row, ...rows]);
    this.focusFila(a.id);
  }

  private focusFila(articuloId: string) {
    setTimeout(() => {
      const el = document.querySelector(`input[data-artid="${articuloId}"]`) as HTMLInputElement | null;
      el?.focus();
    }, 30);
  }
  closeCfDrawer() { this.cfDrawerOpen.set(false); }

  async onCfBodegaChange(bodegaId: string) {
    this.cfBodegaId.set(bodegaId);
    this.cfRows.set([]);
    this.cfConteoId.set('');
    this.cfError.set('');
    this.cfUbicaciones.set([]);
    this.cfUbicacionId.set('');
    if (!bodegaId) return;
    // EB-09 — con varias ubicaciones se cuenta UNA a la vez (la principal viene preseleccionada); sin subdivisiones, todo como siempre.
    const ubicaciones = await this.ubicacionesSvc.deBodega(bodegaId).catch(() => [] as UbicacionBodegaOpcion[]);
    if (this.cfBodegaId() !== bodegaId) return; // respuesta tardía de otro almacén
    this.cfUbicaciones.set(ubicaciones);
    if (ubicaciones.length > 1) this.cfUbicacionId.set((ubicaciones.find((u) => u.principal) ?? ubicaciones[0]).id);
    await this.abrirConteoCf();
  }

  async onCfUbicacionChange(ubicacionId: string) {
    this.cfUbicacionId.set(ubicacionId);
    this.cfRows.set([]);
    this.cfConteoId.set('');
    this.cfError.set('');
    if (!ubicacionId) return;
    await this.abrirConteoCf();
  }

  private async abrirConteoCf() {
    const bodegaId = this.cfBodegaId();
    const ubicacionId = this.cfUbicaciones().length > 1 ? this.cfUbicacionId() || null : null;
    if (!bodegaId) return;
    this.loadingStock.set(true);
    try {
      const id = await this.service.conteoFisicoAbrir(bodegaId, this.cfCiego(), ubicacionId);
      this.cfConteoId.set(id);
      const [stock, det] = await Promise.all([
        ubicacionId ? this.service.getStockDeUbicacion(ubicacionId) : this.service.getStockDeBodega(bodegaId),
        this.service.conteoFisicoDetalle(id),
      ]);
      this.cfCiego.set(det.ciego); // reanudar respeta cómo se abrió
      const saved = new Map(det.items.map((i) => [i.articulo_id, i.cantidad_contada]));
      const rows: ChequeoRow[] = stock.map((s) => ({
        ...s,
        contada: saved.has(s.articulo_id)
          ? (saved.get(s.articulo_id) ?? (null as unknown as number))
          : (det.ciego ? (null as unknown as number) : Number(s.cantidad)),
      }));
      // CC1 — los ítems del borrador que ya no están en el stock (artículos
      // agregados a mano, Sistema 0) se reincorporan a la hoja al reabrir.
      const stockIds = new Set(stock.map((s) => s.articulo_id));
      const extra: ChequeoRow[] = det.items
        .filter((i) => !stockIds.has(i.articulo_id))
        .map((i) => {
          const a = this.catalogoArticulos().find((x) => x.id === i.articulo_id);
          return {
            articulo_id: i.articulo_id,
            cantidad: 0,
            articulo: { nombre: a?.nombre ?? '—', codigo: a?.codigo ?? '' },
            contada: (i.cantidad_contada ?? (null as unknown as number)) as number,
            agregado: true,
          };
        });
      this.cfRows.set([...extra, ...rows]);
    } catch (e: unknown) {
      this.cfError.set(e instanceof Error ? e.message : this.i18n.t('Error al abrir el conteo.'));
    } finally {
      this.loadingStock.set(false);
    }
  }

  updateCfContada(articuloId: string, value: string) {
    this.cfRows.update((rows) =>
      rows.map((r) => (r.articulo_id === articuloId ? { ...r, contada: value === '' ? (null as unknown as number) : Number(value) } : r)),
    );
  }

  private cfItemsPayload() {
    return this.cfRows().map((r) => ({ articulo_id: r.articulo_id, cantidad_contada: r.contada ?? null }));
  }

  async guardarBorrador() {
    if (!this.cfConteoId() || this.cfSaving()) return;
    this.cfSaving.set(true);
    this.cfError.set('');
    try {
      await this.service.conteoFisicoGuardar(this.cfConteoId(), this.cfItemsPayload());
      this.toast.success(this.i18n.t('Borrador guardado'), 'Puedes cerrar y retomarlo luego.');
    } catch (e: unknown) {
      this.cfError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo guardar el borrador.'));
    } finally {
      this.cfSaving.set(false);
    }
  }

  async aplicarConteoFisico() {
    if (!this.cfConteoId() || this.cfSaving()) return;
    const conCantidad = this.cfRows().some((r) => r.contada != null);
    if (!conCantidad) { this.cfError.set(this.i18n.t('Registra al menos una cantidad contada.')); return; }
    const motivo = prompt(this.i18n.t('Motivo del conteo físico (queda en la auditoría):'));
    if (motivo === null) return;
    if (!motivo.trim()) { this.toast.error(this.i18n.t('El motivo es obligatorio.')); return; }
    this.cfSaving.set(true);
    this.cfError.set('');
    try {
      await this.service.conteoFisicoGuardar(this.cfConteoId(), this.cfItemsPayload());
      await this.service.conteoFisicoCerrar(this.cfConteoId());
      const r = await this.service.conteoFisicoAplicar(this.cfConteoId(), motivo.trim());
      this.toast.success(this.i18n.t('Stock real aplicado'), this.i18n.t('{n} artículo(s) ajustado(s), sin mover el kardex.', { n: r.ajustados }));
      this.motion.momento('checklist');
      this.conteos.set(await this.service.getAll());
      this.cfDrawerOpen.set(false);
    } catch (e: unknown) {
      this.cfError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo aplicar el conteo.'));
    } finally {
      this.cfSaving.set(false);
    }
  }

  esConteoFisico(c: Conteo): boolean { return c.tipo === 'conteo_fisico'; }

  async deshacerConteoFisico(c: Conteo) {
    const nombre = c.bodega?.nombre ?? this.i18n.t('este almacén');
    if (!confirm(this.i18n.t('¿Deshacer el conteo físico de "{n}"? Restaura la existencia previa.', { n: nombre }))) return;
    try {
      await this.service.conteoFisicoDeshacer(c.id);
      this.toast.success(this.i18n.t('Conteo deshecho'), 'Se restauró la existencia previa.');
      this.conteos.set(await this.service.getAll());
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo deshacer'), e instanceof Error ? e.message : undefined);
    }
  }

  async onSaveChequeo() {
    const bodegaId = this.chequeoBodegaId();
    if (!bodegaId) {
      this.saveError.set(this.i18n.t('Selecciona el almacén.'));
      return;
    }
    const rows = this.chequeoRows();
    if (rows.length === 0) {
      this.saveError.set(this.i18n.t('El almacén no tiene artículos con stock para chequear.'));
      return;
    }
    if (this.saving()) return;
    this.saving.set(true);
    this.saveError.set('');
    try {
      await this.service.registrarChequeoSemanal(
        bodegaId,
        this.chequeoObs() || null,
        rows.map((r) => ({ articulo_id: r.articulo_id, cantidad_contada: r.contada })),
      );
      const dif = rows.filter((r) => r.contada !== Number(r.cantidad)).length;
      this.toast.success(
        this.i18n.t('Chequeo semanal registrado'),
        dif > 0 ? this.i18n.t('{n} diferencia(s) detectada(s) — se notificó a Dirección.', { n: dif }) : this.i18n.t('Sin diferencias con el sistema.'),
      );
      this.conteos.set(await this.service.getAll());
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : this.i18n.t('Error al guardar el chequeo.'));
    } finally {
      this.saving.set(false);
    }
  }
}
