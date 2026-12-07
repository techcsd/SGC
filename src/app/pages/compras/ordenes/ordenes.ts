import { ConduceQrService } from '../../../../shared/services/conduce-qr.service';
import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
} from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule, Validators } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { OrdenesCompraService, OrdenCompraPayload, CuentaAnaliticaOc } from '../../../../shared/services/ordenes-compra.service';
import { MotionService } from '../../../../shared/services/motion.service';
import { ArticulosService } from '../../../../shared/services/articulos.service';
import { CategoriasService } from '../../../../shared/services/categorias.service';
import { ProveedoresService } from '../../../../shared/services/proveedores.service';
import { ProyectosService, ObraRef } from '../../../../shared/services/proyectos.service';
import { SolicitudesCompraService } from '../../../../shared/services/solicitudes-compra.service';
import { EntradasService } from '../../../../shared/services/entradas.service';
import { OrdenCompra, OrdenCompraItem, OrdenEstado } from '../../../../shared/models/orden-compra.model';
import { EntradaInventario } from '../../../../shared/models/entrada.model';
import { Proveedor } from '../../../../shared/models/proveedor.model';
import { SolicitudCompra } from '../../../../shared/models/solicitud.model';
import { Articulo, UNIDADES } from '../../../../shared/models/articulo.model';
import { Categoria } from '../../../../shared/models/categoria.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { DateRangeFilter, RangoFecha } from '../../../../shared/ui/date-range-filter/date-range-filter';
import { ArticuloPicker, ArticuloPickerSelection } from '../../../../shared/ui/articulo-picker/articulo-picker';
import { OdooProductoPicker } from '../../../../shared/ui/odoo-producto-picker/odoo-producto-picker';
import { OdooProductoCompra } from '../../../../shared/models/odoo.model';
import { OdooProductoSolicitudesService } from '../../../../shared/services/odoo-producto-solicitudes.service';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { Icon } from '../../../../shared/ui/icon/icon';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

const ESTADO_TRANSICIONES: Record<OrdenEstado, OrdenEstado[]> = {
  borrador: ['aprobada', 'cancelada'],
  aprobada: ['recibida', 'recibida_parcial', 'cancelada'],
  recibida_parcial: ['recibida', 'cancelada'],
  recibida: [],
  cancelada: [],
};

interface ItemRow {
  /** EF3 — id del renglón existente al editar una OC (los nuevos no lo traen). */
  id?: string;
  /** T8 — artículo del catálogo (habilita la reconciliación recibido-vs-ordenado). */
  articulo_id: string | null;
  /** Renglón en modo "Otro (texto libre)". */
  esOtro: boolean;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  /** CY24 (#24, D1) — producto elegido en Odoo (solo con el piloto encendido). */
  odoo_product: OdooProductoCompra | null;
}

const NUEVO_OC_ITEM: () => ItemRow = () => ({
  articulo_id: null,
  esOtro: false,
  descripcion: '',
  cantidad: 1,
  precio_unitario: 0,
  odoo_product: null,
});

type ReconciliacionEstado = 'completo' | 'parcial' | 'pendiente' | 'sin_articulo';

interface ReconciliacionRow {
  itemId: string;
  descripcion: string;
  ordenada: number;
  recibida: number | null;
  estado: ReconciliacionEstado;
}

