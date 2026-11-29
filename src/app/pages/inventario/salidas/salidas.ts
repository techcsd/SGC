import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
  DestroyRef,
} from '@angular/core';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { ListaEstadoService } from '../../../../shared/services/lista-estado.service';
import { identificacionVehiculo } from '../../../../shared/models/vehiculo.model';
import { DecimalPipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { SalidasService, UbicacionOrigenOpcion } from '../../../../shared/services/salidas.service';
import { ArticulosService } from '../../../../shared/services/articulos.service';
import { BodegasService } from '../../../../shared/services/bodegas.service';
import { CategoriasService } from '../../../../shared/services/categorias.service';
import { ProyectosService, ObraRef } from '../../../../shared/services/proyectos.service';
import { SolicitudesMaterialService, RequisicionAvanceItem } from '../../../../shared/services/solicitudes-material.service';
import { VehiculosService } from '../../../../shared/services/vehiculos.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { MotionService } from '../../../../shared/services/motion.service';
import { DatosPruebaService, TablaPrueba } from '../../../../shared/services/datos-prueba.service';
import { UserService } from '../../../core/services/user.service';
import { SalidaInventario, SalidaItemFormData, MOTIVOS_SALIDA, SALIDA_ESTADO_LABELS, conduceNumero } from '../../../../shared/models/salida.model';
import { Articulo } from '../../../../shared/models/articulo.model';
import { Bodega } from '../../../../shared/models/bodega.model';
import { Categoria } from '../../../../shared/models/categoria.model';
import { SolicitudMaterial } from '../../../../shared/models/solicitud.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { QtyStepper } from '../../../../shared/ui/qty-stepper/qty-stepper';
import { HighlightItemDirective } from '../../../../shared/directives/highlight-item.directive';
import { ArticuloPicker, ArticuloPickerSelection } from '../../../../shared/ui/articulo-picker/articulo-picker';
import { OdooProductoPicker } from '../../../../shared/ui/odoo-producto-picker/odoo-producto-picker';
import { StockService } from '../../../../shared/services/stock.service';
import { OdooApiService } from '../../../../shared/services/odoo-api.service';
import { OdooProductoSolicitudesService } from '../../../../shared/services/odoo-producto-solicitudes.service';
import { OdooAlmacen, OdooProducto, OdooProductoInventarioSeleccionado } from '../../../../shared/models/odoo.model';
import { nombreOdoo } from '../../../../shared/utils/conduce-odoo.util';
import { DateRangeFilter, RangoFecha } from '../../../../shared/ui/date-range-filter/date-range-filter';
import { formatFechaDisplay, todayIso } from '../../../../shared/utils/fecha.util';
import { RequisicionItemsMapper, ReqItemMap } from '../../../../shared/ui/requisicion-items-mapper/requisicion-items-mapper';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { comprimirImagen } from '../../../../shared/utils/comprimir-imagen.util';
import { esUuid } from '../../../../shared/utils/uuid.util';
import { Lightbox } from '../../../../shared/ui/lightbox/lightbox';
import { Icon } from '../../../../shared/ui/icon/icon';
import { UserPicker, UserPickerSelection } from '../../../../shared/ui/user-picker/user-picker';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

// CX3.2 — snapshot de filtros/página recordado mientras la persona siga en
// Inventario (ver ListaEstadoService).
interface EstadoSalidas {
  searchQuery: string;
  selectedBodega: string;
  selectedMotivo: string;
  dateFrom: string;
  dateTo: string;
  soloSinReceptor: boolean;
  currentPage: number;
}

@Component({
  selector: 'app-salidas',
  imports: [DecimalPipe, Skeleton, ReactiveFormsModule, FormDrawer, RouterLink, QtyStepper, HighlightItemDirective, ArticuloPicker, OdooProductoPicker, DateRangeFilter, Lightbox, RequisicionItemsMapper, Icon, UserPicker, StaggerDirective, TranslatePipe],
  templateUrl: './salidas.html',
  styleUrl: './salidas.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Salidas implements OnInit {
  readonly idVehiculo = identificacionVehiculo;
  private salidasService = inject(SalidasService);
  private articulosService = inject(ArticulosService);
  private bodegasService = inject(BodegasService);
  private categoriasService = inject(CategoriasService);
  private proyectosService = inject(ProyectosService);
  private solicitudesMaterialService = inject(SolicitudesMaterialService);
  private vehiculosService = inject(VehiculosService);
  private stockService = inject(StockService);
  private odooApi = inject(OdooApiService);
  private odooSolicitudes = inject(OdooProductoSolicitudesService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private motion = inject(MotionService);
  private datosPrueba = inject(DatosPruebaService);
  private userService = inject(UserService);
  private destroyRef = inject(DestroyRef);
  private route = inject(ActivatedRoute);
  private listaEstado = inject(ListaEstadoService);
  // CX3.2 — clave de pantalla para recordar filtros/página mientras la persona
  // siga en Inventario (se limpia al cambiar de módulo o cerrar sesión).
  private readonly ESTADO_KEY = 'inventario.salidas';

  // T2 — solo admin ve/gestiona datos de prueba.
  esAdmin = computed(() => this.userService.hasRole('admin'));
  readonly TABLA_PRUEBA: TablaPrueba = 'salidas_inventario';

  // ── Data state ──────────────────────────────────────────
  salidas = signal<SalidaInventario[]>([]);
  // CJ10 — nombres resueltos por DEFINER (cuando el embed a usuarios vuelve vacío por RLS).
  nombresResueltos = signal<Record<string, string>>({});
  articulos = signal<Articulo[]>([]);
  categorias = signal<Categoria[]>([]);
  bodegas = signal<Bodega[]>([]);
  // AP1 — obras de referencia (directorio), desacopladas del módulo Proyectos.
  proyectos = signal<ObraRef[]>([]);
  /** AP1 — true si la carga de obras FALLÓ (sin acceso), != a "no hay obras". */
  obrasSinAcceso = signal(false);
  solicitudesPendientes = signal<SolicitudMaterial[]>([]);
  // BO7 — todas las requisiciones cargadas (para abrir una por deep-link ?requisicion=,
  // no solo las 'pendiente'): una parcial ('por_despachar'/'parcial') también sirve.
  solicitudesAll = signal<SolicitudMaterial[]>([]);
  // BO7 — creando un conduce PLANO enlazado a una requisición (no el flujo A2 de
  // aprobación). Cuando está activo, onSave usa el flujo normal y confirmar() llama
  // despacho_marcar para propagar origen_requisicion_id.
  modoConducePlano = signal(false);
  // DB9 — avance por renglón de la requisición en atención (siembra del mapeador).
  avanceAtencion = signal<RequisicionAvanceItem[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');
  fotoError = signal('');

  // ── Solicitud being attended (set when "Crear salida" is triggered from a solicitud) ──
  solicitudEnAtencion = signal<SolicitudMaterial | null>(null);

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedBodega = signal<string>('');
  selectedMotivo = signal<string>('');
  dateFrom = signal<string>('');
  dateTo = signal<string>('');
  // CK4 §5 — solo despachos a obra sin receptor designado (nadie confirmará la entrega).
  soloSinReceptor = signal(false);
  // T2 — mostrar datos de prueba (solo admin; por defecto ocultos).
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  mostrarPrueba = this.datosPruebaViewSvc.ver;
  // AA21 — crear la salida directamente como dato de prueba (solo admin).
  crearComoPrueba = signal(false);

  // ── Pagination ───────────────────────────────────────────
  currentPage = signal(1);
  readonly PAGE_SIZE = 20;

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  formItems = signal<SalidaItemFormData[]>([{ articulo_id: '', cantidad: 1 }]);
  // AU4 — material NO catalogado (item libre): nombre + cantidad + unidad de texto.
  // No toca stock; viaja en el conduce y alerta al admin para crear el artículo.
  formItemsLibres = signal<{ nombre: string; cantidad: number; unidad: string }[]>([]);
  /** T13b / #202 — stock disponible por artículo en la bodega elegida (para el picker). */
  stockMap = signal<Record<string, number>>({});
  /** Contexto Odoo por almacén (fuente, homologación, contingencia, código). */
  bodegasOdoo = signal<Record<string, { fuente_odoo: boolean; homologada: boolean; contingencia: boolean; codigo_odoo: string | null; odoo_warehouse_id: number | null }>>({});
  /** Almacenes de Odoo: de ahí sale el NOMBRE que se muestra (SGC solo guarda el vínculo). */
  almacenesOdoo = signal<OdooAlmacen[]>([]);
  stockOrigen = signal<'odoo' | 'sgc' | 'caido' | 'cargando'>('sgc');
  stockConsultadoEn = signal<string | null>(null);
  stockOdooError = signal('');
  /** Productos de Odoo elegidos en el conduce, indexados por articulo_id (chip + existencia en resultados). */
  odooElegidos = signal<Record<string, OdooProducto>>({});
  // Foto de evidencia opcional (paridad con la app de campo).
  fotoFile = signal<File | null>(null);
  fotoPreview = signal<string | null>(null);

  /**
   * Paso del wizard dentro del drawer (patrón "hojas" del jefe en versión web):
   * 'form' (elegir por categorías + cantidades) → 'resumen' (revisar/editar todo
   * lo seleccionado) → 'exito' (confirmación). La aprobación de requisición NO
   * usa estos pasos (tiene su propio mapeo inline).
   */
  step = signal<'form' | 'resumen' | 'exito'>('form');
  /** Salida ya creada, para la pantalla de éxito (link al conduce). */
  creado = signal<SalidaInventario | null>(null);

  // A2 — al aprobar una requisición, el aprobador MAPEA cada renglón (texto libre del
  // ingeniero) a un artículo del catálogo. Mapeado -> puede despacharse de stock; sin
  // mapear -> va 100% a la solicitud de compra automática.
  // AT7 — match_source indica CÓMO se resolvió el artículo: 'origen' (venía del catálogo
  // desde la app), 'sugerido' (coincidencia difusa — el aprobador debe verificar),
  // 'manual' (lo cambió el aprobador), 'agregado' (renglón añadido por el aprobador),
  // null (sin artículo → compra). El score es la confianza de la sugerencia.
  reqItems = signal<ReqItemMap[]>([]);

  readonly MOTIVOS_SALIDA = MOTIVOS_SALIDA;
  readonly ESTADO_LABELS = SALIDA_ESTADO_LABELS;

  formatFecha = formatFechaDisplay;
  readonly today = todayIso();

  form = new FormGroup({
    bodega_id: new FormControl<string | null>(null, [Validators.required]),
    proyecto_id: new FormControl<string | null>(null),
    destino_almacen_id: new FormControl<string | null>(null), // AL10
    ubicacion_origen_id: new FormControl<string | null>(null), // EB-09 — sub-almacén de origen (solo si el almacén tiene más de una)
    motivo: new FormControl<string | null>(null, [Validators.required]),
    fecha: new FormControl<string>(this.today, [Validators.required]),
    responsable: new FormControl<string | null>(null),
    observaciones: new FormControl<string | null>(null),
    receptor_usuario_id: new FormControl<string | null>(null), // AT16 — quién confirma en la obra
    despachante_usuario_id: new FormControl<string | null>(null), // AV5 — quién firma como despachante (feature flag)
    conductor_id: new FormControl<string | null>(null), // BJ3 — chofer que transporta (dispara auto-ruta BH3)
    vehiculo_id: new FormControl<string | null>(null), // BJ3 — vehículo del transporte
  });

  // BR2 — usuario responsable enlazado (el texto del form es el snapshot/nombre).
  responsableId = signal<string | null>(null);
  onResponsablePicked(sel: UserPickerSelection) {
    this.responsableId.set(sel.usuario_id);
    this.form.controls.responsable.setValue(sel.nombre || null);
  }

  // AT16 — receptores elegibles para confirmar la entrega en la obra destino.
  receptores = signal<{ id: string; nombre: string; detalle: string | null; vinculado: boolean }[]>([]);

  // AV5 — wizard de conduce web (detrás de feature flag): selector de despachante.
  wizardConduceOn = signal(false);
  despachantes = signal<{ tipo: 'usuario' | 'empleado'; id: string; nombre: string; detalle: string | null; vinculado?: boolean }[]>([]);
  // BJ3 — chofer + vehículo del transporte (dispara la auto-ruta BH3). Detrás del
  // mismo flag del conduce; opcionales, pero al fijarse la ruta del día se crea sola.
  conductores = signal<{ id: string; nombre: string }[]>([]);
  vehiculos = signal<{ id: string; label: string }[]>([]);

  // ── Computed ─────────────────────────────────────────────
  activeProyectos = computed(() => this.proyectos().filter((p) => p.activo));
  // AT14 — el almacén de origen no debe ofrecer bodegas de prueba a no-admins.
  // BS1 — el almacén de origen ofrece TODOS los almacenes legibles (nunca esconde
  // opciones válidas), con Central primero por conveniencia (regla 16).
  bodegasVisibles = computed(() =>
    [...this.datosPruebaViewSvc.visibles(this.bodegas())].sort(
      (a, b) => Number(!!b.es_central) - Number(!!a.es_central) || a.nombre.localeCompare(b.nombre),
    ),
  );

  /**
   * Artículos agrupados por categoría para los <select> (R16). Se itera categorias()
   * — que ya viene destacada-first + orden — emitiendo un grupo por categoría con
   * artículos; los artículos sin categoría activa caen en un grupo final "Otros".
   */
  articulosAgrupados = computed<{ categoria: string; destacada: boolean; articulos: Articulo[] }[]>(() => {
    // Solo artículos activos son seleccionables (los desactivados quedan en "(Revisión)").
    const arts = this.articulos().filter((a) => a.activo);
    const cats = this.categorias();
    const byCat = new Map<number, Articulo[]>();
    for (const a of arts) {
      const list = byCat.get(a.categoria_id);
      if (list) list.push(a);
      else byCat.set(a.categoria_id, [a]);
    }
    const grupos: { categoria: string; destacada: boolean; articulos: Articulo[] }[] = [];
    const catIds = new Set<number>();
    for (const c of cats) {
      catIds.add(c.id);
      const list = byCat.get(c.id);
      if (list && list.length) {
        grupos.push({ categoria: c.nombre, destacada: c.destacada, articulos: list });
      }
    }
    const otros = arts.filter((a) => !catIds.has(a.categoria_id));
    if (otros.length) {
      grupos.push({ categoria: 'Otros', destacada: false, articulos: otros });
    }
    return grupos;
  });

  /** True cuando el drawer está aprobando una requisición (auto-división), no una salida manual. */
  atendiendoRequisicion = computed(() => !!this.solicitudEnAtencion());
  drawerTitle = computed(() => {
    if (this.atendiendoRequisicion()) return 'Aprobar requisición';
    switch (this.step()) {
      case 'resumen': return 'Revisar salida';
      case 'exito': return '¡Salida registrada!';
      default: return 'Registrar salida';
    }
  });

  /**
   * Renglones válidos seleccionados, resueltos con su artículo y categoría, para
   * la hoja de resumen. Conserva el índice original en formItems para poder editar
   * la cantidad / quitar el renglón desde el resumen.
   */
  resumenItems = computed(() => {
    const arts = this.articulos();
    const catName = new Map(this.categorias().map((c) => [c.id, c.nombre] as const));
    return this.formItems()
      .map((it, index) => ({ it, index }))
      .filter(({ it }) => it.articulo_id && it.cantidad > 0)
      .map(({ it, index }) => {
        const a = arts.find((x) => x.id === it.articulo_id);
        const factor = it.factor_aplicado ?? 1;
        return {
          index,
          nombre: a?.nombre ?? '—',
          codigo: a?.codigo ?? '',
          categoria: a ? (catName.get(a.categoria_id) ?? 'Otros') : 'Otros',
          cantidad: it.cantidad, // BM5 — SIEMPRE en unidad base
          requiere_talla: a?.requiere_talla ?? false,
          talla: it.talla ?? null,
          // BM5 — desglose de empaque para "2 atados (240 …)".
          unidad_capturada: it.unidad_capturada ?? null,
          factor_aplicado: factor,
          capturada: factor > 1 ? it.cantidad / factor : it.cantidad,
          unidad_base: a?.unidad ?? '',
        };
      });
  });

  /** Artículo del catálogo por id (para talla/nota en la UI). */
  private articuloById(id: string | null | undefined): Articulo | undefined {
    return id ? this.articulos().find((a) => a.id === id) : undefined;
  }
  /** ¿El artículo de este renglón exige talla? */
  itemRequiereTalla(articuloId: string): boolean {
    return this.articuloById(articuloId)?.requiere_talla ?? false;
  }
  /** Nota/ayuda del artículo (empaque/referencia) para mostrar en el renglón. */
  itemNota(articuloId: string): string | null {
    return this.articuloById(articuloId)?.nota ?? null;
  }
  /** BM5 — unidad base del artículo (para el "= N <unidad>" del desglose de empaque). */
  articuloUnidadBase(articuloId: string | null | undefined): string {
    return this.articuloById(articuloId ?? undefined)?.unidad ?? 'u';
  }
  updateItemTalla(index: number, value: string) {
    this.formItems.update((items) =>
      items.map((item, i) => (i === index ? { ...item, talla: value } : item)),
    );
  }

  /** AU4 — items libres válidos (con nombre) para el resumen y el envío. */
  itemsLibresValidos = computed(() =>
    this.formItemsLibres().filter((i) => i.nombre.trim() && i.cantidad > 0),
  );

  /** Hay al menos un renglón válido para confirmar (catalogado o libre). */
  resumenValido = computed(() => this.resumenItems().length > 0 || this.itemsLibresValidos().length > 0);

  // ── AU4 — gestión de items libres en el wizard ──
  addItemLibre() {
    this.formItemsLibres.update((l) => [...l, { nombre: '', cantidad: 1, unidad: '' }]);
  }
  removeItemLibre(index: number) {
    this.formItemsLibres.update((l) => l.filter((_, i) => i !== index));
  }
  updateItemLibre(index: number, campo: 'nombre' | 'cantidad' | 'unidad', valor: string) {
    this.formItemsLibres.update((l) =>
      l.map((it, i) => (i === index ? { ...it, [campo]: campo === 'cantidad' ? Number(valor) : valor } : it)),
    );
  }

  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const bodega = this.selectedBodega();
    const motivo = this.selectedMotivo();
    const from = this.dateFrom();
    const to = this.dateTo();
    // T2 — no-admin nunca ve datos de prueba (RLS ya los oculta); admin los oculta salvo toggle.
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    const sinRecep = this.soloSinReceptor();

    return this.salidas().filter((s) => {
      if (s.es_prueba && !verPrueba) return false;
      if (
        q &&
        !(s.responsable ?? '').toLowerCase().includes(q) &&
        !(s.proyecto?.nombre ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (bodega && s.bodega_id !== bodega) return false;
      if (motivo && s.motivo !== motivo) return false;
      if (from && s.fecha < from) return false;
      if (to && s.fecha > to) return false;
      if (sinRecep && !this.sinReceptor(s)) return false;
      return true;
    });
  });

  /**
   * CK4 §5 — un conduce a obra (uso en proyecto) que ya se despachó pero no tiene
   * receptor designado: nadie firmará la recepción. Se resuelve asignando el
   * receptor desde el conduce ("Entregar a"). Los traslados/ventas/mermas no van a
   * una obra, así que no aplican.
   */
  sinReceptor(s: SalidaInventario): boolean {
    return (
      s.estado === 'despachado' &&
      s.motivo === 'uso_proyecto' &&
      !s.firma_pendiente_nombre &&
      !s.entrega_receptor &&
      !s.recibido_por &&
      !s.recibido_en
    );
  }

  /** CK4 §5 — cuántos despachos quedan sin receptor (para el badge del filtro). */
  sinReceptorCount = computed(() => {
    const verPrueba = this.esAdmin() && this.mostrarPrueba();
    return this.salidas().filter((s) => (verPrueba || !s.es_prueba) && this.sinReceptor(s)).length;
  });

  paginated = computed(() => {
    const start = (this.currentPage() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  totalPages = computed(() => Math.ceil(this.filtered().length / this.PAGE_SIZE));

  // FormControl.value isn't a signal — bridge valueChanges so this actually
  // recomputes when the user picks a motivo (a plain computed() never re-ran).
  private motivoValue = toSignal(this.form.controls.motivo.valueChanges, {
    initialValue: this.form.controls.motivo.value,
  });
  showProyectoField = computed(() => this.motivoValue() === 'uso_proyecto');
  // AL10 — destino almacén central (Bodega Central) cuando el motivo es traslado.
  showAlmacenDestinoField = computed(() => this.motivoValue() === 'traslado_almacen');
  almacenesDestino = signal<{ id: string; nombre: string; es_central: boolean }[]>([]);

  hasActiveFilters = computed(
    () =>
      !!this.searchQuery() ||
      !!this.selectedBodega() ||
      !!this.selectedMotivo() ||
      !!this.dateFrom() ||
      !!this.dateTo() ||
      this.soloSinReceptor(),
  );

  async ngOnInit() {
    // CX3.2 — restaura filtros/página si la persona ya estaba en esta pantalla
    // dentro del mismo módulo (p. ej. volvió de ver el detalle de una salida).
    const guardado = this.listaEstado.obtener<EstadoSalidas>(this.ESTADO_KEY);
    if (guardado) {
      this.searchQuery.set(guardado.searchQuery);
      this.selectedBodega.set(guardado.selectedBodega);
      this.selectedMotivo.set(guardado.selectedMotivo);
      this.dateFrom.set(guardado.dateFrom);
      this.dateTo.set(guardado.dateTo);
      this.soloSinReceptor.set(guardado.soloSinReceptor);
      this.currentPage.set(guardado.currentPage);
    }

    await this.loadAll();
    // AV5 — feature flag del wizard de conduce web (selector de despachante).
    this.salidasService.wizardConduceHabilitado().then((on) => {
      this.wizardConduceOn.set(on);
      if (on) {
        this.loadDespachantes();
        this.loadConductoresYVehiculos();
      }
    });
    // T13b — refresca el stock del picker al cambiar de almacén.
    this.form.controls.bodega_id.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe((id) => {
        this.loadStockForBodega(id);
        void this.cargarUbicacionesOrigen(id);
        this.loadReceptores(); // AT16 — el vínculo receptor↔almacén influye en la lista
        if (this.wizardConduceOn()) this.loadDespachantes(); // AV5 — vinculados primero
      });
    // EB-09 — al cambiar la ubicación de origen, las existencias mostradas (y validadas) son las de esa ubicación.
    this.form.controls.ubicacion_origen_id.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        if (this.ubicacionesOrigen().length > 1) void this.loadStockForBodega(this.form.controls.bodega_id.value);
      });
    // AT16 — refresca los receptores elegibles al cambiar la obra destino.
    this.form.controls.proyecto_id.valueChanges
      .pipe(takeUntilDestroyed(this.destroyRef))
      .subscribe(() => {
        this.loadReceptores();
        if (this.wizardConduceOn()) this.loadDespachantes();
      });

    // BO7 — deep-link desde la bandeja de requisiciones: crear conduce prellenado.
    const reqId = this.route.snapshot.queryParamMap.get('requisicion');
    if (reqId) {
      const s = this.solicitudesAll().find((x) => x.id === reqId);
      if (s) void this.crearConduceDesdeReq(s);
    }
  }

  /**
   * BO7 — crea un conduce PLANO (parcial) desde una requisición: prellena obra y los
   * renglones aún pendientes (solo los del catálogo; los de texto libre no caben en el
   * editor manual) y, al confirmar, enlaza el conduce a la requisición con despacho_marcar.
   * Distinto del flujo A2 (aprobar_requisicion), que además genera compra por el faltante.
   */
  async crearConduceDesdeReq(s: SolicitudMaterial) {
    this.saveError.set('');
    this.creado.set(null);
    this.solicitudEnAtencion.set(s);
    this.modoConducePlano.set(true);
    this.step.set('form');
    this.form.reset({
      fecha: this.today,
      motivo: 'uso_proyecto',
      proyecto_id: s.proyecto_id,
      observaciones: s.notas ?? null,
    });
    // Prellena los renglones pendientes del catálogo (usa el avance por línea BJ4).
    try {
      const avance = await this.solicitudesMaterialService.avance(s.id);
      const pendientes = avance
        .filter((a) => a.articulo_id && a.estado !== 'cancelada' && a.pendiente > 0)
        .map((a) => ({ articulo_id: a.articulo_id as string, cantidad: a.pendiente, talla: a.talla ?? null, origen_item_id: a.item_id ?? null }));
      this.formItems.set(pendientes.length ? pendientes : [{ articulo_id: '', cantidad: 1 }]);
    } catch {
      this.formItems.set([{ articulo_id: '', cantidad: 1 }]);
    }
    this.drawerOpen.set(true);
  }

  /** AV5 — carga los despachantes elegibles (filtrados por la matriz AV1). */
  private async loadDespachantes() {
    try {
      const lista = await this.salidasService.getDespachantes(
        this.form.controls.bodega_id.value,
        this.form.controls.proyecto_id.value,
      );
      this.despachantes.set(lista);
      const sel = this.form.controls.despachante_usuario_id.value;
      if (sel && !lista.some((d) => d.tipo === 'usuario' && d.id === sel)) {
        this.form.controls.despachante_usuario_id.setValue(null, { emitEvent: false });
      }
    } catch {
      this.despachantes.set([]);
    }
  }

  /** BJ3 — chofer + vehículo del transporte. Al fijarse un chofer, la auto-ruta
   *  del día se crea sola (BH3). Si el propio usuario es chofer, se preselecciona
   *  (auto-despacho: transporta lo que él mismo saca del almacén). */
  private async loadConductoresYVehiculos() {
    try {
      const [conductores, vehiculos] = await Promise.all([
        this.salidasService.getConductoresPicker(),
        this.vehiculosService.getAll(),
      ]);
      this.conductores.set(conductores);
      this.vehiculos.set(
        (vehiculos ?? [])
          .filter((v) => v.activo !== false)
          .map((v) => ({
            id: v.id,
            label: [v.marca, v.modelo, v.placa].filter(Boolean).join(' · ') || v.placa || 'Vehículo',
          })),
      );
      // Auto-despacho: el chofer de FLOTA que crea el conduce se transporta a sí mismo.
      // CG6 — el chofer privado no hace conduces, así que no se autoasigna.
      if (this.userService.esChoferFlota() && !this.form.controls.conductor_id.value) {
        const yo = this.userService.profile()?.id ?? null;
        if (yo && conductores.some((c) => c.id === yo)) {
          this.form.controls.conductor_id.setValue(yo, { emitEvent: false });
        }
      }
    } catch {
      this.conductores.set([]);
      this.vehiculos.set([]);
    }
  }

  /** AT16 — carga los receptores elegibles para confirmar la entrega en la obra. */
  private async loadReceptores() {
    const proyectoId = this.form.controls.proyecto_id.value;
    const bodegaId = this.form.controls.bodega_id.value;
    if (!proyectoId) {
      this.receptores.set([]);
      this.form.controls.receptor_usuario_id.setValue(null, { emitEvent: false });
      return;
    }
    try {
      const lista = await this.salidasService.getReceptoresDisponibles(proyectoId, bodegaId);
      this.receptores.set(lista);
      // Si el receptor elegido ya no está en la lista, se limpia.
      const sel = this.form.controls.receptor_usuario_id.value;
      if (sel && !lista.some((r) => r.id === sel)) {
        this.form.controls.receptor_usuario_id.setValue(null, { emitEvent: false });
      }
    } catch {
      this.receptores.set([]);
    }
  }

  /** Carga el mapa de stock por artículo de la bodega seleccionada (para el picker). */
  /** EB-09 — ubicaciones del almacén de origen. Solo se muestra el selector si hay más de una (hoy ninguna bodega las tiene). */
  ubicacionesOrigen = signal<UbicacionOrigenOpcion[]>([]);
  async cargarUbicacionesOrigen(bodegaId: string | null) {
    this.ubicacionesOrigen.set([]);
    this.form.controls.ubicacion_origen_id.setValue(null);
    if (!bodegaId) {
      this.ubicacionesOrigen.set([]);
      return;
    }
    try {
      const lista = await this.salidasService.ubicacionesDeBodega(bodegaId);
      // Respuesta tardía de otro almacén: se descarta.
      if (this.form.controls.bodega_id.value !== bodegaId) return;
      this.ubicacionesOrigen.set(lista);
      // La conveniencia es el preseleccionado (la principal), no el filtro: se pueden elegir todas.
      const principal = lista.find((u) => u.principal);
      if (lista.length > 1 && principal) this.form.controls.ubicacion_origen_id.setValue(principal.id);
    } catch {
      this.ubicacionesOrigen.set([]); // sin ubicaciones = comportamiento de siempre (la del almacén)
    }
  }

  private async loadStockForBodega(bodegaId: string | null) {
    if (!bodegaId) {
      this.stockMap.set({});
      this.stockOrigen.set('sgc');
      this.stockConsultadoEn.set(null);
      this.stockOdooError.set('');
      return;
    }
    const ctx = this.bodegasOdoo()[bodegaId];
    if (ctx?.fuente_odoo) {
      this.stockOrigen.set('cargando');
      this.stockOdooError.set('');
      try {
        const ids = this.articulos().map((a) => a.id);
        if (!ids.length) {
          this.stockMap.set({});
          this.stockOrigen.set('odoo');
          return;
        }
        const ubic = this.ubicacionesOrigen().length > 1 ? this.form.controls.ubicacion_origen_id.value : null;
        const r = await this.odooApi.disponibleBodega(bodegaId, ids, true, ubic);
        const mapa: Record<string, number> = {};
        for (const f of r.data.filas) mapa[f.articulo_id] = f.disponible;
        this.stockMap.set(mapa);
        this.stockOrigen.set('odoo');
        this.stockConsultadoEn.set(r.data.consultado_en ?? r.consultado_en ?? null);
      } catch (e: unknown) {
        const degradado = !ctx.contingencia && (await this.salidasService.degradadoPermitido().catch(() => false));
        if (ctx.contingencia || degradado) {
          try {
            this.stockMap.set(await this.stockService.getMapByBodega(bodegaId));
            this.stockOrigen.set('sgc');
            this.stockOdooError.set(this.i18n.t(degradado
              ? 'Odoo no responde. Se muestra el último stock conocido de SGC; el conduce quedará marcado para revisión cuando Odoo vuelva.'
              : 'Odoo no responde. Se muestra el stock local porque hay una contingencia vigente.'));
            return;
          } catch { /* cae al bloqueo */ }
        }
        this.stockMap.set({});
        this.stockOrigen.set('caido');
        this.stockConsultadoEn.set(null);
        this.stockOdooError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo consultar las existencias en Odoo.'));
      }
      return;
    }
    try {
      this.stockMap.set(await this.stockService.getMapByBodega(bodegaId));
      this.stockOrigen.set('sgc');
      this.stockConsultadoEn.set(null);
      this.stockOdooError.set('');
    } catch {
      this.stockMap.set({});
    }
  }

  bodegaOdoo(id: string | null | undefined) {
    return id ? this.bodegasOdoo()[id] ?? null : null;
  }

  etiquetaBodega(b: Bodega): string {
    const info = this.bodegasOdoo()[b.id];
    const nombre = nombreOdoo(info?.odoo_warehouse_id, this.almacenesOdoo()) ?? b.nombre; // Odoo manda; SGC es respaldo
    return info?.codigo_odoo ? `${nombre} (${info.codigo_odoo})` : nombre;
  }

  stockItem(articuloId: string | null | undefined): number | null {
    if (!articuloId) return null;
    const v = this.stockMap()[articuloId];
    return typeof v === 'number' ? v : null;
  }

  refrescarStockOdoo() {
    return this.loadStockForBodega(this.form.controls.bodega_id.value);
  }

  horaConsultaOdoo(): string | null {
    const iso = this.stockConsultadoEn();
    if (!iso) return null;
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return null;
    return d.toLocaleTimeString('es-DO', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: 'America/Santo_Domingo' });
  }

  /** CJ10 — resuelve los nombres de "registrado por" que el embed dejó vacíos (RLS). */
  private async resolverNombresFaltantes(salidas: SalidaInventario[]) {
    const faltan = salidas
      .filter((s) => !s.creado?.nombre && s.creado_por)
      .map((s) => s.creado_por as string);
    if (!faltan.length) return;
    try {
      const map = await this.salidasService.resolverNombres(faltan);
      if (Object.keys(map).length) {
        this.nombresResueltos.update((prev) => ({ ...prev, ...map }));
      }
    } catch {
      /* best-effort: queda el "—" */
    }
  }

  /** Nombre de quien registró la salida (embed o, si RLS lo ocultó, el resuelto por DEFINER). */
  nombreRegistrador(s: SalidaInventario): string {
    return s.creado?.nombre || (s.creado_por ? this.nombresResueltos()[s.creado_por] : '') || '—';
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [salidas, arts, cats, bods, solicitudes] = await Promise.all([
        this.salidasService.getAll(),
        this.articulosService.getAll(),
        this.categoriasService.getAll(),
        this.bodegasService.getAll(),
        this.solicitudesMaterialService.getAll(),
      ]);
      // AP1 — obras por el directorio de referencia (nunca depende de la RLS de
      // proyectos). Se carga aparte para distinguir "sin acceso" de "sin datos".
      try {
        this.proyectos.set(await this.proyectosService.getDirectorio());
        this.obrasSinAcceso.set(false);
      } catch {
        this.proyectos.set([]);
        this.obrasSinAcceso.set(true);
      }
      this.salidas.set(salidas);
      this.resolverThumbs(salidas); // W11
      void this.resolverNombresFaltantes(salidas); // CJ10
      this.articulos.set(arts);
      this.categorias.set(cats);
      this.bodegas.set(bods.filter((b) => b.activo !== false)); // AR3 — sin almacenes inactivos
      try {
        const filas = await this.salidasService.bodegasConduceOdoo();
        const mapa: Record<string, { fuente_odoo: boolean; homologada: boolean; contingencia: boolean; codigo_odoo: string | null; odoo_warehouse_id: number | null }> = {};
        for (const f of filas) mapa[f.bodega_id] = { fuente_odoo: f.fuente_odoo, homologada: f.homologada, contingencia: f.contingencia, codigo_odoo: f.codigo_odoo, odoo_warehouse_id: f.odoo_warehouse_id };
        this.bodegasOdoo.set(mapa);
        // Nombres de Odoo (no bloqueante): sin ellos se ve el nombre de SGC.
        this.odooApi.listarAlmacenes().then((a) => this.almacenesOdoo.set(a)).catch(() => {});
      } catch { /* el formulario sigue; el stock local es el fallback visual */ }
      // AL10 — almacenes centrales (sin obra) como destino de traslado.
      this.almacenesDestino.set(
        (bods as { id: string; nombre: string; proyecto_id: string | null; activo?: boolean }[])
          .filter((b) => b.proyecto_id == null && b.activo !== false)
          .map((b) => ({ id: b.id, nombre: b.nombre, es_central: true })),
      );
      this.solicitudesPendientes.set(solicitudes.filter((s) => s.estado === 'pendiente'));
      this.solicitudesAll.set(solicitudes); // BO7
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

  onMotivoChange(value: string) {
    this.selectedMotivo.set(value);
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

  onSinReceptorToggle(value: boolean) {
    this.soloSinReceptor.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  clearFilters() {
    this.searchQuery.set('');
    this.selectedBodega.set('');
    this.selectedMotivo.set('');
    this.dateFrom.set('');
    this.dateTo.set('');
    this.soloSinReceptor.set(false);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  // CX3.2 — se llama tras cada cambio de filtro/página.
  private guardarEstado() {
    this.listaEstado.guardar<EstadoSalidas>(this.ESTADO_KEY, {
      searchQuery: this.searchQuery(),
      selectedBodega: this.selectedBodega(),
      selectedMotivo: this.selectedMotivo(),
      dateFrom: this.dateFrom(),
      dateTo: this.dateTo(),
      soloSinReceptor: this.soloSinReceptor(),
      currentPage: this.currentPage(),
    });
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

  /** Exporta las salidas filtradas a Excel. */
  async exportar() {
    const rows = this.filtered().map((s) => ({
      Fecha: this.formatFecha(s.fecha),
      Almacén: s.bodega?.nombre ?? '',
      Motivo: this.getMotivoLabel(s.motivo),
      Proyecto: s.proyecto?.nombre ?? '',
      Responsable: s.responsable ?? '',
      Estado: this.ESTADO_LABELS[s.estado],
      Artículos: (s.detalle_salidas ?? []).length,
    }));
    await exportarExcel('salidas-inventario', rows);
  }

  // ── Drawer ───────────────────────────────────────────────
  openCreate() {
    this.saveError.set('');
    this.solicitudEnAtencion.set(null);
    this.modoConducePlano.set(false); // BO7
    this.creado.set(null);
    this.step.set('form');
    this.form.reset({ fecha: this.today });
    // BJ3 — reponer el auto-despacho del chofer tras el reset del form.
    // CG6 — solo chofer de flota (el privado no hace conduces).
    if (this.wizardConduceOn() && this.userService.esChoferFlota()) {
      const yo = this.userService.profile()?.id ?? null;
      if (yo && this.conductores().some((c) => c.id === yo)) {
        this.form.controls.conductor_id.setValue(yo, { emitEvent: false });
      }
    }
    this.formItems.set([{ articulo_id: '', cantidad: 1 }]);
    this.formItemsLibres.set([]);
    this.responsableId.set(null); // BR2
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

  /** Opens the approval drawer for a pending requisición. El mapeo de renglones al
   *  catálogo (preselección + fuzzy + editar) lo hace el componente compartido
   *  app-requisicion-items-mapper, sembrado desde `solicitudEnAtencion`. */
  atenderSolicitud(s: SolicitudMaterial) {
    this.saveError.set('');
    this.creado.set(null);
    this.step.set('form');
    this.solicitudEnAtencion.set(s);
    this.modoConducePlano.set(false); // BO7 — este es el flujo A2 (aprobar), no el conduce plano
    // DB9 — el mapeador siembra con el PENDIENTE real (descuenta despachado y
    // cubierto por material llegado, reporte #e665fd63), no con el solicitado.
    this.avanceAtencion.set([]);
    void this.solicitudesMaterialService
      .avance(s.id)
      .then((a) => this.avanceAtencion.set(a))
      .catch(() => { /* sin avance, el mapeador siembra el solicitado como antes */ });
    this.form.reset({
      fecha: this.today,
      motivo: 'uso_proyecto',
      proyecto_id: s.proyecto_id,
      observaciones: s.notas ?? null,
    });
    this.drawerOpen.set(true);
  }

  /** AT7 — el mapeador compartido emite los renglones ya resueltos al catálogo. */
  onReqItemsChange(items: ReqItemMap[]) {
    this.reqItems.set(items);
  }

  async rechazarSolicitud(s: SolicitudMaterial) {
    // DS-24: motivo obligatorio (≥ 10 caracteres), igual que en compras.
    const motivo = (window.prompt(this.i18n.t('Motivo del rechazo (obligatorio):')) ?? '').trim();
    if (motivo.length < 10) {
      if (motivo) this.error.set(this.i18n.t('El motivo del rechazo debe tener al menos 10 caracteres.'));
      return;
    }
    try {
      await this.solicitudesMaterialService.rechazar(s.id, motivo);
      this.solicitudesPendientes.update((list) => list.filter((x) => x.id !== s.id));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al rechazar la solicitud.');
    }
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  addItem() {
    this.formItems.update((items) => [...items, { articulo_id: '', cantidad: 1 }]);
  }

  removeItem(index: number) {
    this.formItems.update((items) => items.filter((_, i) => i !== index));
  }

  updateItemArticulo(index: number, value: string) {
    this.formItems.update((items) =>
      // Al cambiar de artículo, se limpia la talla y el empaque previos (no aplican al nuevo).
      items.map((item, i) =>
        i === index ? { ...item, articulo_id: value, talla: null, unidad_capturada: null, factor_aplicado: 1 } : item,
      ),
    );
  }

  /** T13b — selección desde el picker compartido (salidas: sin "Otro"). */
  onArticuloSelect(index: number, sel: ArticuloPickerSelection) {
    this.updateItemArticulo(index, sel.articuloId ?? '');
  }

  /** Catálogo directo: el usuario eligió un product.product viendo la existencia viva de la bodega. */
  onOdooArticuloSelect(index: number, sel: OdooProductoInventarioSeleccionado) {
    const producto = { ...sel.producto };
    this.odooElegidos.update((m) => ({ ...m, [sel.articuloId]: producto }));
    if (typeof sel.producto.disponible === 'number') {
      this.stockMap.update((m) => ({ ...m, [sel.articuloId]: sel.producto.disponible ?? 0 }));
    }
    this.updateItemArticulo(index, sel.articuloId);
  }

  odooValue(articuloId: string | null | undefined): OdooProducto | null {
    if (!articuloId) return null;
    const picked = this.odooElegidos()[articuloId];
    if (picked) {
      const disp = this.stockItem(articuloId);
      return disp == null ? picked : { ...picked, disponible: disp };
    }
    const a = this.articuloById(articuloId);
    if (!a) return null;
    return {
      id: a.odoo_product_id ?? 0,
      nombre: a.nombre,
      codigo: a.codigo,
      unidad: a.unidad,
      categoria: a.categoria?.nombre ?? null,
      disponible: this.stockItem(articuloId),
    };
  }

  onOdooLimpiar(index: number) {
    const id = this.formItems()[index]?.articulo_id;
    if (id) {
      this.odooElegidos.update((m) => {
        const next = { ...m };
        delete next[id];
        return next;
      });
    }
    this.updateItemArticulo(index, '');
  }

  async onSolicitarAltaArticulo(termino: string) {
    try {
      await this.odooSolicitudes.crear(termino, termino);
      this.toast.success(
        this.i18n.t('Solicitud enviada.'),
        this.i18n.t('Contabilidad debe aprobar el alta en Odoo antes de usar este material en un conduce.'),
      );
    } catch (e: unknown) {
      this.toast.error(e instanceof Error ? e.message : this.i18n.t('No se pudo enviar la solicitud de alta.'));
    }
  }

  // ── BM5 — empaque: `cantidad` SIEMPRE en unidad base; el usuario captura en la
  //    unidad elegida y aquí se multiplica en UN solo lugar (nada de doble factor). ──
  /** Factor de empaque del artículo (piezas base por empaque) o null. */
  itemFactor(articuloId: string | null | undefined): number | null {
    const f = this.articuloById(articuloId ?? undefined)?.factor_paquete;
    return f && f > 0 ? f : null;
  }
  /** Etiqueta del empaque ('atado'/'paquete') para el selector. */
  itemUnidadPaquete(articuloId: string | null | undefined): string {
    return this.articuloById(articuloId ?? undefined)?.unidad_paquete ?? 'paquete';
  }
  /** Cantidad que ve el usuario, en la unidad capturada (base ÷ factor). */
  capturedQty(item: SalidaItemFormData): number {
    const f = item.factor_aplicado ?? 1;
    return f > 0 ? item.cantidad / f : item.cantidad;
  }

  /** El usuario editó la cantidad EN LA UNIDAD CAPTURADA → guardamos cantidad base. */
  updateItemCantidad(index: number, value: number | string) {
    const captured = Number(value);
    this.formItems.update((items) =>
      items.map((item, i) =>
        i === index ? { ...item, cantidad: captured * (item.factor_aplicado ?? 1) } : item,
      ),
    );
  }

  /** Cambia entre "por unidad" (base) y "por empaque" preservando la cantidad tecleada. */
  setItemCaptura(index: number, mode: 'base' | 'paquete') {
    this.formItems.update((items) =>
      items.map((item, i) => {
        if (i !== index) return item;
        const captured = this.capturedQty(item); // conserva el número que se ve
        if (mode === 'paquete') {
          const factor = this.itemFactor(item.articulo_id) ?? 1;
          return {
            ...item,
            unidad_capturada: this.itemUnidadPaquete(item.articulo_id),
            factor_aplicado: factor,
            cantidad: captured * factor,
          };
        }
        return { ...item, unidad_capturada: null, factor_aplicado: 1, cantidad: captured };
      }),
    );
  }

  /**
   * Submit del formulario. Enruta según el contexto/paso:
   *  - Aprobación de requisición: despacha directo (flujo A2, sin resumen).
   *  - Paso 'form': valida y avanza a la hoja de resumen.
   *  - Paso 'resumen': confirma y ejecuta la salida.
   */
  async onSave() {
    const solicitud = this.solicitudEnAtencion();
    // A2 — Aprobación de requisición: el sistema divide (despacho + compra automática).
    // Enviamos los renglones ORIGINALES de la requisición (incluye los de texto libre
    // sin artículo, que van 100% a compra) — no los del editor de salida manual.
    // BO7 — salvo en modo "conduce plano": ahí sigue el flujo normal (form→resumen→
    // confirmar) y confirmar() enlaza el conduce con despacho_marcar.
    if (solicitud && !this.modoConducePlano()) {
      await this.aprobarRequisicion(solicitud);
      return;
    }

    if (this.step() === 'resumen') {
      await this.confirmar();
      return;
    }
    this.irAResumen();
  }

  /** Valida la hoja del formulario y pasa a la hoja de resumen/review. */
  irAResumen() {
    this.form.markAllAsTouched();
    if (this.stockOrigen() === 'caido') {
      this.saveError.set(this.i18n.t('No se puede emitir el conduce porque Odoo no responde. Espera un momento e inténtalo de nuevo.'));
      return;
    }
    const items = this.formItems().filter((i) => i.articulo_id && i.cantidad > 0);
    if (this.form.invalid || items.length === 0) {
      if (items.length === 0) {
        this.saveError.set(this.i18n.t('Agrega al menos un artículo con cantidad mayor a cero.'));
      }
      return;
    }

    const articuloIds = items.map((i) => i.articulo_id);
    if (new Set(articuloIds).size !== articuloIds.length) {
      this.saveError.set(this.i18n.t('No puedes agregar el mismo artículo más de una vez. Combina las cantidades en una sola línea.'));
      return;
    }

    // EPP: exige talla en los artículos que la requieren.
    const sinTalla = items.filter((i) => this.itemRequiereTalla(i.articulo_id) && !(i.talla ?? '').trim());
    if (sinTalla.length > 0) {
      const nombres = sinTalla.map((i) => this.articuloById(i.articulo_id)?.nombre ?? 'artículo').join(', ');
      this.saveError.set(`Indica la talla para: ${nombres}.`);
      return;
    }

    const v = this.form.value;
    if (v.motivo === 'uso_proyecto' && !v.proyecto_id) {
      this.saveError.set(this.i18n.t('Selecciona el proyecto para una salida por uso en proyecto.'));
      return;
    }
    if (v.motivo === 'traslado_almacen' && !v.destino_almacen_id) {
      this.saveError.set(this.i18n.t('Selecciona el almacén destino (Bodega Central) para el traslado.'));
      return;
    }

    // BJ3 (§F) — foto de evidencia OBLIGATORIA para el conduce a obra (acepta
    // archivo: una laptop de almacén no tiene cámara de obra). Solo cuando el flujo
    // de conduce está activo y la salida es uso en proyecto; revertible apagando el flag.
    if (this.wizardConduceOn() && v.motivo === 'uso_proyecto' && !this.fotoFile()) {
      this.saveError.set(this.i18n.t('Adjunta la foto de evidencia de la carga (obligatoria para el conduce a obra).'));
      return;
    }

    // CK6 — si se eligió chofer, debe ser un id válido (no el string "undefined"/vacío).
    if (this.wizardConduceOn() && v.conductor_id && !esUuid(v.conductor_id)) {
      this.saveError.set(this.i18n.t('Elige un chofer de la lista.'));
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

  /** Confirma la salida desde la hoja de resumen y muestra la hoja de éxito. */
  private async confirmar() {
    const items = this.formItems().filter((i) => i.articulo_id && i.cantidad > 0);
    if (this.saving() || items.length === 0) return;

    this.saving.set(true);
    this.saveError.set('');

    try {
      const v = this.form.value;
      const userId = this.userService.profile()?.id ?? null;
      const created = await this.salidasService.create(
        {
          bodega_id: v.bodega_id!,
          proyecto_id: v.motivo === 'uso_proyecto' ? (v.proyecto_id ?? null) : null,
          destino_almacen_id: v.motivo === 'traslado_almacen' ? (v.destino_almacen_id ?? null) : null,
          ubicacion_origen_id: this.ubicacionesOrigen().length > 1 ? (v.ubicacion_origen_id ?? null) : null,
          motivo: v.motivo!,
          fecha: v.fecha!,
          responsable: v.responsable ?? null,
          responsable_id: this.responsableId(),
          observaciones: v.observaciones ?? null,
          // BJ3 — chofer/vehículo (cuando el flujo de conduce está activo): al
          // pasar chofer, el servidor crea la ruta del día sola (auto-ruta BH3).
          conductor_id: this.wizardConduceOn() && esUuid(v.conductor_id) ? v.conductor_id : null,
          vehiculo_id: this.wizardConduceOn() ? (v.vehiculo_id ?? null) : null,
          items,
        },
        userId,
      );
      // Foto de evidencia opcional: se sube tras crear la salida (ya tenemos id).
      const foto = this.fotoFile();
      if (foto) {
        try {
          const path = await this.salidasService.subirFoto(created.id, foto);
          created.foto_path = path;
        } catch {
          // La salida ya se registró; la foto es opcional y no debe revertirla.
          this.toast.warning(this.i18n.t('Salida registrada'), 'No se pudo adjuntar la foto; puedes reintentar luego.');
        }
      }
      // AA21 — crear como prueba (admin): devuelve el stock recién descontado para
      // que el movimiento de prueba NO afecte las existencias reales.
      if (this.esAdmin() && this.crearComoPrueba()) {
        try {
          await this.datosPrueba.marcarMovimiento('salidas_inventario', created.id, true);
          created.es_prueba = true;
        } catch { /* el alta ya se hizo; la marca es secundaria */ }
      }
      // AU4 — adjuntar material no catalogado (items libres) al conduce recién creado.
      const libres = this.itemsLibresValidos();
      if (libres.length) {
        try {
          await this.salidasService.agregarItemsLibresConduce(
            created.id,
            libres.map((l) => ({ nombre: l.nombre.trim(), cantidad: l.cantidad, unidad: l.unidad.trim() || null })),
          );
        } catch {
          this.toast.warning(this.i18n.t('Salida registrada'), 'No se pudo adjuntar el material no catalogado; reintenta desde el conduce.');
        }
      }
      // AT16 — designa al receptor que confirmará la entrega en la obra (firma
      // pendiente). Solo aplica a salidas por uso de proyecto; no bloquea el alta.
      const receptorId = v.receptor_usuario_id ?? null;
      if (receptorId && v.motivo === 'uso_proyecto') {
        const receptor = this.receptores().find((r) => r.id === receptorId);
        try {
          await this.salidasService.asignarFirmaPendiente(created.id, receptorId, receptor?.nombre ?? '');
        } catch {
          this.toast.warning(this.i18n.t('Conduce registrado'), 'No se pudo designar el receptor; puedes hacerlo desde el conduce.');
        }
      }
      // AV5 — designa el despachante (firma remota desde su bandeja "Por firmar").
      const despachanteId = v.despachante_usuario_id ?? null;
      if (this.wizardConduceOn() && despachanteId) {
        try {
          await this.salidasService.asignarDespachante(created.id, despachanteId);
        } catch (e) {
          this.toast.warning(this.i18n.t('Conduce registrado'), e instanceof Error ? e.message : 'No se pudo designar el despachante; puedes hacerlo desde el conduce.');
        }
      }
      // BO7 — enlaza el conduce plano a la requisición de procedencia (despacho_marcar).
      const solicitudPlano = this.modoConducePlano() ? this.solicitudEnAtencion() : null;
      if (solicitudPlano) {
        try {
          await this.salidasService.despachoMarcar(created.id, solicitudPlano.id);
          // Sale de la bandeja de pendientes si ya no queda nada por despachar lo decide
          // el server; refrescamos la lista local quitándola de pendientes visibles.
          this.solicitudesPendientes.update((l) => l.filter((x) => x.id !== solicitudPlano.id));
        } catch (e) {
          this.toast.warning(
            this.i18n.t('Conduce registrado'),
            e instanceof Error ? e.message : 'No se pudo enlazar a la requisición; vincúlalo desde la bandeja.',
          );
        }
        this.solicitudEnAtencion.set(null);
        this.modoConducePlano.set(false);
      }
      this.crearComoPrueba.set(false);
      this.form.controls.receptor_usuario_id.setValue(null, { emitEvent: false });
      this.form.controls.despachante_usuario_id.setValue(null, { emitEvent: false });
      this.form.controls.conductor_id.setValue(null, { emitEvent: false });
      this.form.controls.vehiculo_id.setValue(null, { emitEvent: false });
      this.salidas.update((list) => [created, ...list]);
      this.creado.set(created);
      this.step.set('exito');
      // CJ2 — celebración "conduce creado" (no bloquea; se salta tocando).
      this.motion.celebrar('conduce', {
        destino: created.proyecto?.nombre ?? null,
        verUrl: `/inventario/salidas/${created.id}/conduce`,
      });
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  /** A2 — Aprueba una requisición con auto-división (despacho en stock + compra del faltante). */
  private async aprobarRequisicion(solicitud: SolicitudMaterial) {
    this.form.markAllAsTouched();
    if (!this.form.controls.bodega_id.value) {
      this.saveError.set(this.i18n.t('Selecciona el almacén desde el que se despachará.'));
      return;
    }
    if (this.saving()) return;

    const reqItems = this.reqItems().filter((i) => i.cantidad > 0);
    if (reqItems.length === 0) {
      this.saveError.set(this.i18n.t('La requisición no tiene renglones válidos.'));
      return;
    }
    // Un mismo artículo mapeado no puede repetirse (el despacho fallaría al sumar stock).
    const mapped = reqItems.map((i) => i.articulo_id).filter((x): x is string => !!x);
    if (new Set(mapped).size !== mapped.length) {
      this.saveError.set(this.i18n.t('Un mismo artículo está mapeado en más de un renglón. Combínalos en uno solo.'));
      return;
    }

    this.saving.set(true);
    this.saveError.set('');
    try {
      const v = this.form.value;
      const res = await this.solicitudesMaterialService.aprobarRequisicion(solicitud.id, {
        bodega_id: v.bodega_id!,
        fecha: v.fecha!,
        responsable: v.responsable ?? null,
        observaciones: v.observaciones ?? null,
        ubicacion_origen_id: this.ubicacionesOrigen().length > 1 ? (v.ubicacion_origen_id ?? null) : null,
        items: reqItems,
      });

      // La RPC es atómica y ya hizo commit: a partir de aquí es ÉXITO. Cerramos
      // y avisamos ANTES de leer nada más, para que un fallo de lectura posterior
      // no se muestre como "error al aprobar" (y no deje reintentar algo ya hecho).
      this.solicitudesPendientes.update((list) => list.filter((x) => x.id !== solicitud.id));
      this.drawerOpen.set(false);

      // Resumen de la división para el aprobador.
      if (res.faltante_total > 0 && res.despachado_total > 0) {
        this.toast.success(
          this.i18n.t('Requisición aprobada'),
          `Se despachó lo disponible (${res.despachado_total}) y se generó una solicitud de compra por el faltante (${res.faltante_total}) en Compras.`,
        );
      } else if (res.faltante_total > 0) {
        this.toast.warning(
          this.i18n.t('Requisición aprobada — sin stock'),
          `No había stock disponible. Se generó una solicitud de compra por ${res.faltante_total} en el módulo Compras.`,
        );
      } else {
        this.toast.success(this.i18n.t('Requisición aprobada'), 'Se despachó completa desde el almacén. Genera el conduce para la entrega.');
      }

      // CL2 — momento mediano "caja sale" cuando hubo despacho real.
      if (res.despachado_total > 0) this.motion.momento('salida');

      // Refrescar la lista de salidas es secundario; si falla, se repone al recargar.
      if (res.salida_id) {
        try {
          const created = await this.salidasService.getById(res.salida_id);
          this.salidas.update((list) => [created, ...list]);
        } catch {
          /* la salida sí se creó; la lista se actualizará en la próxima carga */
        }
      }
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al aprobar la requisición.');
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

  /** Nombre del proyecto elegido en el form (para la hoja de resumen). */
  proyectoNombre(): string {
    const id = this.form.controls.proyecto_id.value;
    return this.proyectos().find((p) => p.id === id)?.nombre ?? '—';
  }

  getMotivoLabel(motivo: string): string {
    return MOTIVOS_SALIDA.find((m) => m.value === motivo)?.label ?? motivo;
  }

  // W11 — thumbnails de la lista + lightbox in-page.
  fotoThumbs = signal<Record<string, string>>({});
  firmaThumbs = signal<Record<string, string>>({}); // AF10
  fotoLightbox = signal<string | null>(null);

  thumb(s: SalidaInventario): string | null {
    return this.fotoThumbs()[s.id] ?? null;
  }
  firmaThumb(s: SalidaInventario): string | null {
    return this.firmaThumbs()[s.id] ?? null;
  }

  private resolverThumbs(list: SalidaInventario[]) {
    for (const s of list) {
      if (s.foto_path && !this.fotoThumbs()[s.id]) {
        // Y6 — celda de tabla 40px → ~160px cubre DPR 2/3 con margen (antes 96, algo justo).
        this.salidasService.getFotoUrl(s.foto_path, { width: 160, quality: 75 }).then((url) => {
          if (url) this.fotoThumbs.update((m) => ({ ...m, [s.id]: url }));
        });
      }
      // AF10 — thumbnail de la firma de quien entrega.
      if (s.firma_path && !this.firmaThumbs()[s.id]) {
        this.salidasService.getFotoUrl(s.firma_path, { width: 160, quality: 75 }).then((url) => {
          if (url) this.firmaThumbs.update((m) => ({ ...m, [s.id]: url }));
        });
      }
    }
  }

  /** W11 — abre la foto de evidencia en grande DENTRO de la página (lightbox). */
  async verFoto(s: SalidaInventario) {
    if (!s.foto_path) return;
    this.fotoError.set('');
    try {
      const url = await this.salidasService.getFotoUrl(s.foto_path);
      if (url) this.fotoLightbox.set(url);
    } catch {
      this.fotoError.set(this.i18n.t('No se pudo abrir la foto.'));
    }
  }

  /** AF10 — abre la firma de quien entrega en grande (lightbox). */
  async verFirma(s: SalidaInventario) {
    if (!s.firma_path) return;
    try {
      const url = await this.salidasService.getFotoUrl(s.firma_path);
      if (url) this.fotoLightbox.set(url);
    } catch {
      /* best-effort */
    }
  }

  /** Abre cualquier path del bucket inventario en el lightbox (evidencia de entrega). */
  async verFotoPath(path: string) {
    if (!path) return;
    try {
      const url = await this.salidasService.getFotoUrl(path);
      if (url) this.fotoLightbox.set(url);
    } catch { /* best-effort */ }
  }

  // ── AG5 — detalle clicable de la salida (mismo patrón que Entradas AF1) ──
  detailOpen = signal(false);
  detailSalida = signal<SalidaInventario | null>(null);
  detailFotoThumb = signal<string | null>(null);
  detailFirmaThumb = signal<string | null>(null);
  detailEntregaFotoThumb = signal<string | null>(null);
  detailEntregaFirmaThumb = signal<string | null>(null);

  openDetail(s: SalidaInventario) {
    this.detailSalida.set(s);
    this.detailFotoThumb.set(null);
    this.detailFirmaThumb.set(null);
    this.detailEntregaFotoThumb.set(null);
    this.detailEntregaFirmaThumb.set(null);
    this.detailOpen.set(true);
    // Cargar thumbnails de evidencia bajo demanda.
    if (s.foto_path) this.salidasService.getFotoUrl(s.foto_path, { width: 320, quality: 78 }).then((u) => u && this.detailFotoThumb.set(u));
    if (s.firma_path) this.salidasService.getFotoUrl(s.firma_path, { width: 320, quality: 78 }).then((u) => u && this.detailFirmaThumb.set(u));
    if (s.entrega_foto_path) this.salidasService.getFotoUrl(s.entrega_foto_path, { width: 320, quality: 78 }).then((u) => u && this.detailEntregaFotoThumb.set(u));
    if (s.entrega_firma_path) this.salidasService.getFotoUrl(s.entrega_firma_path, { width: 320, quality: 78 }).then((u) => u && this.detailEntregaFirmaThumb.set(u));
  }

  closeDetail() {
    this.detailOpen.set(false);
  }

  /** Total de unidades de la salida (para el detalle). */
  salidaTotalUnidades(s: SalidaInventario): number {
    return (s.detalle_salidas ?? []).reduce((acc, d) => acc + (d.cantidad ?? 0), 0);
  }

  conduceNumero = conduceNumero;

  // ── T2 — datos de prueba (solo admin) ────────────────────
  /** Marca o desmarca la salida como dato de prueba. */
  async marcarPrueba(s: SalidaInventario, valor: boolean) {
    if (!this.esAdmin()) return;
    try {
      // AA21b — ajusta el stock al marcar/desmarcar (devuelve/re-descuenta el efecto).
      await this.datosPrueba.marcarMovimiento('salidas_inventario', s.id, valor);
      this.salidas.update((list) => list.map((x) => (x.id === s.id ? { ...x, es_prueba: valor } : x)));
      this.toast.success(
        this.i18n.t(valor ? 'Marcada como prueba' : 'Prueba quitada'),
        valor ? 'La salida se ocultará del listado.' : 'La salida vuelve al listado normal.',
      );
    } catch (err: unknown) {
      this.toast.error(this.i18n.t('Error'), err instanceof Error ? err.message : 'Intenta de nuevo.');
    }
  }

  /** Elimina definitivamente una salida marcada como prueba. */
  async eliminarPrueba(s: SalidaInventario) {
    if (!this.esAdmin() || !s.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar definitivamente la salida de prueba del {f}? Esta acción no se puede deshacer.', { f: this.formatFecha(s.fecha) }))) return;
    try {
      await this.datosPrueba.eliminar(this.TABLA_PRUEBA, s.id);
      this.salidas.update((list) => list.filter((x) => x.id !== s.id));
      this.toast.success(this.i18n.t('Dato de prueba eliminado'), 'Se eliminó la salida.');
    } catch (err: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), err instanceof Error ? err.message : 'Intenta de nuevo.');
    }
  }

  getMotivoModifier(motivo: string): string {
    const map: Record<string, string> = {
      uso_proyecto: 'info',
      venta: 'success',
      merma: 'danger',
      devolucion: 'warning',
      ajuste: 'neutral',
      otro: 'neutral',
    };
    return map[motivo] ?? 'neutral';
  }

  get f() {
    return this.form.controls;
  }
}
