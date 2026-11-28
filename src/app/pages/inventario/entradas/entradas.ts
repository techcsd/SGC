import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
  DestroyRef,
} from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { ListaEstadoService } from '../../../../shared/services/lista-estado.service';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { EntradasService, RecepcionConfirmacion } from '../../../../shared/services/entradas.service';
import { ArticulosService } from '../../../../shared/services/articulos.service';
import { BodegasService } from '../../../../shared/services/bodegas.service';
import { UbicacionesBodegaService, UbicacionBodegaOpcion } from '../../../../shared/services/ubicaciones-bodega.service';
import { CategoriasService } from '../../../../shared/services/categorias.service';
import { ProveedoresService } from '../../../../shared/services/proveedores.service';
import { OrdenesCompraService } from '../../../../shared/services/ordenes-compra.service';
import { ProyectosService } from '../../../../shared/services/proyectos.service';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { DatosPruebaService, TablaPrueba } from '../../../../shared/services/datos-prueba.service';
import { EntradaInventario, EntradaItemFormData, OrigenEntrada } from '../../../../shared/models/entrada.model';
import { Proyecto } from '../../../../shared/models/proyecto.model';
import { Articulo } from '../../../../shared/models/articulo.model';
import { Bodega } from '../../../../shared/models/bodega.model';
import { Categoria } from '../../../../shared/models/categoria.model';
import { Proveedor } from '../../../../shared/models/proveedor.model';
import { OrdenCompra } from '../../../../shared/models/orden-compra.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { QtyStepper } from '../../../../shared/ui/qty-stepper/qty-stepper';
import { DateRangeFilter, RangoFecha } from '../../../../shared/ui/date-range-filter/date-range-filter';
import { HighlightItemDirective } from '../../../../shared/directives/highlight-item.directive';
import { formatFechaDisplay, todayIso } from '../../../../shared/utils/fecha.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { comprimirImagen } from '../../../../shared/utils/comprimir-imagen.util';
import { Lightbox } from '../../../../shared/ui/lightbox/lightbox';
import { Icon } from '../../../../shared/ui/icon/icon';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { MotionService } from '../../../../shared/services/motion.service';
import { ArticuloPicker, ArticuloPickerSelection } from '../../../../shared/ui/articulo-picker/articulo-picker';
import { OdooSyncEstado } from '../../../../shared/ui/odoo-sync-estado/odoo-sync-estado';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

/**
 * QA-OC6 — fila del formulario de "Registrar entrada". `ocDescripcion` es solo
 * una ayuda visual (el renglón libre de la OC que originó esta fila); nunca se
 * envía como tal al servidor más allá de viajar como propiedad extra ignorada.
 */
interface EntradaItemRow extends EntradaItemFormData {
  ocDescripcion?: string;
}

// CX3.2 — snapshot de filtros/página recordado mientras la persona siga en
// Inventario (ver ListaEstadoService).
interface EstadoEntradas {
  searchQuery: string;
  selectedBodega: string;
  dateFrom: string;
  dateTo: string;
  currentPage: number;
}