@Component({
  selector: 'app-ordenes',
  imports: [Skeleton, ReactiveFormsModule, FormsModule, FormDrawer, DecimalPipe, DateRangeFilter, ArticuloPicker, OdooProductoPicker, Icon, RouterLink, StaggerDirective, TranslatePipe],
  templateUrl: './ordenes.html',
  styleUrl: './ordenes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Ordenes implements OnInit {
  private ordenesService = inject(OrdenesCompraService);
  private docQr = inject(ConduceQrService);
  /** DX7 — QR de la solicitud en atención (null si el interruptor `doc_qr_solicitud_compra_activo` está apagado). */
  solicitudQr = signal<string | null>(null);
  private motion = inject(MotionService);
  private articulosService = inject(ArticulosService);
  private categoriasService = inject(CategoriasService);
  private proveedoresService = inject(ProveedoresService);
  private proyectosService = inject(ProyectosService);
  private solicitudesCompraService = inject(SolicitudesCompraService);
  private entradasService = inject(EntradasService);
  private odooSolicitudesService = inject(OdooProductoSolicitudesService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  protected i18n = inject(I18nService);

  formatFecha = formatFechaDisplay;
  esAdmin = computed(() => this.userService.hasRole('admin'));

  // ── Z6 — destino, ITBIS y dato de prueba (signals para reactividad OnPush) ──
  destino = signal<'proyecto' | 'oficina'>('proyecto');
  // W2 (DS-06) — cuentas analíticas de la obra elegida; el selector solo aparece si hay más de una.
  cuentasAnaliticas = signal<CuentaAnaliticaOc[]>([]);
  cuentaAnaliticaElegida = signal<number | null>(null);
  aplicaImpuesto = signal(true);
  esPruebaOrden = signal(false);

  // CY24 (#24, D1/D6) — con el flag encendido, el selector de líneas busca en
  // Odoo en vez del catálogo SGC. Apagado por defecto (criterio de aceptación 1).
  odooPilotoHabilitado = signal(false);

  // Alta inline de proveedor
  showNuevoProveedor = signal(false);
  guardandoProveedor = signal(false);
  nuevoProveedorForm = new FormGroup({
    nombre: new FormControl('', [Validators.required, Validators.maxLength(200)]),
    rnc: new FormControl<string | null>(null),
    contacto: new FormControl<string | null>(null),
    telefono: new FormControl<string | null>(null),
    email: new FormControl<string | null>(null, [Validators.email]),
  });

  // ── Data state ──────────────────────────────────────────
  ordenes = signal<OrdenCompra[]>([]);
  proveedores = signal<Proveedor[]>([]);
  // DS-25: ids que ofrecen los selectores (null = sin restricción). Ratificados o con movimiento real.
  proveedoresSelectorIds = signal<Set<string> | null>(null);
  articuloNombres = signal<string[]>([]);
  articulos = signal<Articulo[]>([]);
  categorias = signal<Categoria[]>([]);
  // AX3 — el dropdown de obras se llena desde el directorio (SECURITY DEFINER),
  // no desde .from('proyectos') (RLS lo dejaba vacío para el ingeniero de campo).
  proyectos = signal<ObraRef[]>([]);
  solicitudesPendientes = signal<SolicitudCompra[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  // ── Solicitud being attended (set when "Crear orden" is triggered from a solicitud) ──
  solicitudEnAtencion = signal<SolicitudCompra | null>(null);

  // ── Filters ──────────────────────────────────────────────
  searchProveedor = signal('');
  selectedEstado = signal('');
  fechaDesde = signal('');
  fechaHasta = signal('');

  // ── Create drawer ────────────────────────────────────────
  createDrawerOpen = signal(false);
  formItems = signal<ItemRow[]>([NUEVO_OC_ITEM()]);

  // ── Detail drawer ────────────────────────────────────────
  detailDrawerOpen = signal(false);
  detailOrden = signal<OrdenCompra | null>(null);
  detailLoading = signal(false);
  detailEntradas = signal<EntradaInventario[]>([]);

  readonly ESTADOS: OrdenEstado[] = ['borrador', 'aprobada', 'recibida_parcial', 'recibida', 'cancelada'];
  readonly IMPUESTO_RATE = 0.18;

  form = new FormGroup({
    proveedor_id: new FormControl('', [Validators.required]),
    proyecto_id: new FormControl<string | null>(null),
    fecha: new FormControl('', [Validators.required]),
    fecha_entrega_esperada: new FormControl<string | null>(null),
    notas: new FormControl<string | null>(null),
  });

  // ── Computed ─────────────────────────────────────────────
  filtered = computed(() => {
    const q = this.searchProveedor().toLowerCase().trim();
    const estado = this.selectedEstado();
    const desde = this.fechaDesde();
    const hasta = this.fechaHasta();

    return this.ordenes().filter((o) => {
      if (q && !(o.proveedor?.nombre ?? '').toLowerCase().includes(q)) return false;
      if (estado && o.estado !== estado) return false;
      if (desde && o.fecha < desde) return false;
      if (hasta && o.fecha > hasta) return false;
      return true;
    });
  });

  subtotal = computed(() =>
    this.formItems().reduce((sum, item) => sum + item.cantidad * item.precio_unitario, 0),
  );

  impuesto = computed(() => (this.aplicaImpuesto() ? this.subtotal() * this.IMPUESTO_RATE : 0));

  total = computed(() => this.subtotal() + this.impuesto());

  activeProveedores = computed(() => {
    const permitidos = this.proveedoresSelectorIds();
    return this.proveedores().filter((p) => p.activo && (!permitidos || permitidos.has(p.id)));
  });

  // ── Z6.4b — el picker de ítems filtra por el destino de la OC ──────────────
  // `articulos.ambito` (obra | oficina | ambos, default 'ambos') distingue material
  // de obra de suministro de oficina. 'ambos' aparece en los dos destinos, así que
  // sin curar el catálogo el comportamiento es idéntico al de hoy (retrocompatible).
  // Migración: sql/2026-07-29-z6.4b-articulo-ambito.sql (pendiente de aplicar).
  articulosParaDestino = computed<Articulo[]>(() => {
    const dest = this.destino();
    return this.articulos().filter((a) => {
      const ambito = (a as Articulo & { ambito?: string }).ambito ?? 'ambos';
      if (ambito === 'ambos') return true;
      return dest === 'oficina' ? ambito === 'oficina' : ambito === 'obra';
    });
  });

  // ── QA-076 — Reconciliación recibido vs ordenado por renglón ──────────
  // Suma las cantidades de detalle_entradas (de todas las entradas ligadas a la
  // OC) que coinciden por articulo_id con cada renglón de la orden. Los ítems sin
  // articulo_id (capturados a mano) no se pueden reconciliar automáticamente.
  reconciliacion = computed<ReconciliacionRow[]>(() => {
    const orden = this.detailOrden();
    if (!orden?.items?.length) return [];

    const recibidoPorArticulo = new Map<string, number>();
    for (const e of this.detailEntradas()) {
      for (const d of e.detalle_entradas ?? []) {
        recibidoPorArticulo.set(d.articulo_id, (recibidoPorArticulo.get(d.articulo_id) ?? 0) + d.cantidad);
      }
    }

    // item.id is optional on OrdenCompraItem only for the create-drawer payload shape;
    // items here always come from OrdenesCompraService.getById (DB rows, id always set).
    return orden.items.map((item) => {
      if (item.articulo_id == null) {
        return { itemId: item.id!, descripcion: item.descripcion, ordenada: item.cantidad, recibida: null, estado: 'sin_articulo' as const };
      }
      const recibida = recibidoPorArticulo.get(item.articulo_id) ?? 0;
      let estado: ReconciliacionEstado;
      if (recibida >= item.cantidad) estado = 'completo';
      else if (recibida > 0) estado = 'parcial';
      else estado = 'pendiente';
      return { itemId: item.id!, descripcion: item.descripcion, ordenada: item.cantidad, recibida, estado };
    });
  });

  // ── QA-OC6c — "recibida" marcada a mano sin recepción real (caso de Raykler:
  // OC-202610-0006 quedó en recibida con 0 entradas reales) queda bloqueada para
  // siempre — Entradas solo ofrece aprobada|recibida_parcial. Reabrir la vuelve a
  // recibida_parcial para que reaparezca ahí. Solo se ofrece si de verdad falta algo.
  reconciliacionIncompleta = computed(() => this.reconciliacion().some((r) => r.estado !== 'completo'));

  async reabrirRecepcion(orden: OrdenCompra) {
    await this.cambiarEstado(orden, 'recibida_parcial');
  }

  /** CT3c — repite QA-OC6/OC6c: lleva directo a Entradas con esta OC precargada. */
  irARegistrarEntrada(orden: OrdenCompra) {
    void this.router.navigate(['/inventario/entradas'], { queryParams: { oc: orden.id } });
  }

  // ── QA-076b — vincular un renglón "sin artículo" a uno del catálogo ───────
  // Dos modos: "existente" (buscar y linkear — evita duplicar el catálogo cuando
  // el artículo ya existe con otro nombre, p.ej. "BOTA DE GOMA # 44" (texto libre
  // de la OC) ↔ "BOTA de SEGURIDAD...#44" (catálogo real); caso de Raykler en
  // OC-202610-0006) o "nuevo" (crearlo desde la descripción libre, cuando de
  // verdad no existe todavía).
  readonly unidadesArticulo = UNIDADES;
  vincularItemId = signal<string | null>(null);
  vincularModo = signal<'existente' | 'nuevo'>('existente');
  vincularArticuloExistenteId = signal<string | null>(null);
  vincularCategoriaId = signal<number | null>(null);
  vincularUnidad = signal('unidad');
  vinculandoArticulo = signal(false);

  abrirVincularArticulo(row: ReconciliacionRow) {
    this.vincularItemId.set(row.itemId);
    this.vincularModo.set('existente');
    this.vincularArticuloExistenteId.set(null);
    this.vincularCategoriaId.set(null);
    this.vincularUnidad.set('unidad');
  }

  cancelarVincularArticulo() {
    this.vincularItemId.set(null);
  }

  onVincularExistenteSelect(sel: ArticuloPickerSelection) {
    this.vincularArticuloExistenteId.set(sel.articuloId);
  }

  /** Enlaza el renglón a un artículo del catálogo ya elegido con el picker buscable. */
  async confirmarVincularExistente(row: ReconciliacionRow) {
    const articuloId = this.vincularArticuloExistenteId();
    if (!articuloId || this.vinculandoArticulo()) return;
    this.vinculandoArticulo.set(true);
    try {
      await this.ordenesService.vincularArticulo(row.itemId, articuloId);
      await this.refrescarTrasVincular();
      const articulo = this.articulos().find((a) => a.id === articuloId);
      this.toast.success(this.i18n.t('Artículo vinculado'), articulo ? `${articulo.codigo} — ${articulo.nombre}` : undefined);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo vincular el artículo'), e instanceof Error ? e.message : undefined);
    } finally {
      this.vinculandoArticulo.set(false);
    }
  }

  /** Crea un artículo nuevo desde la descripción libre del renglón y lo vincula. */
  async confirmarVincularArticulo(row: ReconciliacionRow) {
    const categoriaId = this.vincularCategoriaId();
    if (!categoriaId || this.vinculandoArticulo()) return;
    this.vinculandoArticulo.set(true);
    try {
      const articulo = await this.articulosService.create({
        nombre: row.descripcion,
        descripcion: null,
        categoria_id: categoriaId,
        unidad: this.vincularUnidad(),
        stock_minimo: 0,
        stock_maximo: null,
        precio_estimado: null,
        activo: true,
      });
      await this.ordenesService.vincularArticulo(row.itemId, articulo.id);
      this.articulos.update((list) => [...list, articulo]);
      await this.refrescarTrasVincular();
      this.toast.success(this.i18n.t('Artículo creado y vinculado'), `${articulo.codigo} — ${articulo.nombre}`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo crear/vincular el artículo'), e instanceof Error ? e.message : undefined);
    } finally {
      this.vinculandoArticulo.set(false);
    }
  }

  /** Recarga el detalle de la orden (reconciliación) y cierra el panel de vínculo. */
  private async refrescarTrasVincular() {
    const orden = this.detailOrden();
    if (orden) {
      const full = await this.ordenesService.getById(orden.id);
      this.detailOrden.set(full);
    }
    this.vincularItemId.set(null);
  }

  reconEstadoClass(estado: ReconciliacionEstado): string {
    switch (estado) {
      case 'completo': return 'sgc-badge sgc-badge--success';
      case 'parcial': return 'sgc-badge sgc-badge--warning';
      case 'pendiente': return 'sgc-badge sgc-badge--neutral';
      case 'sin_articulo': return 'sgc-badge sgc-badge--neutral';
    }
  }

  reconEstadoLabel(estado: ReconciliacionEstado): string {
    switch (estado) {
      case 'completo': return 'Completo';
      case 'parcial': return 'Parcial';
      case 'pendiente': return 'Pendiente';
      case 'sin_articulo': return 'Sin artículo';
    }
  }

  async ngOnInit() {
    await this.loadAll();
    // Z6.5 — deep-link a una orden (?item=<id>) → abre su detalle.
    const itemId = this.route.snapshot.queryParamMap.get('item');
    if (itemId) {
      const orden = this.ordenes().find((o) => o.id === itemId);
      if (orden) void this.openDetail(orden);
    }
    // BH7 — enlace inverso desde la requisición (?solicitud=<id>): si sigue pendiente,
    // abre su atención (procedencia + renglones). Si ya se convirtió, se ve en la lista.
    const solId = this.route.snapshot.queryParamMap.get('solicitud');
    if (solId) {
      const pend = this.solicitudesPendientes().find((s) => s.id === solId);
      if (pend) this.atenderSolicitud(pend);
    }
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [ordenes, proveedores, proyectos, solicitudes, articulos, categorias, odooPiloto] = await Promise.all([
        this.ordenesService.getAll(),
        this.proveedoresService.getAll(),
        this.proyectosService.getDirectorio('orden_compra'), // BF7 — scoped: ingeniero ve sus obras
        this.solicitudesCompraService.getAll(),
        this.articulosService.getAll(),
        this.categoriasService.getAll(),
        this.ordenesService.odooCompraPilotoHabilitado(),
      ]);
      this.ordenes.set(ordenes);
      this.proveedores.set(proveedores);
      void this.proveedoresService.idsSelector().then((ids) => this.proveedoresSelectorIds.set(ids)).catch(() => undefined);
      this.proyectos.set(proyectos);
      this.odooPilotoHabilitado.set(odooPiloto);
      this.solicitudesPendientes.set(solicitudes.filter((s) => s.estado === 'pendiente'));
      const activos = articulos.filter((a) => a.activo);
      this.articulos.set(activos);
      this.categorias.set(categorias);
      this.articuloNombres.set(activos.map((a) => a.nombre));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('Error al cargar los datos.'));
    } finally {
      this.loading.set(false);
    }
  }

  // ── Filters ──────────────────────────────────────────────
  onSearchProveedor(value: string) {
    this.searchProveedor.set(value);
  }

  onEstadoChange(value: string) {
    this.selectedEstado.set(value);
  }

  onFechaDesde(value: string) {
    this.fechaDesde.set(value);
  }

  onFechaHasta(value: string) {
    this.fechaHasta.set(value);
  }

  /** R12 — filtro de fechas unificado (presets + rango). */
  onRango(r: RangoFecha) {
    this.fechaDesde.set(r.desde ?? '');
    this.fechaHasta.set(r.hasta ?? '');
  }

  clearFilters() {
    this.searchProveedor.set('');
    this.selectedEstado.set('');
    this.fechaDesde.set('');
    this.fechaHasta.set('');
  }

  // ── Create drawer ────────────────────────────────────────
  /** EF3 — null = creando; con id = editando esa OC (borrador sin publicar en Odoo). */
  editandoId = signal<string | null>(null);
  /** EF3 — se puede editar solo un borrador que aún no vive en Odoo. */
  puedeEditar = (o: OrdenCompra) => o.estado === 'borrador' && !o.odoo_id;
  /** EF3 — por qué NO se puede editar (se muestra en el detalle). */
  motivoNoEditable(o: OrdenCompra): string {
    if (o.odoo_id) return this.i18n.t('Esta orden ya está publicada en Odoo y no se puede editar aquí.');
    if (o.estado !== 'borrador') return this.i18n.t('No se puede editar una orden ya {estado}: solo las órdenes en borrador.', { estado: this.estadoLabel(o.estado).toLowerCase() });
    return '';
  }

  openEdit(orden: OrdenCompra) {
    if (!this.puedeEditar(orden)) return;
    this.saveError.set('');
    this.solicitudEnAtencion.set(null);
    this.solicitudQr.set(null);
    this.editandoId.set(orden.id);
    this.form.reset({
      proveedor_id: orden.proveedor_id,
      proyecto_id: orden.proyecto_id ?? null,
      fecha: orden.fecha,
      fecha_entrega_esperada: orden.fecha_entrega_esperada ?? null,
      notas: orden.notas ?? null,
    });
    this.destino.set(orden.destino === 'oficina' ? 'oficina' : 'proyecto');
    this.aplicaImpuesto.set(orden.aplica_impuesto ?? true);
    this.esPruebaOrden.set(false);
    this.showNuevoProveedor.set(false);
    this.cuentasAnaliticas.set([]);
    this.cuentaAnaliticaElegida.set(null);
    this.formItems.set(
      (orden.items ?? []).map((i) => ({
        id: i.id,
        articulo_id: i.articulo_id ?? null,
        esOtro: !i.articulo_id,
        descripcion: i.descripcion,
        cantidad: Number(i.cantidad),
        precio_unitario: Number(i.precio_unitario),
        odoo_product: null,
      })),
    );
    this.detailDrawerOpen.set(false);
    this.createDrawerOpen.set(true);
  }

  openCreate() {
    this.editandoId.set(null);
    this.saveError.set('');
    this.solicitudEnAtencion.set(null);
    this.form.reset();
    this.formItems.set([NUEVO_OC_ITEM()]);
    this.destino.set('proyecto');
    this.cuentasAnaliticas.set([]);
    this.cuentaAnaliticaElegida.set(null);
    this.aplicaImpuesto.set(true);
    this.esPruebaOrden.set(false);
    this.showNuevoProveedor.set(false);
    this.createDrawerOpen.set(true);
  }

  // ── Z6 — alta inline de proveedor (reutiliza validaciones de Proveedores) ──
  toggleNuevoProveedor() {
    this.showNuevoProveedor.update((v) => !v);
    this.nuevoProveedorForm.reset();
  }

  async crearProveedorInline() {
    if (this.nuevoProveedorForm.invalid) {
      this.nuevoProveedorForm.markAllAsTouched();
      return;
    }
    this.guardandoProveedor.set(true);
    try {
      const v = this.nuevoProveedorForm.getRawValue();
      const prov = await this.proveedoresService.create({
        nombre: v.nombre!,
        rnc: v.rnc || null,
        contacto: v.contacto || null,
        telefono: v.telefono || null,
        email: v.email || null,
        direccion: null,
        activo: true,
      });
      this.proveedores.update((list) => [prov, ...list]);
      this.proveedoresSelectorIds.update((s) => (s ? new Set(s).add(prov.id) : s)); // el recién creado siempre se ofrece
      this.form.controls.proveedor_id.setValue(prov.id);
      this.showNuevoProveedor.set(false);
      this.toast.success(this.i18n.t('Proveedor creado'), prov.nombre);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo crear el proveedor'), e instanceof Error ? e.message : undefined);
    } finally {
      this.guardandoProveedor.set(false);
    }
  }

  /** Opens the create drawer pre-filled from a pending solicitud de compra. */
  atenderSolicitud(s: SolicitudCompra) {
    this.editandoId.set(null);
    this.saveError.set('');
    this.solicitudEnAtencion.set(s);
    this.solicitudQr.set(null);
    this.docQr.qrDocDataUrl('solicitud_compra', s.id).then((q) => { if (this.solicitudEnAtencion()?.id === s.id) this.solicitudQr.set(q); }).catch(() => {});
    this.form.reset({
      proyecto_id: s.proyecto_id,
      notas: this.i18n.t('Solicitud de {nombre}', { nombre: s.solicitante?.nombre ?? this.i18n.t('ingeniero') }) + (s.notas ? ' — ' + s.notas : ''),
    });
    void this.onProyectoCambiado(); // W3 — selector de cuenta analítica también al aprobar una solicitud de compra
    // BH7 — si el faltante conserva su articulo_id (requisición resuelta), la orden
    // nace ligada al catálogo en vez de como "Otro". Las filas viejas sin articulo_id
    // siguen entrando como texto libre (retrocompatible).
    const items: ItemRow[] = (s.items ?? []).map((i) => ({
      articulo_id: i.articulo_id ?? null,
      esOtro: !i.articulo_id,
      descripcion: i.proveedor_sugerido ? `${i.descripcion} (sugerido: ${i.proveedor_sugerido})` : i.descripcion,
      cantidad: i.cantidad,
      precio_unitario: 0,
      odoo_product: null,
    }));
    this.formItems.set(items.length > 0 ? items : [NUEVO_OC_ITEM()]);
    this.createDrawerOpen.set(true);
  }

  async rechazarSolicitud(s: SolicitudCompra) {
    // BH7 — motivo obligatorio al rechazar (misma regla que cancelar una requisición, BA6).
    // El servidor también lo exige; aquí evitamos la ida-y-vuelta.
    const motivo = (window.prompt(this.i18n.t('Motivo del rechazo (obligatorio):')) ?? '').trim();
    if (!motivo) {
      if (motivo === '') this.toast.info(this.i18n.t('Rechazo cancelado'), 'Se necesita un motivo.');
      return;
    }
    try {
      await this.solicitudesCompraService.rechazar(s.id, motivo);
      this.solicitudesPendientes.update((list) => list.filter((x) => x.id !== s.id));
      this.toast.info(this.i18n.t('Solicitud rechazada'));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('Error al rechazar la solicitud.'));
    }
  }

  /** BH7 — código citable de la requisición de procedencia (REQ-XXXXXX). */
  reqCodigo(s: SolicitudCompra): string | null {
    const folio = s.origen?.folio;
    return folio != null ? 'REQ-' + String(folio).padStart(6, '0') : null;
  }

  closeCreate() {
    this.editandoId.set(null);
    this.createDrawerOpen.set(false);
  }

  addItem() {
    this.formItems.update((items) => [...items, NUEVO_OC_ITEM()]);
  }

  /** T8 — selección desde el picker: setea artículo + descripción automática (o modo Otro). */
  onArticuloSelect(index: number, sel: ArticuloPickerSelection) {
    this.formItems.update((items) =>
      items.map((item, i) => {
        if (i !== index) return item;
        const a = sel.articuloId ? this.articulos().find((x) => x.id === sel.articuloId) : undefined;
        return {
          ...item,
          articulo_id: sel.articuloId,
          esOtro: sel.esOtro,
          // Artículo del catálogo → descripción automática; Otro → conserva lo escrito.
          descripcion: a ? a.nombre : sel.esOtro ? item.descripcion : '',
        };
      }),
    );
  }

  /** CY24 (#24, D1) — selección desde el picker de Odoo: la línea nace "Otro"
   *  con la descripción del producto, pero guarda el producto completo (AT11)
   *  para vincularlo al renglón real una vez creada la OC (ver onSave). */
  onOdooProductoSelect(index: number, producto: OdooProductoCompra | null) {
    this.formItems.update((items) =>
      items.map((item, i) => {
        if (i !== index) return item;
        return {
          ...item,
          odoo_product: producto,
          articulo_id: null,
          esOtro: !producto,
          descripcion: producto ? producto.nombre : '',
        };
      }),
    );
  }

  /** E1/E5 — "Solicitar alta" desde el renglón: deja la solicitud en la bandeja
   *  de Compras (standalone, la OC todavía no existe) y la línea sigue como
   *  texto libre para no bloquear el borrador (E3). */
  async onOdooSolicitarAlta(index: number, terminoBuscado: string) {
    const item = this.formItems()[index];
    const descripcion = item.descripcion.trim() || terminoBuscado;
    try {
      await this.odooSolicitudesService.crear(descripcion, terminoBuscado);
      this.toast.success(this.i18n.t('Solicitud de alta enviada'), 'Compras la resolverá en "Productos por dar de alta en Odoo". Mientras tanto, guarda esta línea como texto libre.');
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo enviar la solicitud de alta'), e instanceof Error ? e.message : undefined);
      return;
    }
    this.formItems.update((items) =>
      items.map((it, i) => (i !== index ? it : { ...it, odoo_product: null, esOtro: true, descripcion })),
    );
  }

  removeItem(index: number) {
    this.formItems.update((items) => items.filter((_, i) => i !== index));
  }

  updateItem(index: number, field: keyof ItemRow, value: string | number) {
    this.formItems.update((items) =>
      items.map((item, i) => {
        if (i !== index) return item;
        const updated = { ...item, [field]: field === 'descripcion' ? value : Number(value) };
        return updated;
      }),
    );
  }

  /**
   * CY24 (#24, D7) — crear_orden_compra NO guarda `odoo_product`/`odoo_uom`/
   * `odoo_snapshot` (D7: su firma/INSERT no se tocan). Tras crear la OC, esta
   * función vincula cada renglón que traía un producto Odoo elegido con el
   * renglón real ya insertado. `orden_compra_items` no tiene una columna de
   * orden ni un correlation-id del cliente, así que el emparejamiento es por
   * (descripcion, cantidad, precio_unitario) — determinista para líneas únicas
   * y, en el caso raro de dos líneas idénticas, el resultado es indistinguible
   * de todas formas (misma descripción/cantidad/precio). Falla de vinculación
   * = aviso, nunca revierte la OC ya creada (ya existe, ya es válida sin esto).
   */
  /** W2 (DS-06) — si la obra tiene varias cuentas analíticas, guarda la elegida; un fallo no bloquea la OC (queda la principal). */
  private async guardarCuentaAnaliticaElegida(created: OrdenCompra): Promise<void> {
    const elegida = this.cuentaAnaliticaElegida();
    if (elegida == null || this.cuentasAnaliticas().length < 2) return;
    try {
      await this.ordenesService.elegirCuentaAnalitica(created.id, elegida);
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar la cuenta analítica elegida'), e instanceof Error ? e.message : undefined);
    }
  }

  private async vincularProductosOdooTrasCrear(validItems: ItemRow[], created: OrdenCompra): Promise<void> {
    const pendientes = validItems.filter((i) => i.odoo_product);
    if (pendientes.length === 0) return;
    const disponibles = [...(created.items ?? [])];
    const matchKey = (i: { descripcion: string; cantidad: number; precio_unitario: number }) =>
      `${i.descripcion}|${i.cantidad}|${i.precio_unitario}`;
    const tareas: Promise<void>[] = [];
    for (const item of pendientes) {
      const idx = disponibles.findIndex((d) => matchKey(d) === matchKey(item));
      if (idx === -1) continue;
      const [destino] = disponibles.splice(idx, 1);
      tareas.push(this.ordenesService.vincularProductoOdoo(destino.id!, item.odoo_product!));
    }
    const resultados = await Promise.allSettled(tareas);
    const fallos = resultados.filter((r) => r.status === 'rejected').length;
    if (fallos > 0) {
      this.toast.error(this.i18n.t('Algunos renglones no quedaron vinculados a Odoo'), 'La orden se creó igual; vincúlalos de nuevo desde el detalle.');
    }
  }

  async onProyectoCambiado() {
    this.cuentaAnaliticaElegida.set(null);
    this.cuentasAnaliticas.set([]);
    const id = this.form.value.proyecto_id;
    if (!id) return;
    try {
      this.cuentasAnaliticas.set(await this.ordenesService.cuentasAnaliticasProyecto(id));
    } catch {
      this.cuentasAnaliticas.set([]);
    }
  }

  async onSave() {
    this.form.markAllAsTouched();
    const items = this.formItems();
    // cantidad > 0 / precio_unitario > 0 also rejects NaN from a non-numeric
    // input (Number('abc') is NaN, and NaN > 0 is always false).
    const validItems = items.filter(
      (item) => item.descripcion.trim() && item.cantidad > 0 && item.precio_unitario > 0,
    );
    if (this.form.invalid || this.saving() || validItems.length === 0) return;

    const hasIncompleteLine = items.some(
      (item) => item.descripcion.trim() && (!(item.cantidad > 0) || !(item.precio_unitario > 0)),
    );
    if (hasIncompleteLine) {
      this.saveError.set(this.i18n.t('Cada línea necesita una cantidad y un precio unitario mayores que cero.'));
      return;
    }

    // Z6 — destino proyecto exige proyecto; oficina no lleva proyecto.
    if (this.destino() === 'proyecto' && !this.form.value.proyecto_id) {
      this.saveError.set(this.i18n.t('Selecciona el proyecto de destino (o cambia el destino a Oficina).'));
      return;
    }

    // BH8 — una OC directa (sin solicitud de procedencia) salta el control de la
    // requisición; se permite (compras de oficina), pero deja traza: motivo obligatorio.
    if (!this.editandoId() && !this.solicitudEnAtencion() && !(this.form.value.notas ?? '').trim()) {
      this.saveError.set(this.i18n.t('Esta es una orden directa (sin solicitud previa): indica el motivo en «Notas» para dejar traza.'));
      return;
    }

    this.saving.set(true);
    this.saveError.set('');

    const sub = this.subtotal();
    const imp = this.impuesto();
    const tot = this.total();
    const fv = this.form.value;

    const itemPayloads: Omit<OrdenCompraItem, 'id' | 'orden_id'>[] = validItems.map((item) => ({
      articulo_id: item.articulo_id,
      descripcion: item.descripcion,
      cantidad: item.cantidad,
      precio_unitario: item.precio_unitario,
      total: item.cantidad * item.precio_unitario,
    }));

    // EF3 — modo edición: una sola llamada atómica; el servidor recalcula totales y valida el estado.
    const editId = this.editandoId();
    if (editId) {
      try {
        const actualizada = await this.ordenesService.actualizar(
          editId,
          {
            proveedor_id: fv.proveedor_id!,
            proyecto_id: this.destino() === 'oficina' ? null : (fv.proyecto_id ?? null),
            fecha: fv.fecha!,
            fecha_entrega_esperada: fv.fecha_entrega_esperada ?? null,
            notas: fv.notas ?? null,
            destino: this.destino(),
            aplica_impuesto: this.aplicaImpuesto(),
          },
          validItems.map((i) => ({ id: i.id ?? null, articulo_id: i.articulo_id, descripcion: i.descripcion, cantidad: i.cantidad, precio_unitario: i.precio_unitario })),
        );
        await this.vincularProductosOdooTrasCrear(validItems.filter((i) => !i.id), actualizada);
        this.ordenes.update((list) => list.map((o) => (o.id === editId ? actualizada : o)));
        this.toast.success(this.i18n.t('Orden actualizada'), actualizada.numero);
        this.editandoId.set(null);
        this.createDrawerOpen.set(false);
      } catch (e: unknown) {
        this.saveError.set(e instanceof Error ? e.message : this.i18n.t('Error al guardar.'));
      } finally {
        this.saving.set(false);
      }
      return;
    }

    try {
      const creadoPor = this.userService.profile()?.id ?? null;
      const solicitud = this.solicitudEnAtencion();

      let created;
      if (solicitud) {
        // Atomic: creates the orden and marks the solicitud convertida in one transaction —
        // no window where an orden exists but the solicitud is still stuck at "pendiente".
        const ordenId = await this.solicitudesCompraService.aprobar(solicitud.id, {
          proveedor_id: fv.proveedor_id!,
          fecha: fv.fecha!,
          fecha_entrega_esperada: fv.fecha_entrega_esperada ?? null,
          subtotal: sub,
          impuesto: imp,
          total: tot,
          notas: fv.notas ?? null,
          items: itemPayloads,
        });
        created = await this.ordenesService.getById(ordenId);
        this.solicitudesPendientes.update((list) => list.filter((x) => x.id !== solicitud.id));
      } else {
        const payload: OrdenCompraPayload = {
          proveedor_id: fv.proveedor_id!,
          proyecto_id: this.destino() === 'oficina' ? null : (fv.proyecto_id ?? null),
          estado: 'borrador',
          fecha: fv.fecha!,
          fecha_entrega_esperada: fv.fecha_entrega_esperada ?? null,
          subtotal: sub,
          impuesto: imp,
          total: tot,
          notas: fv.notas ?? null,
          destino: this.destino(),
          aplica_impuesto: this.aplicaImpuesto(),
          es_prueba: this.esAdmin() && this.esPruebaOrden(),
        };
        created = await this.ordenesService.create(payload, itemPayloads, creadoPor);
      }
      await this.vincularProductosOdooTrasCrear(validItems, created);
      await this.guardarCuentaAnaliticaElegida(created);
      this.ordenes.update((list) => [created, ...list]);
      this.motion.momento('documento');

      this.createDrawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : this.i18n.t('Error al guardar.'));
    } finally {
      this.saving.set(false);
    }
  }

  // ── Detail drawer ────────────────────────────────────────
  async openDetail(orden: OrdenCompra) {
    this.detailDrawerOpen.set(true);
    this.detailOrden.set(orden);
    this.detailLoading.set(true);
    this.detailEntradas.set([]);
    try {
      const [full, entradas] = await Promise.all([
        this.ordenesService.getById(orden.id),
        this.entradasService.getByOrdenCompra(orden.id),
      ]);
      this.detailOrden.set(full);
      this.detailEntradas.set(entradas);
    } catch {
      // keep partial data
    } finally {
      this.detailLoading.set(false);
    }
  }

  closeDetail() {
    this.detailDrawerOpen.set(false);
    this.detailOrden.set(null);
    this.detailEntradas.set([]);
  }

  entradaTotal(entrada: EntradaInventario): number {
    return (entrada.detalle_entradas ?? []).reduce((acc, d) => acc + d.cantidad * (d.precio_unit ?? 0), 0);
  }

  // ── Estado ───────────────────────────────────────────────
  // DH14 — F0 confirmó que un renglón "sin artículo" SÍ tiene salida (botón
  // "Vincular artículo" en la tabla de reconciliación, QA-076b) pero el aviso de
  // bloqueo solo decía "Usa Registrar entrada de esta orden" — un renglón sin
  // artículo nunca se resuelve registrando una entrada (no hay a qué artículo
  // sumarla). El mensaje ahora nombra el renglón y dice QUÉ acción le toca.
  private describirRenglonesPendientes(): string {
    const pendientes = this.reconciliacion().filter((r) => r.estado !== 'completo');
    const sinArticulo = pendientes.filter((r) => r.estado === 'sin_articulo');
    const resto = pendientes.filter((r) => r.estado !== 'sin_articulo');
    const partes: string[] = [];
    if (sinArticulo.length) {
      const extra = sinArticulo.length > 1 ? ' ' + this.i18n.t('(y {n} más)', { n: sinArticulo.length - 1 }) : '';
      partes.push(this.i18n.t('"{descripcion}"{extra} no está vinculado a un artículo del catálogo — vincúlalo en la tabla de abajo ("Vincular artículo").', { descripcion: sinArticulo[0].descripcion, extra }));
    }
    if (resto.length) {
      const extra = resto.length > 1 ? ' ' + this.i18n.t('(y {n} más)', { n: resto.length - 1 }) : '';
      partes.push(this.i18n.t('"{descripcion}"{extra} todavía no tiene entrada registrada — usa "Registrar entrada de esta orden".', { descripcion: resto[0].descripcion, extra }));
    }
    return partes.join(' ') || this.i18n.t('Hay renglones sin recibir en el inventario.');
  }

  /** CT3c/DH14 — panel inline para el motivo de forzado (admin), sin `prompt()` nativo. */
  forzarRecibida = signal<{ orden: OrdenCompra; detalle: string } | null>(null);
  forzarMotivo = signal('');

  // DM-20 — el reporte de Soporte 28e423b1 (Raykler) mostró que el bloqueo de
  // "recibida" para quien NO es admin era un callejón sin salida: un toast con
  // texto nada más, sin botón que llevara a la acción correcta. Ahora es un
  // panel inline con el mismo detalle (DH14) y un botón que navega directo.
  bloqueoRecibida = signal<{ orden: OrdenCompra; detalle: string } | null>(null);

  async cambiarEstado(orden: OrdenCompra, estado: OrdenEstado) {
    // CT3c — el servidor igual lo valida, pero si ya sabemos que va a pedir
    // motivo (admin + reconciliación incompleta) se lo pedimos aquí para no
    // hacer un viaje al servidor solo para recibir el error y reintentar.
    if (estado === 'recibida' && this.reconciliacionIncompleta()) {
      const detalle = this.describirRenglonesPendientes();
      if (!this.esAdmin()) {
        this.bloqueoRecibida.set({ orden, detalle });
        return;
      }
      this.forzarMotivo.set('');
      this.forzarRecibida.set({ orden, detalle });
      return;
    }
    await this.aplicarCambioEstado(orden, estado, null);
  }

  cancelarBloqueoRecibida() {
    this.bloqueoRecibida.set(null);
  }

  irARegistrarEntradaDesdeBloqueo(orden: OrdenCompra) {
    this.bloqueoRecibida.set(null);
    this.irARegistrarEntrada(orden);
  }

  cancelarForzarRecibida() {
    this.forzarRecibida.set(null);
  }

  async confirmarForzarRecibida() {
    const pendiente = this.forzarRecibida();
    const motivo = this.forzarMotivo().trim();
    if (!pendiente || !motivo) return;
    this.forzarRecibida.set(null);
    await this.aplicarCambioEstado(pendiente.orden, 'recibida', motivo);
  }

  private async aplicarCambioEstado(orden: OrdenCompra, estado: OrdenEstado, motivo: string | null) {
    const prev = orden.estado;
    this.ordenes.update((list) =>
      list.map((o) => (o.id === orden.id ? { ...o, estado } : o)),
    );
    // also update detail if open
    if (this.detailOrden()?.id === orden.id) {
      this.detailOrden.update((o) => (o ? { ...o, estado } : null));
    }
    try {
      await this.ordenesService.updateEstado(orden.id, estado, motivo);
    } catch (e: unknown) {
      this.ordenes.update((list) =>
        list.map((o) => (o.id === orden.id ? { ...o, estado: prev } : o)),
      );
      if (this.detailOrden()?.id === orden.id) {
        this.detailOrden.update((o) => (o ? { ...o, estado: prev } : null));
      }
      this.toast.error(this.i18n.t('No se pudo cambiar el estado'), e instanceof Error ? e.message : undefined);
    }
  }

  // ── Helpers ──────────────────────────────────────────────
  estadoBadgeClass(estado: OrdenEstado): string {
    switch (estado) {
      case 'borrador': return 'sgc-badge sgc-badge--neutral';
      case 'aprobada': return 'sgc-badge sgc-badge--info';
      case 'recibida_parcial': return 'sgc-badge sgc-badge--warning';
      case 'recibida': return 'sgc-badge sgc-badge--success';
      case 'cancelada': return 'sgc-badge sgc-badge--danger';
    }
  }

  estadoLabel(estado: OrdenEstado): string {
    switch (estado) {
      case 'borrador': return 'Borrador';
      case 'aprobada': return 'Aprobada';
      case 'recibida_parcial': return 'Recibida parcial';
      case 'recibida': return 'Recibida';
      case 'cancelada': return 'Cancelada';
    }
  }

  nextEstados(current: OrdenEstado): OrdenEstado[] {
    return ESTADO_TRANSICIONES[current];
  }

  itemTotal(item: ItemRow): number {
    return item.cantidad * item.precio_unitario;
  }

  // ── Exportar Excel (OCs filtradas) ───────────────────────
  async exportarExcelOrdenes() {
    const rows = this.filtered().map((o) => ({
      Número: o.numero,
      Proveedor: o.proveedor?.nombre ?? '',
      Proyecto: o.proyecto?.nombre ?? '',
      Estado: this.estadoLabel(o.estado),
      Fecha: this.formatFecha(o.fecha),
      'Entrega esperada': o.fecha_entrega_esperada ? this.formatFecha(o.fecha_entrega_esperada) : '',
      Subtotal: o.subtotal,
      Impuesto: o.impuesto,
      Total: o.total,
    }));
    await exportarExcel('ordenes-compra', rows, 'Órdenes');
  }

  get f() {
    return this.form.controls;
  }
}