@Component({
  selector: 'app-entradas',
  imports: [Skeleton, ReactiveFormsModule, FormDrawer, DecimalPipe, QtyStepper, DateRangeFilter, HighlightItemDirective, Lightbox, Icon, StaggerDirective, ArticuloPicker, TranslatePipe, OdooSyncEstado],
  templateUrl: './entradas.html',
  styleUrl: './entradas.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Entradas implements OnInit {
  private entradasService = inject(EntradasService);
  private ubicacionesSvc = inject(UbicacionesBodegaService);
  private destroyRef = inject(DestroyRef);
  private articulosService = inject(ArticulosService);
  private bodegasService = inject(BodegasService);
  private categoriasService = inject(CategoriasService);
  private proveedoresService = inject(ProveedoresService);
  private ordenesCompraService = inject(OrdenesCompraService);
  private proyectosService = inject(ProyectosService);
  private userService = inject(UserService);
  private route = inject(ActivatedRoute);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private motion = inject(MotionService);
  private datosPrueba = inject(DatosPruebaService);
  private listaEstado = inject(ListaEstadoService);
  // CX3.2 — clave de pantalla para recordar filtros/página mientras la persona
  // siga en Inventario (se limpia al cambiar de módulo o cerrar sesión).
  private readonly ESTADO_KEY = 'inventario.entradas';

  // T2 — solo admin ve/gestiona datos de prueba.
  esAdmin = computed(() => this.userService.hasRole('admin'));
  readonly TABLA_PRUEBA: TablaPrueba = 'entradas_inventario';

  // ── Data state ──────────────────────────────────────────
  entries = signal<EntradaInventario[]>([]);
  articulos = signal<Articulo[]>([]);
  categorias = signal<Categoria[]>([]);
  bodegas = signal<Bodega[]>([]);
  // AT14/AT26 — datos de prueba fuera de los selectores de almacén para no-admin.
  bodegasVisibles = computed(() => this.datosPruebaViewSvc.visibles(this.bodegas()));
  proveedores = signal<Proveedor[]>([]);
  // DS-25: ids que ofrecen los selectores (null = sin restricción). Ratificados o con movimiento real.
  proveedoresSelectorIds = signal<Set<string> | null>(null);
  ordenesCompra = signal<OrdenCompra[]>([]);
  proyectos = signal<Proyecto[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedBodega = signal('');
  dateFrom = signal('');
  dateTo = signal('');
  // T2 — mostrar datos de prueba (solo admin; por defecto ocultos).
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  mostrarPrueba = this.datosPruebaViewSvc.ver;
  // AA21 — crear la entrada directamente como dato de prueba (solo admin).
  crearComoPrueba = signal(false);

  // ── Pagination ───────────────────────────────────────────
  currentPage = signal(1);
  readonly PAGE_SIZE = 20;

  // ── R8 — Detalle read-only de una entrada ────────────────
  detailOpen = signal(false);
  detailEntrada = signal<EntradaInventario | null>(null);
  // AF1 — thumbnail de la foto de la entrada + evidencia de confirmaciones.
  detailFotoThumb = signal<string | null>(null);
  detailFirmaThumb = signal<string | null>(null); // AF10
  detailConfirmaciones = signal<RecepcionConfirmacion[]>([]);
  detailConfFotos = signal<Record<string, string>>({});
  async openDetail(e: EntradaInventario) {
    this.detailEntrada.set(e);
    this.detailOpen.set(true);
    this.detailFotoThumb.set(null);
    this.detailFirmaThumb.set(null);
    this.detailConfirmaciones.set([]);
    this.detailConfFotos.set({});
    if (e.foto_path) {
      this.entradasService.getFotoUrl(e.foto_path, { width: 220, quality: 75 }).then((u) => u && this.detailFotoThumb.set(u));
    }
    // AF10 — firma de quien recibe.
    if (e.firma_path) {
      this.entradasService.getFotoUrl(e.firma_path, { width: 320, quality: 80 }).then((u) => u && this.detailFirmaThumb.set(u));
    }
    try {
      const confs = await this.entradasService.getConfirmaciones('entrada', e.id);
      this.detailConfirmaciones.set(confs);
      for (const c of confs) {
        for (const p of c.fotos ?? []) {
          this.entradasService.getFotoUrl(p, { width: 220, quality: 75 }).then((u) => {
            if (u) this.detailConfFotos.update((m) => ({ ...m, [p]: u }));
          });
        }
      }
    } catch { /* el detalle no debe romperse por las confirmaciones */ }
  }
  closeDetail() {
    this.detailOpen.set(false);
  }
  confThumb(path: string): string | null {
    return this.detailConfFotos()[path] ?? null;
  }
  /** Abre cualquier foto (por path) en grande dentro de la página. */
  async verFotoPath(path: string) {
    const url = await this.entradasService.getFotoUrl(path);
    if (url) this.fotoLightbox.set(url);
  }

  // ── AF2 — Confirmar entrada = proceso con evidencia (3 hojas) ─────────────
  confirmOpen = signal(false);
  confirmEntrada = signal<EntradaInventario | null>(null);
  confirmStep = signal<'resumen' | 'evidencia' | 'confirmar'>('resumen');
  confirmSaving = signal(false);
  confirmError = signal('');
  puedeRemoto = signal(false);
  confirmModo = signal<'presencial' | 'remota'>('presencial');
  confirmNotas = signal('');
  confirmFotos = signal<{ file: File; url: string }[]>([]);
  confirmItems = signal<{ articulo_id: string; nombre: string; unidad: string; cantidad_enviada: number; cantidad_recibida: number }[]>([]);

  confirmTitle = computed(() => {
    switch (this.confirmStep()) {
      case 'evidencia': return 'Evidencia de lo recibido';
      case 'confirmar': return 'Confirmar recepción';
      default: return 'Revisa lo que recibes';
    }
  });

  // ── BR4 — Rechazar recepción (motivo obligatorio; no mueve stock) ──────────
  rechazarId = signal<string | null>(null);
  rechazoMotivo = signal('');
  rechazoSaving = signal(false);
  rechazoError = signal('');

  openRechazar(e: EntradaInventario) {
    this.rechazarId.set(e.id);
    this.rechazoMotivo.set('');
    this.rechazoError.set('');
  }
  cancelarRechazo() {
    this.rechazarId.set(null);
    this.rechazoMotivo.set('');
    this.rechazoError.set('');
  }
  async confirmarRechazo(e: EntradaInventario) {
    const motivo = this.rechazoMotivo().trim();
    if (!motivo || this.rechazoSaving()) return;
    this.rechazoSaving.set(true);
    this.rechazoError.set('');
    try {
      await this.entradasService.rechazarRecepcion('entrada', e.id, motivo);
      this.toast.success(this.i18n.t('Entrada rechazada'), 'Se avisó al emisor para corregir y reenviar.');
      this.cancelarRechazo();
      this.closeDetail();
      await this.loadAll();
    } catch (err) {
      this.rechazoError.set(err instanceof Error ? err.message : 'No se pudo rechazar.');
    } finally {
      this.rechazoSaving.set(false);
    }
  }

  hayDiferencias = computed(() => this.confirmItems().some((i) => i.cantidad_recibida !== i.cantidad_enviada));

  async openConfirmar(e: EntradaInventario) {
    if (!e.pendiente_confirmacion) return;
    this.confirmEntrada.set(e);
    this.confirmStep.set('resumen');
    this.confirmError.set('');
    this.confirmNotas.set('');
    this.confirmModo.set('presencial');
    this.clearConfirmFotos();
    const props = (e.items_propuestos ?? []) as { articulo_id: string; cantidad: number | string }[];
    const arts = this.articulos();
    this.confirmItems.set(
      props.map((p) => {
        const a = arts.find((x) => x.id === p.articulo_id);
        const cant = Number(p.cantidad ?? 0);
        return {
          articulo_id: p.articulo_id,
          nombre: a?.nombre ?? '—',
          unidad: a?.unidad ?? '',
          cantidad_enviada: cant,
          cantidad_recibida: cant,
        };
      }),
    );
    this.puedeRemoto.set(await this.entradasService.puedeConfirmarRemoto());
    this.confirmOpen.set(true);
  }

  closeConfirmar() {
    this.confirmOpen.set(false);
    this.clearConfirmFotos();
  }

  updateRecibida(index: number, value: number | string) {
    const n = Math.max(0, Number(value) || 0);
    this.confirmItems.update((list) => list.map((it, i) => (i === index ? { ...it, cantidad_recibida: n } : it)));
  }

  async onConfirmFotoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    for (const f of files) {
      const c = await comprimirImagen(f);
      this.confirmFotos.update((list) => [...list, { file: c, url: URL.createObjectURL(c) }]);
    }
  }

  removeConfirmFoto(index: number) {
    const item = this.confirmFotos()[index];
    if (item) URL.revokeObjectURL(item.url);
    this.confirmFotos.update((list) => list.filter((_, i) => i !== index));
  }

  private clearConfirmFotos() {
    for (const f of this.confirmFotos()) URL.revokeObjectURL(f.url);
    this.confirmFotos.set([]);
  }

  confirmAvanzar() {
    this.confirmError.set('');
    if (this.confirmStep() === 'resumen') {
      this.confirmStep.set('evidencia');
      return;
    }
    if (this.confirmStep() === 'evidencia') {
      if (this.confirmFotos().length === 0) {
        this.confirmError.set(this.i18n.t('Agrega al menos una foto de lo que estás confirmando.'));
        return;
      }
      this.confirmStep.set('confirmar');
    }
  }

  confirmVolver() {
    this.confirmError.set('');
    if (this.confirmStep() === 'confirmar') this.confirmStep.set('evidencia');
    else if (this.confirmStep() === 'evidencia') this.confirmStep.set('resumen');
  }

  async ejecutarConfirmacion() {
    const e = this.confirmEntrada();
    if (!e || this.confirmSaving()) return;
    this.confirmSaving.set(true);
    this.confirmError.set('');
    try {
      const items = this.confirmItems().map((i) => ({ articulo_id: i.articulo_id, cantidad: i.cantidad_recibida }));
      await this.entradasService.confirmarConEvidencia(e.id, {
        items,
        fotos: this.confirmFotos().map((f) => f.file),
        notas: this.confirmNotas().trim() || null,
        modo: this.confirmModo(),
      });
      this.motion.momento('entrada'); // CL2 — caja entra al almacén
      this.toast.success(this.i18n.t('Recepción confirmada'), 'Se registró la evidencia y se actualizó el stock.');
      this.confirmOpen.set(false);
      this.clearConfirmFotos();
      await this.loadAll();
    } catch (err: unknown) {
      this.confirmError.set(err instanceof Error ? err.message : 'No se pudo confirmar.');
    } finally {
      this.confirmSaving.set(false);
    }
  }

  // ── T2 — datos de prueba (solo admin) ────────────────────
  /** Marca o desmarca la entrada como dato de prueba. */
  async marcarPrueba(e: EntradaInventario, valor: boolean) {
    if (!this.esAdmin()) return;
    try {
      // AA21b — ajusta el stock al marcar/desmarcar (revierte/re-aplica el efecto).
      await this.datosPrueba.marcarMovimiento('entradas_inventario', e.id, valor);
      this.entries.update((list) => list.map((x) => (x.id === e.id ? { ...x, es_prueba: valor } : x)));
      this.detailEntrada.update((d) => (d && d.id === e.id ? { ...d, es_prueba: valor } : d));
      this.toast.success(
        this.i18n.t(valor ? 'Marcada como prueba' : 'Prueba quitada'),
        valor ? 'La entrada se ocultará del listado.' : 'La entrada vuelve al listado normal.',
      );
    } catch (err: unknown) {
      this.toast.error(this.i18n.t('Error'), err instanceof Error ? err.message : 'Intenta de nuevo.');
    }
  }

  /** Elimina definitivamente una entrada marcada como prueba. */
  async eliminarPrueba(e: EntradaInventario) {
    if (!this.esAdmin() || !e.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar definitivamente la entrada de prueba del {f}? Esta acción no se puede deshacer.', { f: this.formatFecha(e.fecha) }))) return;
    try {
      await this.datosPrueba.eliminar(this.TABLA_PRUEBA, e.id);
      this.entries.update((list) => list.filter((x) => x.id !== e.id));
      this.closeDetail();
      this.toast.success(this.i18n.t('Dato de prueba eliminado'), 'Se eliminó la entrada.');
    } catch (err: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), err instanceof Error ? err.message : 'Intenta de nuevo.');
    }
  }

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  formItems = signal<EntradaItemRow[]>([{ articulo_id: '', cantidad: 1, precio_unit: null }]);
  // Foto de evidencia opcional (paridad con la app de campo).
  fotoFile = signal<File | null>(null);
  fotoPreview = signal<string | null>(null);

  /**
   * Paso del wizard dentro del drawer (patrón "hojas" en versión web): 'form'
   * (elegir por categorías + cantidades) → 'resumen' (revisar/editar) → 'exito'.
   */
  step = signal<'form' | 'resumen' | 'exito'>('form');
  /** Entrada ya creada, para la hoja de éxito. */
  creado = signal<EntradaInventario | null>(null);

  formatFecha = formatFechaDisplay;
  readonly today = todayIso();
  fotoError = signal('');

  // W11 — thumbnails de la lista + lightbox in-page (nunca nueva pestaña).
  fotoThumbs = signal<Record<string, string>>({});
  fotoLightbox = signal<string | null>(null);

  thumb(e: EntradaInventario): string | null {
    return this.fotoThumbs()[e.id] ?? null;
  }

  /** Resuelve los thumbnails livianos de las entradas con foto (W9 cache). */
  private resolverThumbs(list: EntradaInventario[]) {
    for (const e of list) {
      if (!e.foto_path || this.fotoThumbs()[e.id]) continue;
      // Y6 — celda de tabla 40px → ~160px cubre DPR 2/3 con margen (antes 96, algo justo).
      this.entradasService.getFotoUrl(e.foto_path, { width: 160, quality: 75 }).then((url) => {
        if (url) this.fotoThumbs.update((m) => ({ ...m, [e.id]: url }));
      });
    }
  }

  /** W11 — abre la foto en grande DENTRO de la página (lightbox), no en otra pestaña. */
  async verFoto(e: EntradaInventario) {
    if (!e.foto_path) return;
    this.fotoError.set('');
    try {
      const url = await this.entradasService.getFotoUrl(e.foto_path);
      if (url) this.fotoLightbox.set(url);
    } catch {
      this.fotoError.set(this.i18n.t('No se pudo abrir la foto.'));
    }
  }

  /** AF10 — abre la firma de quien recibe en grande (lightbox). */
  async verFirma(e: EntradaInventario) {
    if (!e.firma_path) return;
    try {
      const url = await this.entradasService.getFotoUrl(e.firma_path);
      if (url) this.fotoLightbox.set(url);
    } catch {
      /* best-effort */
    }
  }

  /** P12 — opciones de origen del material (homologadas, primera mayúscula). */
  readonly ORIGENES: { value: OrigenEntrada; label: string }[] = [
    { value: 'compra', label: 'Compra' },
    { value: 'devolucion_obra', label: 'Devolución de obra' },
    { value: 'sobrante', label: 'Sobrante' },
    { value: 'otro', label: 'Otro' },
  ];

  form = new FormGroup({
    bodega_id: new FormControl<string | null>(null, [Validators.required]),
    ubicacion_destino_id: new FormControl<string | null>(null), // EB-09 — sub-almacén de destino (solo si el almacén tiene más de una)
    origen_tipo: new FormControl<OrigenEntrada>('compra', [Validators.required]),
    origen_proyecto_id: new FormControl<string | null>(null),
    descontar_origen: new FormControl<boolean>(false),
    proveedor_id: new FormControl<string | null>(null),
    orden_compra_id: new FormControl<string | null>(null),
    fecha: new FormControl(this.today, [Validators.required]),
    referencia: new FormControl<string | null>(null),
    observaciones: new FormControl<string | null>(null),
  });

  /** EB-09 — ubicaciones del almacén de destino. El selector solo se muestra si hay más de una (hoy ninguna bodega las tiene). */
  ubicacionesDestino = signal<UbicacionBodegaOpcion[]>([]);
  async cargarUbicacionesDestino(bodegaId: string | null) {
    this.form.controls.ubicacion_destino_id.setValue(null);
    if (!bodegaId) {
      this.ubicacionesDestino.set([]);
      return;
    }
    try {
      const lista = await this.ubicacionesSvc.deBodega(bodegaId);
      if (this.form.controls.bodega_id.value !== bodegaId) return; // respuesta tardía de otro almacén
      this.ubicacionesDestino.set(lista);
      const principal = lista.find((u) => u.principal);
      if (lista.length > 1 && principal) this.form.controls.ubicacion_destino_id.setValue(principal.id);
    } catch {
      this.ubicacionesDestino.set([]); // sin ubicaciones = comportamiento de siempre
    }
  }

  /** Reactivo al origen elegido para mostrar/ocultar campos en la plantilla. */
  private origenTipo = signal<OrigenEntrada>('compra');
  esDevolucionObra = computed(() => this.origenTipo() === 'devolucion_obra');

  /** IDs de obra que tienen al menos un almacén activo (para ofrecer descontar). */
  private proyectosConBodega = computed(
    () => new Set(this.bodegas().filter((b) => b.proyecto_id && b.activo).map((b) => b.proyecto_id!)),
  );

  /** La obra de origen elegida tiene almacén propio → se puede descontar de él. */
  obraOrigenTieneBodega = computed(() => {
    const id = this.origenProyectoId();
    return !!id && this.proyectosConBodega().has(id);
  });
  private origenProyectoId = signal<string | null>(null);

  /** Obras activas para el selector de origen. */
  obrasActivas = computed(() =>
    this.datosPruebaViewSvc.visibles(this.proyectos()).filter((p) => p.activo !== false),
  );

  onOrigenChange(value: string) {
    const tipo = (value || 'compra') as OrigenEntrada;
    this.form.controls.origen_tipo.setValue(tipo);
    this.origenTipo.set(tipo);
    if (tipo !== 'devolucion_obra') {
      this.form.controls.origen_proyecto_id.setValue(null);
      this.form.controls.descontar_origen.setValue(false);
      this.origenProyectoId.set(null);
    }
  }

  onOrigenProyectoChange(value: string) {
    const id = value || null;
    this.form.controls.origen_proyecto_id.setValue(id);
    this.origenProyectoId.set(id);
    // Si la nueva obra no tiene almacén, no puede descontarse.
    if (!id || !this.proyectosConBodega().has(id)) {
      this.form.controls.descontar_origen.setValue(false);
    }
  }

  // ── Computed ─────────────────────────────────────────────
  activeProveedores = computed(() => {
    const permitidos = this.proveedoresSelectorIds();
    return this.proveedores().filter((p) => p.activo && (!permitidos || permitidos.has(p.id)));
  });

  // Only orders still awaiting (full or partial) delivery are valid link targets —
  // matches sgc.registrar_entrada_inventario()'s own check server-side.
  ordenesRecibibles = computed(() =>
    this.ordenesCompra().filter((o) => o.estado === 'aprobada' || o.estado === 'recibida_parcial'),
  );

  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const bodegaId = this.selectedBodega();
    const from = this.dateFrom();
    const to = this.dateTo();
    // T2 — no-admin nunca ve datos de prueba (RLS ya los oculta); admin los oculta salvo toggle.
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    return this.entries().filter((e) => {
      if (e.es_prueba && !verPrueba) return false;
      if (q && !(e.referencia ?? '').toLowerCase().includes(q) && !(e.proveedor?.nombre ?? '').toLowerCase().includes(q)) {
        return false;
      }
      if (bodegaId && e.bodega_id !== bodegaId) return false;
      if (from && e.fecha < from) return false;
      if (to && e.fecha > to) return false;
      return true;
    });
  });

  paginated = computed(() => {
    const start = (this.currentPage() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  totalPages = computed(() => Math.ceil(this.filtered().length / this.PAGE_SIZE));

  hasActiveFilters = computed(
    () => !!(this.searchQuery() || this.selectedBodega() || this.dateFrom() || this.dateTo()),
  );

  itemsSubtotal = computed(() =>
    this.formItems().reduce((acc, i) => acc + i.cantidad * (i.precio_unit ?? 0), 0),
  );

  drawerTitle = computed(() => {
    switch (this.step()) {
      case 'resumen': return 'Revisar entrada';
      case 'exito': return '¡Entrada registrada!';
      default: return 'Registrar entrada';
    }
  });

  /**
   * Renglones válidos resueltos con su artículo y categoría, para la hoja de
   * resumen. Conserva el índice original en formItems para editar/quitar.
   */
  resumenItems = computed(() => {
    const arts = this.articulos();
    const catName = new Map(this.categorias().map((c) => [c.id, c.nombre] as const));
    return this.formItems()
      .map((it, index) => ({ it, index }))
      .filter(({ it }) => it.articulo_id && it.cantidad > 0)
      .map(({ it, index }) => {
        const a = arts.find((x) => x.id === it.articulo_id);
        return {
          index,
          nombre: a?.nombre ?? '—',
          codigo: a?.codigo ?? '',
          categoria: a ? (catName.get(a.categoria_id) ?? 'Otros') : 'Otros',
          cantidad: it.cantidad,
          precio_unit: it.precio_unit ?? null,
        };
      });
  });

  resumenValido = computed(() => this.resumenItems().length > 0);

  async ngOnInit() {
    this.form.controls.bodega_id.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => void this.cargarUbicacionesDestino(id));
    // CX3.2 — restaura filtros/página si la persona ya estaba en esta pantalla
    // dentro del mismo módulo (p. ej. volvió de ver el detalle de una entrada).
    const guardado = this.listaEstado.obtener<EstadoEntradas>(this.ESTADO_KEY);
    if (guardado) {
      this.searchQuery.set(guardado.searchQuery);
      this.selectedBodega.set(guardado.selectedBodega);
      this.dateFrom.set(guardado.dateFrom);
      this.dateTo.set(guardado.dateTo);
      this.currentPage.set(guardado.currentPage);
    }

    await this.loadAll();
    // CT3c — "Registrar entrada de esta orden" (Compras › Órdenes) llega con ?oc=<id>:
    // abre el drawer con esa OC ya precargada (misma precarga de onOrdenCompraChange).
    const ocId = this.route.snapshot.queryParamMap.get('oc');
    if (ocId) {
      this.openCreate();
      await this.onOrdenCompraChange(ocId);
    }
  }

  // CX3.2 — se llama tras cada cambio de filtro/página.
  private guardarEstado() {
    this.listaEstado.guardar<EstadoEntradas>(this.ESTADO_KEY, {
      searchQuery: this.searchQuery(),
      selectedBodega: this.selectedBodega(),
      dateFrom: this.dateFrom(),
      dateTo: this.dateTo(),
      currentPage: this.currentPage(),
    });
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [entries, arts, cats, bods, provs, ordenes, proys] = await Promise.all([
        this.entradasService.getAll(),
        this.articulosService.getAll(),
        this.categoriasService.getAll(),
        this.bodegasService.getAll(),
        this.proveedoresService.getAll(),
        this.ordenesCompraService.getAll(),
        this.proyectosService.getAll(),
      ]);
      this.entries.set(entries);
      this.resolverThumbs(entries); // W11
      this.articulos.set(arts);
      this.categorias.set(cats);
      this.bodegas.set(bods.filter((b) => b.activo !== false)); // AR3 — sin almacenes inactivos
      this.proveedores.set(provs);
      void this.proveedoresService.idsSelector().then((ids) => this.proveedoresSelectorIds.set(ids)).catch(() => undefined);
      this.ordenesCompra.set(ordenes);
      this.proyectos.set(proys);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar los datos.');
    } finally {
      this.loading.set(false);
    }
  }

  // ── Filters ──────────────────────────────────────────────
  onSearch(value: string) {
    this.searchQuery.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  onBodegaChange(value: string) {
    this.selectedBodega.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  onDateFromChange(value: string) {
    this.dateFrom.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  onDateToChange(value: string) {
    this.dateTo.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  /** R12 — filtro de fechas unificado. */
  onRango(r: RangoFecha) {
    this.dateFrom.set(r.desde ?? '');
    this.dateTo.set(r.hasta ?? '');
    this.currentPage.set(1);
    this.guardarEstado();
  }

  clearFilters() {
    this.searchQuery.set('');
    this.selectedBodega.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.currentPage.set(1);
    this.guardarEstado();
  }

  // ── Pagination ───────────────────────────────────────────
  goToPage(page: number) {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
    this.guardarEstado();
  }

  get pages(): number[] {
    const total = this.totalPages();
    const current = this.currentPage();
    const delta = 2;
    const range: number[] = [];
    for (let i = Math.max(1, current - delta); i <= Math.min(total, current + delta); i++) {
      range.push(i);
    }
    return range;
  }

  /** Exporta las entradas filtradas a Excel. */
  async exportar() {
    const rows = this.filtered().map((e) => ({
      Fecha: this.formatFecha(e.fecha),
      Almacén: e.bodega?.nombre ?? '',
      Proveedor: e.proveedor?.nombre ?? '',
      Referencia: e.referencia ?? '',
      Artículos: (e.detalle_entradas ?? []).length,
      Total: this.entryTotal(e),
    }));
    await exportarExcel('entradas-inventario', rows);
  }

  // ── Drawer ───────────────────────────────────────────────
  openCreate() {
    this.saveError.set('');
    this.creado.set(null);
    this.step.set('form');
    this.form.reset({ fecha: this.today, origen_tipo: 'compra', descontar_origen: false });
    this.origenTipo.set('compra');
    this.origenProyectoId.set(null);
    this.formItems.set([{ articulo_id: '', cantidad: 1, precio_unit: null }]);
    this.quitarFoto();
    this.drawerOpen.set(true);
  }

  /** Selección de foto opcional (comprimida antes de guardar). */
  async onFotoSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = '';
    if (!file) return;
    const comprimida = await comprimirImagen(file);
    this.fotoFile.set(comprimida);
    this.fotoPreview.set(URL.createObjectURL(comprimida));
  }

  quitarFoto() {
    const prev = this.fotoPreview();
    if (prev) URL.revokeObjectURL(prev);
    this.fotoFile.set(null);
    this.fotoPreview.set(null);
  }

  /** Desde la hoja de éxito: limpia todo y vuelve a la hoja del formulario. */
  registrarOtra() {
    this.openCreate();
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  addItem() {
    this.formItems.update((items) => [...items, { articulo_id: '', cantidad: 1, precio_unit: null }]);
  }

  removeItem(index: number) {
    this.formItems.update((items) => items.filter((_, i) => i !== index));
  }

  updateItemArticulo(index: number, value: string) {
    this.formItems.update((items) =>
      items.map((item, i) => (i === index ? { ...item, articulo_id: value } : item)),
    );
  }

  /** QA-OC6 — selección desde el picker buscable (reemplaza el <select> plano). */
  onItemArticuloSelect(index: number, sel: ArticuloPickerSelection) {
    this.updateItemArticulo(index, sel.articuloId ?? '');
  }

  /**
   * QA-OC6 — Raykler reportó que no tenía forma de recibir OC-202610-0006: sus
   * renglones son texto libre ("BOTA DE GOMA # 44"), sin articulo_id, y el
   * formulario no mostraba qué pedía la orden ni ayudaba a ubicar el artículo
   * equivalente del catálogo (sí existía: "BOTA de SEGURIDAD... #44"). Al elegir
   * la OC: precarga un renglón por ítem (cantidad + descripción de referencia)
   * y el proveedor, para que el usuario solo tenga que buscar+elegir el artículo
   * del catálogo en cada fila. No pisa renglones que el usuario ya haya tocado.
   */
  async onOrdenCompraChange(value: string) {
    const id = value || null;
    this.form.controls.orden_compra_id.setValue(id);
    if (!id) return;
    try {
      const full = await this.ordenesCompraService.getById(id);
      if (full.proveedor_id && !this.form.controls.proveedor_id.value) {
        this.form.controls.proveedor_id.setValue(full.proveedor_id);
      }
      const current = this.formItems();
      const sinTocar = current.length === 1 && !current[0].articulo_id && current[0].precio_unit === null;
      if (sinTocar && full.items?.length) {
        this.formItems.set(
          full.items.map((i) => ({
            articulo_id: i.articulo_id ?? '',
            cantidad: i.cantidad,
            precio_unit: null,
            ocDescripcion: i.descripcion,
          })),
        );
      }
    } catch {
      // La precarga es solo una ayuda; si falla, el usuario sigue registrando a mano.
    }
  }

  updateItemCantidad(index: number, value: number | string) {
    const cantidad = Number(value);
    this.formItems.update((items) =>
      items.map((item, i) => (i === index ? { ...item, cantidad } : item)),
    );
  }

  updateItemPrecio(index: number, value: string) {
    this.formItems.update((items) =>
      items.map((item, i) => (i === index ? { ...item, precio_unit: value === '' ? null : Number(value) } : item)),
    );
  }

  itemTotal(item: EntradaItemFormData): number {
    return item.cantidad * (item.precio_unit ?? 0);
  }

  /**
   * Submit del formulario: en la hoja 'form' valida y avanza al resumen; en la
   * hoja 'resumen' confirma y ejecuta la entrada.
   */
  async onSave() {
    if (this.step() === 'resumen') {
      await this.confirmar();
      return;
    }
    this.irAResumen();
  }

  /** Valida la hoja del formulario y pasa a la hoja de resumen/review. */
  irAResumen() {
    this.form.markAllAsTouched();
    const items = this.formItems().filter((i) => i.articulo_id && i.cantidad > 0);
    if (this.form.invalid || items.length === 0) {
      if (items.length === 0) {
        this.saveError.set(this.i18n.t('Agrega al menos un artículo con cantidad mayor a cero.'));
      }
      return;
    }

    // P12 — devolución de obra requiere elegir la obra de origen.
    if (this.form.controls.origen_tipo.value === 'devolucion_obra' && !this.form.controls.origen_proyecto_id.value) {
      this.saveError.set(this.i18n.t('Selecciona la obra de origen de la devolución.'));
      return;
    }

    const articuloIds = items.map((i) => i.articulo_id);
    if (new Set(articuloIds).size !== articuloIds.length) {
      this.saveError.set(this.i18n.t('No puedes agregar el mismo artículo más de una vez. Combina las cantidades en una sola línea.'));
      return;
    }

    // precio_unit is optional (some entries have no known cost yet), but if
    // provided it must be a real non-negative number — catches both a
    // typo'd negative value and a non-numeric input silently becoming NaN.
    if (items.some((i) => i.precio_unit !== null && !(i.precio_unit >= 0))) {
      this.saveError.set(this.i18n.t('El precio unitario debe ser un número mayor o igual a cero.'));
      return;
    }

    this.saveError.set('');
    this.step.set('resumen');
  }

  /** Vuelve de la hoja de resumen a la del formulario para seguir editando. */
  volverAForm() {
    this.saveError.set('');
    this.step.set('form');
  }

  /** Confirma la entrada desde la hoja de resumen y muestra la hoja de éxito. */
  private async confirmar() {
    const items = this.formItems().filter((i) => i.articulo_id && i.cantidad > 0);
    if (this.saving() || items.length === 0) return;

    this.saving.set(true);
    this.saveError.set('');

    try {
      const userId = this.userService.profile()?.id ?? null;
      const v = this.form.value;
      const esDevolucion = v.origen_tipo === 'devolucion_obra';
      const created = await this.entradasService.create(
        {
          bodega_id: v.bodega_id!,
          // En devolución de obra no aplican proveedor/OC.
          proveedor_id: esDevolucion ? null : (v.proveedor_id ?? null),
          orden_compra_id: esDevolucion ? null : (v.orden_compra_id ?? null),
          fecha: v.fecha!,
          referencia: v.referencia ?? null,
          observaciones: v.observaciones ?? null,
          items,
          origen_tipo: v.origen_tipo ?? 'compra',
          origen_proyecto_id: esDevolucion ? (v.origen_proyecto_id ?? null) : null,
          descontar_origen: esDevolucion ? (v.descontar_origen ?? false) : false,
          // EB-09 — solo recepción libre: con OC el destino lo decide Odoo; una devolución de obra no se publica desde aquí.
          ubicacion_destino_id: this.ubicacionesDestino().length > 1 && !esDevolucion && !v.orden_compra_id ? (v.ubicacion_destino_id ?? null) : null,
        },
        userId,
      );
      // Foto de evidencia opcional: se sube tras crear la entrada (ya tenemos id).
      const foto = this.fotoFile();
      if (foto) {
        try {
          const path = await this.entradasService.subirFoto(created.id, foto);
          created.foto_path = path;
        } catch {
          // La entrada ya se registró; la foto es opcional y no debe revertirla.
        }
      }
      // AA21 — crear como prueba (admin): revierte el stock recién aplicado para
      // que el movimiento de prueba NO afecte las existencias reales.
      if (this.esAdmin() && this.crearComoPrueba()) {
        try {
          await this.datosPrueba.marcarMovimiento('entradas_inventario', created.id, true);
          created.es_prueba = true;
        } catch { /* el alta ya se hizo; la marca es secundaria */ }
      }
      this.crearComoPrueba.set(false);
      this.entries.update((list) => [created, ...list]);
      this.creado.set(created);
      this.step.set('exito');
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  // ── Helpers ──────────────────────────────────────────────
  /** Nombre del almacén elegido en el form (para la hoja de resumen). */
  bodegaNombre(): string {
    const id = this.form.controls.bodega_id.value;
    return this.bodegas().find((b) => b.id === id)?.nombre ?? '—';
  }

  /** Nombre del proveedor elegido en el form (para la hoja de resumen). */
  proveedorNombre(): string {
    const id = this.form.controls.proveedor_id.value;
    return this.proveedores().find((p) => p.id === id)?.nombre ?? '—';
  }

  /** Etiqueta legible del origen elegido (para la hoja de resumen). */
  origenLabel(): string {
    const v = this.form.controls.origen_tipo.value;
    return this.ORIGENES.find((o) => o.value === v)?.label ?? 'Compra';
  }

  /** Nombre de la obra de origen elegida (para la hoja de resumen). */
  obraOrigenNombre(): string {
    const id = this.form.controls.origen_proyecto_id.value;
    return this.proyectos().find((p) => p.id === id)?.nombre ?? '—';
  }

  entryTotal(entry: EntradaInventario): number {
    return (entry.detalle_entradas ?? []).reduce(
      (acc, d) => acc + d.cantidad * (d.precio_unit ?? 0),
      0,
    );
  }

  get f() {
    return this.form.controls;
  }
}
