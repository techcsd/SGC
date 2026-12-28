import { OdooApiService } from '../../../../shared/services/odoo-api.service';
import { cantidadesOdoo } from '../../../../shared/utils/diferencia-odoo.util';
import { Component, ChangeDetectionStrategy, inject, signal, computed, effect, OnInit } from '@angular/core';
import { renglonesCubiertos } from '../../../../shared/utils/cobertura-renglones.util';
import { nombreRenglonAvance } from './requisiciones-avance.util';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { ListaEstadoService } from '../../../../shared/services/lista-estado.service';
import { ConduceQrService } from '../../../../shared/services/conduce-qr.service';
import { SolicitudesMaterialService, RequisicionAvanceItem, ConduceSuelto, ConduceExternoSuelto, RequisicionCoberturaItem } from '../../../../shared/services/solicitudes-material.service';
import { MotionService } from '../../../../shared/services/motion.service';
import { BodegasService } from '../../../../shared/services/bodegas.service';
import { ArticulosService } from '../../../../shared/services/articulos.service';
import { CategoriasService } from '../../../../shared/services/categorias.service';
import { StockService } from '../../../../shared/services/stock.service';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { SolicitudMaterial, SolicitudMaterialItem, requisicionCodigo, solicitanteRolLabel } from '../../../../shared/models/solicitud.model';
import { Bodega } from '../../../../shared/models/bodega.model';
import { Articulo } from '../../../../shared/models/articulo.model';
import { Categoria } from '../../../../shared/models/categoria.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { modoDe, planAprobacion, resumenModos, textoResumen, validarAprobacion, validarPlan } from '../../../../shared/utils/requisicion-modo.util';
import { RequisicionItemsMapper, ReqItemMap } from '../../../../shared/ui/requisicion-items-mapper/requisicion-items-mapper';
import { FilterSelect } from '../../../../shared/ui/filter-select/filter-select';
import { UserPicker, UserPickerSelection } from '../../../../shared/ui/user-picker/user-picker';
import { ArticuloPicker } from '../../../../shared/ui/articulo-picker/articulo-picker';
import { formatFechaDisplay, formatFechaHoraDisplay, daysUntil, todayIso } from '../../../../shared/utils/fecha.util';
import { construirPdf } from '../../../../shared/utils/pdf-simple.util';
import { bloquesRequisicion, RequisicionPdfLinea } from '../../../../shared/utils/requisicion-pdf.util';
import { descargarBlob, nombreArchivoSeguro } from '../../../../shared/utils/descargar-archivo.util';
import { imprimirPdf } from '../../../../shared/utils/imprimir-pdf.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { humanizeError } from '../../../../shared/utils/friendly-error.util';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { OrdenTh } from '../../../../shared/ui/orden-th/orden-th';
import { OrdenColumna, compararConNulosAlFinal, leerOrdenGuardado, guardarOrden } from '../../../../shared/utils/orden-columnas.util';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

/** CS1 — columnas ordenables de la bandeja de requisiciones. */
export type ClaveOrdenReq = 'fecha' | 'necesidad' | 'folio' | 'obra' | 'estado';

// CX3.2 — snapshot de filtros recordado mientras la persona siga en Inventario
// (ver ListaEstadoService). Sin página (esta bandeja no pagina).
interface EstadoRequisiciones {
  fObra: string;
  fSolicitante: string;
  fEstado: string;
  fUrgencia: string;
  fDesde: string;
  fHasta: string;
  fArticulo: string;
  search: string;
  soloConNecesidad: boolean;
}

const ESTADO_BADGE: Record<string, string> = {
  pendiente: 'warning',
  aprobada: 'info',
  entregada: 'success',
  cerrada: 'success',
  rechazada: 'danger',
  // BA / Transporte v3 — despachos
  por_despachar: 'warning',
  parcial: 'info',
  completada: 'success',
  cancelada: 'danger',
};

// A2: "aprobada" = despachada en parte y con compra pendiente por el faltante.
const ESTADO_LABEL: Record<string, string> = {
  pendiente: 'Pendiente',
  aprobada: 'Aprobada (en compra)',
  entregada: 'Entregada',
  cerrada: 'Cerrada',
  rechazada: 'Rechazada',
  // BA / Transporte v3 — despachos
  por_despachar: 'Por despachar',
  parcial: 'Despacho parcial',
  completada: 'Completada',
  cancelada: 'Cancelada',
};

const hoy = () => new Date().toISOString().slice(0, 10);

/**
 * AS7 — Bandeja GLOBAL de requisiciones (todas las obras). Reusa el mismo
 * `getAll()` cuya RLS decide qué ve cada quien: los privilegiados
 * (`puede_ver_todas_requisiciones`) ven todo; el ingeniero solo lo suyo (aunque
 * ese perfil usa "Mis requisiciones"). Gestión (Aprobar/Rechazar) via los RPCs
 * existentes — el servidor valida quién puede hacer qué.
 */
@Component({
  selector: 'app-inventario-requisiciones',
  imports: [RouterLink, FormDrawer, Skeleton, RequisicionItemsMapper, FilterSelect, UserPicker, ArticuloPicker, StaggerDirective, OrdenTh, TranslatePipe],
  templateUrl: './requisiciones.html',
  styleUrl: './requisiciones.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Requisiciones implements OnInit {
  private service = inject(SolicitudesMaterialService);
  private motion = inject(MotionService);
  private bodegasService = inject(BodegasService);
  private articulosService = inject(ArticulosService);
  private categoriasService = inject(CategoriasService);
  private odooApi = inject(OdooApiService);
  private stockService = inject(StockService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private route = inject(ActivatedRoute);
  private listaEstado = inject(ListaEstadoService);
  private docQr = inject(ConduceQrService);
  /** DX7 — QR de la requisición (null si el interruptor `doc_qr_requisicion_activo` está apagado). */
  reqQr = signal<string | null>(null);
  // CX3.2 — clave de pantalla para recordar filtros mientras la persona siga en
  // Inventario (se limpia al cambiar de módulo o cerrar sesión).
  private readonly ESTADO_KEY = 'inventario.requisiciones';
  private restaurandoEstado = false;

  readonly formatFecha = formatFechaDisplay;
  // AT22 — created_at es timestamptz: fecha + hora exacta en lista y detalle.
  readonly formatTimestamp = formatFechaHoraDisplay;
  estadoBadge = (e: string) => ESTADO_BADGE[e] ?? 'neutral';
  estadoLabel = (e: string) => ESTADO_LABEL[e] ?? e;
  /** BV9 — etiqueta legible de la fase. */
  faseLabel = (f: string | null | undefined): string =>
    ({ pendiente: 'Pendiente', en_proceso: 'En proceso', completada: 'Completada', rechazada: 'Rechazada' } as Record<string, string>)[f ?? 'pendiente'] ?? 'Pendiente';

  requisiciones = signal<SolicitudMaterial[]>([]);
  bodegas = signal<Bodega[]>([]);
  loading = signal(true);
  error = signal('');

  // AT7 — catálogo para el mapeador de renglones (preselección + fuzzy + stock).
  articulos = signal<Articulo[]>([]);
  categorias = signal<Categoria[]>([]);
  stockMap = signal<Record<string, number>>({});
  /** Renglones ya mapeados al catálogo (emitidos por app-requisicion-items-mapper). */
  /** ED18 — resumen y regla del almacén según el modo de cada renglón. */
  resumenModos = computed(() => resumenModos(this.mappedItems()));
  todoCompra = computed(() => this.resumenModos().todoComprar);
  resumenAprobacion = computed(() => textoResumen(this.resumenModos()));
  /**
   * EF4 — «Enviar a compra lo que no alcance en el almacén». Desmarcada por defecto cuando ningún renglón está en
   * «Comprar» (así «solo almacén» nunca crea una compra por sorpresa); marcada por defecto si hay renglones «Comprar»
   * (flujo ED18). `null` = sin elección del aprobador todavía.
   */
  faltanteACompraElegido = signal<boolean | null>(null);
  faltanteACompra = computed(() => this.faltanteACompraElegido() ?? this.resumenModos().nComprar > 0);
  /** La casilla solo tiene sentido si algún renglón sale «Del almacén». */
  mostrarFaltanteACompra = computed(() => this.resumenModos().nDespachar > 0);
  /** EF4 — resumen exacto de lo que pasará al confirmar. */
  planAprobacion = computed(() => planAprobacion(this.mappedItems(), this.stockMap(), this.faltanteACompra()));
  planCantidad = (l: { cantidad: number }[]) => l.reduce((n, x) => n + x.cantidad, 0);
  /** ED18 — el enlace a la solicitud de compra solo se muestra a quien tiene Compras. */
  puedeVerCompras = computed(() => this.userService.puedeVerSubmodulo('compras.solicitudes'));

  mappedItems = signal<ReqItemMap[]>([]);

  /** ED18b — proveedor y fecha de entrega OPCIONALES al aprobar renglones a «Comprar» (puede que aún no haya respuesta). */
  proveedores = signal<{ id: string; nombre: string }[]>([]);
  proveedorCompraId = signal('');
  entregaCompra = signal('');
  /** Solo quien puede convertir solicitudes en OC (Compras/admin) ve la sección. */
  puedeCrearOc = computed(() => this.esAdmin() || this.userService.hasModulo('compras'));
  hayCompra = computed(() => this.resumenModos().nComprar > 0 || this.mappedItems().some((i) => i.cantidad > 0 && !i.articulo_id));

  // ── Filtros ──────────────────────────────────────────────
  fObra = signal('');
  fSolicitante = signal('');
  fEstado = signal('');
  fUrgencia = signal('');
  // BP6 — opciones del filtro de estado (chip + popover, filter-select).
  readonly estadoOpt = [
    { value: 'pendiente', label: 'Pendiente' },
    { value: 'aprobada', label: 'Aprobada (en compra)' },
    { value: 'entregada', label: 'Entregada' },
    { value: 'cerrada', label: 'Cerrada' },
    { value: 'rechazada', label: 'Rechazada' },
    { value: 'cancelada', label: 'Cancelada' },
  ];
  fDesde = signal('');
  fHasta = signal('');
  fArticulo = signal('');
  search = signal('');
  // BH1 — una prueba cancelada no debe parecer trabajo pendiente: ocultas por defecto.
  // BV10 — orden por defecto = por fecha de NECESIDAD (más próxima/vencida primero)
  // para priorizar por obra; se recuerda por dispositivo.
  // CS1 — ahora cualquier columna es ordenable (Fecha, Necesidad, Folio, Obra,
  // Estado), no solo Necesidad; migra el valor viejo ('reciente'/'necesidad').
  orden = signal<OrdenColumna<ClaveOrdenReq>>(
    leerOrdenGuardado<ClaveOrdenReq>(
      'sgc-req-orden',
      { reciente: { clave: 'fecha', dir: 'desc' }, necesidad: { clave: 'necesidad', dir: 'asc' } },
      { clave: 'necesidad', dir: 'asc' },
    ),
  );
  /** BY3 — vista principal: Activas (pendiente + en proceso) o Historial (completadas
   *  + rechazadas + canceladas). Por defecto Activas; recordada por dispositivo. */
  vistaTab = signal<'activas' | 'historial'>(
    (typeof localStorage !== 'undefined' && (localStorage.getItem('sgc-req-vista') as 'activas' | 'historial' | null)) || 'activas',
  );
  /** BY3 — sub-filtro dentro del Historial. */
  histSub = signal<'todas' | 'completada' | 'rechazada' | 'cancelada'>('todas');
  readonly histSubs = [
    { key: 'todas', label: 'Todas' },
    { key: 'completada', label: 'Completadas' },
    { key: 'rechazada', label: 'Rechazadas' },
    { key: 'cancelada', label: 'Canceladas' },
  ] as const;
  setVistaTab(v: 'activas' | 'historial') {
    this.vistaTab.set(v);
    try { localStorage.setItem('sgc-req-vista', v); } catch { /* ignore */ }
    if (v === 'activas') this.setOrden({ clave: 'necesidad', dir: 'asc' }); // Activas = por entrega más cercana.
  }
  setHistSub(s: 'todas' | 'completada' | 'rechazada' | 'cancelada') { this.histSub.set(s); }
  /** BY3 — ¿la requisición está cerrada (Historial)? completada/rechazada/cancelada. */
  private esHistorial(r: SolicitudMaterial): boolean {
    return r.estado === 'cancelada'
      || (r.fase ?? 'pendiente') === 'completada' || (r.fase ?? 'pendiente') === 'rechazada';
  }
  /** CS1 — recuerda el orden elegido (por dispositivo). */
  setOrden(v: OrdenColumna<ClaveOrdenReq>) { this.orden.set(v); guardarOrden('sgc-req-orden', v); }
  /** BY3 — conteos para las pestañas Activas / Historial (+ sub-filtros). */
  tabCount = computed(() => {
    const c = { activas: 0, historial: 0, completada: 0, rechazada: 0, cancelada: 0 };
    for (const r of this.requisiciones()) {
      const f = r.fase ?? 'pendiente';
      if (this.esHistorial(r)) {
        c.historial++;
        if (r.estado === 'cancelada') c.cancelada++;
        else if (f === 'completada') c.completada++;
        else if (f === 'rechazada') c.rechazada++;
      } else {
        c.activas++;
      }
    }
    return c;
  });
  // BO8 — solo requisiciones con fecha de necesidad fijada.
  soloConNecesidad = signal(false);
  /** BO8 — días hasta la fecha de necesidad (chip "faltan N / vencida"). */
  diasNecesidad = (f: string | null | undefined) => (f ? daysUntil(f) : null);

  // ── Detalle / gestión ────────────────────────────────────
  selected = signal<SolicitudMaterial | null>(null);
  drawerOpen = signal(false);
  mode = signal<'ver' | 'aprobar' | 'rechazar'>('ver');
  bodegaId = signal<string>('');
  /** EM16c — nombre del almacén de despacho elegido (rotula el stock de cada renglón). */
  bodegaNombre = computed(() => this.bodegas().find((b) => b.id === this.bodegaId())?.nombre ?? null);
  fecha = signal<string>(hoy());
  responsable = signal<string>('');
  // BR2 — usuario responsable enlazado (buscar por usuario, no texto libre).
  responsableId = signal<string | null>(null);
  observaciones = signal<string>('');
  rechazoNota = signal<string>('');
  saving = signal(false);
  actionError = signal('');

  // ── BA / Transporte v3 — despachos (avance + cierre/cancelación) ──────────
  avanceItems = signal<RequisicionAvanceItem[]>([]);
  cargandoAvance = signal(false);
  // BV4 — cobertura implícita del pedido abierto (movimientos que matchearon renglones).
  coberturaReq = signal<RequisicionCoberturaItem[]>([]);
  mostrarCancelar = signal(false);
  cancelarMotivo = signal('');
  // Vincular conduce suelto (rectificación)
  mostrarVincular = signal(false);
  conducesSueltos = signal<ConduceSuelto[]>([]);
  cargandoSueltos = signal(false);
  // CJ5 — vincular/crear un conduce EXTERNO desde la requisición.
  mostrarVincularExterno = signal(false);
  conducesExternosSueltos = signal<ConduceExternoSuelto[]>([]);
  cargandoExternos = signal(false);
  // Mirror (parcial) de sgc.puede_gestionar_requisicion: roles del set aprobado.
  // El autor/responsable también pueden (lo valida el servidor); el ingeniero de
  // campo común no ve estos botones.
  puedeGestionarReq = computed(() =>
    ['admin', 'logistica', 'coord_compras', 'jefe_ingenieros', 'tecnologia'].some((r) => this.userService.hasRole(r)),
  );

  /** Quién puede gestionar (mirror del gate del servidor). El ingeniero no llega aquí. */
  puedeGestionar = computed(() => this.userService.puedeVerTodasRequisiciones());

  // ── BH1 — la acción no se pinta si el guard la va a negar (4ª regla del checklist) ──
  /** Id del usuario en sesión (para saber si mira su propia requisición). */
  private miId = computed(() => this.userService.profile()?.id ?? null);
  /** El admin puentea el gate de autor. */
  esAdmin = computed(() => this.userService.hasRole('admin'));
  /** ¿El que mira es quien creó la requisición? */
  esAutor(s: SolicitudMaterial): boolean {
    const id = this.miId();
    return !!id && s.solicitante_id === id;
  }
  /**
   * "Gestionar" (aprobar / rechazar) = un tercero con módulo/rol; el autor
   * SOLO si tiene el permiso puntual requisicion_autoaprobar (CO4). Espejo
   * exacto de sgc.aprobar_requisicion/rechazar_solicitud_material, que lanzan
   * "No puedes aprobar/rechazar tu propia solicitud" si no se cumple.
   */
  puedeRechazar(s: SolicitudMaterial): boolean {
    return (
      this.puedeGestionar() &&
      s.estado === 'pendiente' &&
      (!this.esAutor(s) || this.esAdmin() || this.userService.puedeAutoaprobarRequisicion())
    );
  }
  /** Estados en los que una requisición todavía se puede cancelar (no cerrada/rechazada/entregada). */
  private readonly ESTADOS_CANCELABLES = ['pendiente', 'aprobada', 'por_despachar', 'parcial'];
  /**
   * "Disponer de lo mío" (cancelar) = el autor, un admin, o un gestor. Espejo de
   * sgc.puede_disponer_de_mi_requisicion (autor o admin) + regla BA6 de que un gestor
   * también puede cancelar.
   */
  puedeCancelar(s: SolicitudMaterial): boolean {
    return (
      (this.esAutor(s) || this.esAdmin() || this.puedeGestionarReq()) &&
      this.ESTADOS_CANCELABLES.includes(s.estado)
    );
  }

  obrasDisponibles = computed(() => {
    const map = new Map<string, string>();
    for (const r of this.requisiciones()) {
      if (r.proyecto_id) map.set(r.proyecto_id, r.proyecto?.nombre ?? '—');
    }
    return [...map.entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  solicitantesDisponibles = computed(() => {
    const map = new Map<string, string>();
    for (const r of this.requisiciones()) {
      if (r.solicitante_id) map.set(r.solicitante_id, this.solicitanteNombre(r));
    }
    return [...map.entries()]
      .map(([id, nombre]) => ({ id, nombre }))
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  /**
   * BS1 (regla 16) — el select de "Almacén de despacho" ofrece TODOS los almacenes
   * activos que el rol puede leer, no solo el de la obra: la conveniencia es el
   * PRESELECCIONADO (Central), nunca el filtro. Orden: Central (`es_central`) →
   * el de la obra de la requisición → resto por nombre.
   */
  bodegasDespacho = computed(() => {
    const pid = this.selected()?.proyecto_id ?? null;
    const rank = (b: Bodega): number => {
      if (b.es_central) return 0;
      if (pid && b.proyecto_id === pid) return 1;
      return 2;
    };
    return [...this.bodegas()].sort(
      (a, b) => rank(a) - rank(b) || a.nombre.localeCompare(b.nombre),
    );
  });

  /** BS1 — stock por almacén cacheado (renglones cubiertos n/N en cada opción). */
  private stockCache = signal<Record<string, Record<string, number>>>({});

  /** Renglones del pedido abierto (fuente de la cobertura, estable al abrir). */
  private renglonesPedido = computed(() => this.selected()?.items ?? []);

  /** BS1 — "renglones cubiertos n/N" de un almacén: n = renglones con artículo del
   *  catálogo cuyo stock en ese almacén alcanza la cantidad; N = total de renglones. */
  cobertura(bodegaId: string): { n: number; N: number } | null {
    const stock = this.stockCache()[bodegaId];
    const renglones = this.renglonesPedido();
    const N = renglones.length;
    if (!stock || N === 0) return null;
    // EB8: cuenta el artículo elegido para despachar (articulo_despacho_id), no solo el de origen.
    const n = renglonesCubiertos(renglones, stock);
    return { n, N };
  }

  coberturaLabel(bodegaId: string): string {
    const c = this.cobertura(bodegaId);
    return c ? ` — cubre ${c.n}/${c.N}` : '';
  }

  /** Carga (y cachea) el stock de un almacén para calcular su cobertura. */
  private async cargarStockBodega(bodegaId: string): Promise<void> {
    if (!bodegaId || this.stockCache()[bodegaId]) return;
    try {
      const map = await this.stockService.getMapByBodega(bodegaId);
      this.stockCache.update((c) => ({ ...c, [bodegaId]: map }));
    } catch {
      /* best-effort: sin cobertura para ese almacén, no rompe el picker */
    }
  }

  /** EI12 — «0 aquí» no es «no hay»: dice dónde SÍ hay existencia de ese artículo (otros almacenes ya cargados). */
  hayEnOtros = (articuloId: string | null): string | null => {
    if (!articuloId) return null;
    const actual = this.bodegaId();
    const partes: string[] = [];
    for (const b of this.bodegasDespacho()) {
      if (b.id === actual) continue;
      const q = this.stockCache()[b.id]?.[articuloId] ?? 0;
      if (q > 0) partes.push(`${q} en ${b.nombre}`);
    }
    return partes.length ? partes.slice(0, 3).join(' · ') : null;
  };

  /** BS1 — precarga perezosa de la cobertura de todos los almacenes al abrir el select. */
  precargarCoberturas(): void {
    for (const b of this.bodegasDespacho()) void this.cargarStockBodega(b.id);
  }

  pendientesCount = computed(
    () => this.requisiciones().filter((r) => r.estado === 'pendiente').length,
  );

  hasActiveFilters = computed(
    () =>
      !!this.fObra() ||
      !!this.fSolicitante() ||
      !!this.fEstado() ||
      !!this.fUrgencia() ||
      !!this.fDesde() ||
      !!this.fHasta() ||
      !!this.fArticulo() ||
      !!this.search() ||
      this.soloConNecesidad(),
  );

  filtered = computed(() => {
    const obra = this.fObra();
    const sol = this.fSolicitante();
    const est = this.fEstado();
    const urg = this.fUrgencia();
    const desde = this.fDesde();
    const hasta = this.fHasta();
    const art = this.fArticulo().trim().toLowerCase();
    const q = this.search().trim().toLowerCase();

    const soloNec = this.soloConNecesidad();

    return this.requisiciones().filter((r) => {
      // BY3 — Activas (pendiente/en_proceso) vs Historial (completada/rechazada/cancelada).
      const enHist = this.esHistorial(r);
      if (this.vistaTab() === 'activas') {
        if (enHist) return false;
      } else {
        if (!enHist) return false;
        const sub = this.histSub();
        if (sub === 'cancelada' && r.estado !== 'cancelada') return false;
        if (sub === 'completada' && !(r.estado !== 'cancelada' && (r.fase ?? 'pendiente') === 'completada')) return false;
        if (sub === 'rechazada' && !(r.estado !== 'cancelada' && (r.fase ?? 'pendiente') === 'rechazada')) return false;
      }
      if (soloNec && !r.fecha_necesidad) return false; // BO8
      if (obra && r.proyecto_id !== obra) return false;
      if (sol && r.solicitante_id !== sol) return false;
      if (est && r.estado !== est) return false;
      if (urg && r.urgencia !== urg) return false;
      // created_at es ISO; comparo por prefijo YYYY-MM-DD para no romper zonas horarias.
      const fecha = (r.created_at ?? '').slice(0, 10);
      if (desde && fecha < desde) return false;
      if (hasta && fecha > hasta) return false;
      if (art && !(r.items ?? []).some((i) => (i.descripcion ?? '').toLowerCase().includes(art)))
        return false;
      if (q) {
        const hay = [
          r.proyecto?.nombre,
          r.solicitante?.nombre,
          r.notas,
          ...(r.items ?? []).map((i) => i.descripcion),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  });

  // BO8 (§E-7) — vista de la bandeja: lista, por semana, o rejilla mensual (BO8 mes).
  vista = signal<'lista' | 'semana' | 'mes'>('lista');

  // BO8 (mes) — mes de referencia (YYYY-MM). Navegación ‹ mes ›.
  readonly DIAS_ABREV = ['Do', 'Lu', 'Ma', 'Mi', 'Ju', 'Vi', 'Sa'];
  mesRef = signal<string>(todayIso().slice(0, 7));
  private pad2(n: number): string { return String(n).padStart(2, '0'); }

  mesLabel = computed(() => {
    const [y, m] = this.mesRef().split('-').map(Number);
    const meses = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre'];
    return `${meses[m - 1]} ${y}`;
  });

  cambiarMes(delta: number) {
    const [y, m] = this.mesRef().split('-').map(Number);
    const idx = (m - 1) + delta;
    const ny = y + Math.floor(idx / 12);
    const nm = ((idx % 12) + 12) % 12;
    this.mesRef.set(`${ny}-${this.pad2(nm + 1)}`);
  }

  /** BO8 (mes) — rejilla de 6×7 celdas del mes; cada día lista sus requisiciones por
   *  fecha_necesidad. Sin `new Date(dateOnly)` para las fechas de datos (se comparan por
   *  string YYYY-MM-DD); el grid se arma con el constructor numérico de Date (sin TZ). */
  calendario = computed(() => {
    const [y, m] = this.mesRef().split('-').map(Number);
    const startDow = new Date(y, m - 1, 1).getDay();
    const daysInMonth = new Date(y, m, 0).getDate();
    const hoy = todayIso();
    const byDay = new Map<string, SolicitudMaterial[]>();
    for (const r of this.filtered()) {
      if (!r.fecha_necesidad) continue;
      const key = r.fecha_necesidad.slice(0, 10);
      (byDay.get(key) ?? byDay.set(key, []).get(key)!).push(r);
    }
    const cells: { key: string; dayNum: number | null; inMonth: boolean; hoy: boolean; items: SolicitudMaterial[] }[] = [];
    for (let i = 0; i < 42; i++) {
      const dayNum = i - startDow + 1;
      const inMonth = dayNum >= 1 && dayNum <= daysInMonth;
      const key = inMonth ? `${y}-${this.pad2(m)}-${this.pad2(dayNum)}` : '';
      cells.push({ key, dayNum: inMonth ? dayNum : null, inMonth, hoy: key === hoy, items: inMonth ? (byDay.get(key) ?? []) : [] });
    }
    return cells;
  });

  /** BO8 (mes) — requisiciones sin fecha de necesidad (cajón debajo de la rejilla). */
  sinFechaMes = computed(() => this.filtered().filter((r) => !r.fecha_necesidad));

  /**
   * BO8 (§E-7) — agrupa lo filtrado en cubos por proximidad de la fecha de necesidad:
   * Vencidas / Esta semana / Próxima semana / Más adelante / Sin fecha. Usa daysUntil
   * (parte el string, sin `new Date(dateOnly)`), no matemática de calendario.
   */
  grupos = computed(() => {
    const buckets: { key: string; titulo: string; orden: number; items: SolicitudMaterial[] }[] = [
      { key: 'vencidas', titulo: 'Vencidas', orden: 0, items: [] },
      { key: 'semana', titulo: 'Esta semana', orden: 1, items: [] },
      { key: 'proxima', titulo: 'Próxima semana', orden: 2, items: [] },
      { key: 'adelante', titulo: 'Más adelante', orden: 3, items: [] },
      { key: 'sinfecha', titulo: 'Sin fecha de necesidad', orden: 4, items: [] },
    ];
    const by = new Map(buckets.map((b) => [b.key, b]));
    for (const r of this.filtered()) {
      const fn = r.fecha_necesidad;
      let key: string;
      if (!fn) key = 'sinfecha';
      else {
        const d = daysUntil(fn);
        key = d < 0 ? 'vencidas' : d <= 6 ? 'semana' : d <= 13 ? 'proxima' : 'adelante';
      }
      by.get(key)!.items.push(r);
    }
    // Dentro de cada cubo, la más próxima/vencida primero; las sin fecha por reciente.
    for (const b of buckets) {
      if (b.key === 'sinfecha') continue;
      b.items.sort((a, c) => ((a.fecha_necesidad ?? '') < (c.fecha_necesidad ?? '') ? -1 : 1));
    }
    return buckets.filter((b) => b.items.length);
  });

  /** CS1 — orden aplicado sobre lo filtrado, por la columna elegida (Fecha,
   *  Necesidad, Folio, Obra, Estado); nulos siempre al final. No muta el array
   *  de la señal (copia con [...]). */
  ordenadas = computed(() => {
    const rows = this.filtered();
    // BY3 — Historial: lo más recientemente cerrado primero (created_at desc = orden del getAll).
    if (this.vistaTab() === 'historial') return rows;
    const o = this.orden();
    return [...rows].sort((a, b) => {
      switch (o.clave) {
        case 'fecha':
          return compararConNulosAlFinal(a.created_at, b.created_at, o.dir, (x, y) => (x < y ? -1 : x > y ? 1 : 0));
        case 'necesidad':
          return compararConNulosAlFinal(a.fecha_necesidad, b.fecha_necesidad, o.dir, (x, y) => (x < y ? -1 : x > y ? 1 : 0));
        case 'folio':
          return compararConNulosAlFinal(a.folio, b.folio, o.dir, (x, y) => x - y);
        case 'obra':
          return compararConNulosAlFinal(a.proyecto?.nombre, b.proyecto?.nombre, o.dir, (x, y) => x.localeCompare(y));
        case 'estado':
          return compararConNulosAlFinal(this.estadoLabel(a.estado), this.estadoLabel(b.estado), o.dir, (x, y) => x.localeCompare(y));
        default:
          return 0;
      }
    });
  });

  constructor() {
    // CX3.2 — estos filtros se setean directo desde la plantilla (sin setters
    // dedicados); un effect() los guarda sin tocar cada binding. `restaurandoEstado`
    // evita que la restauración inicial en ngOnInit se guarde a sí misma de más.
    effect(() => {
      const estado: EstadoRequisiciones = {
        fObra: this.fObra(),
        fSolicitante: this.fSolicitante(),
        fEstado: this.fEstado(),
        fUrgencia: this.fUrgencia(),
        fDesde: this.fDesde(),
        fHasta: this.fHasta(),
        fArticulo: this.fArticulo(),
        search: this.search(),
        soloConNecesidad: this.soloConNecesidad(),
      };
      if (!this.restaurandoEstado) this.listaEstado.guardar(this.ESTADO_KEY, estado);
    });
  }

  async ngOnInit() {
    // CX3.2 — restaura filtros si la persona ya estaba en esta pantalla dentro del
    // mismo módulo; el deep-link ?obra= (si viene) gana sobre lo recordado.
    const obraParam = this.route.snapshot.queryParamMap.get('obra');
    if (obraParam) {
      this.fObra.set(obraParam);
    } else {
      const guardado = this.listaEstado.obtener<EstadoRequisiciones>(this.ESTADO_KEY);
      if (guardado) {
        this.restaurandoEstado = true;
        this.fObra.set(guardado.fObra);
        this.fSolicitante.set(guardado.fSolicitante);
        this.fEstado.set(guardado.fEstado);
        this.fUrgencia.set(guardado.fUrgencia);
        this.fDesde.set(guardado.fDesde);
        this.fHasta.set(guardado.fHasta);
        this.fArticulo.set(guardado.fArticulo);
        this.search.set(guardado.search);
        this.soloConNecesidad.set(guardado.soloConNecesidad);
        this.restaurandoEstado = false;
      }
    }
    await this.loadAll();
    // AS6 — deep-link desde el email (?req=<id>): abre directamente esa requisición.
    const reqId = this.route.snapshot.queryParamMap.get('req');
    if (reqId) {
      const it = this.requisiciones().find((r) => r.id === reqId);
      if (it) this.abrir(it);
    }
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [reqs, bodegas, articulos, categorias, dir] = await Promise.all([
        this.service.getAll(),
        this.bodegasService.getAll(),
        this.articulosService.getAll(),
        this.categoriasService.getAll(),
        this.service.usuariosDirectorio().catch(() => new Map<string, { nombre: string; roles: string[] }>()),
      ]);
      // BF6 — resuelve el solicitante por directorio (SECURITY DEFINER) para que
      // nunca salga "Solicitante: —" cuando la RLS de usuarios oculta la fila.
      for (const r of reqs) {
        const u = r.solicitante_id ? dir.get(r.solicitante_id) : undefined;
        if (u) r.solicitante_nombre_dir = u.nombre;
      }
      this.requisiciones.set(reqs);
      this.bodegas.set(bodegas.filter((b) => b.activo !== false));
      this.articulos.set(articulos.filter((a) => a.activo));
      this.categorias.set(categorias);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar las requisiciones.');
    } finally {
      this.loading.set(false);
    }
  }

  /** AT7 — carga el stock del almacén elegido (para decidir despacho vs compra). */
  // ── BV11 — editar la fecha de necesidad (solicitante / inventario / flota) ──
  editandoFecha = signal(false);
  nuevaFecha = signal('');
  motivoFecha = signal('');
  puedeEditarFecha = (r: SolicitudMaterial | null): boolean => !!r && r.fase !== 'completada' && r.fase !== 'rechazada';
  abrirEditarFecha() {
    const r = this.selected();
    if (!r) return;
    this.nuevaFecha.set(r.fecha_necesidad ? r.fecha_necesidad.slice(0, 10) : '');
    this.motivoFecha.set('');
    this.editandoFecha.set(true);
  }
  async guardarNuevaFecha() {
    const r = this.selected();
    const f = this.nuevaFecha();
    if (!r || !f) return;
    try {
      await this.service.setFechaNecesidad(r.id, f, this.motivoFecha().trim() || null);
      this.toast.success(this.i18n.t('Fecha de necesidad actualizada'));
      this.editandoFecha.set(false);
      await this.loadAll();
      this.selected.set(this.requisiciones().find((x) => x.id === r.id) ?? null);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo cambiar la fecha'), e instanceof Error ? e.message : undefined);
    }
  }

  /** EM16c — lo que dice Odoo AHORA para el almacén elegido (solo para avisar si difiere). */
  stockOdoo = signal<Record<string, number>>({});
  private claveOdoo = '';

  private async compararConOdoo(): Promise<void> {
    const bodegaId = this.bodegaId();
    const ids = [...new Set(this.mappedItems().map((i) => i.articulo_id).filter((x): x is string => !!x))].sort();
    const clave = `${bodegaId}|${ids.join(',')}`;
    if (clave === this.claveOdoo) return;
    this.claveOdoo = clave;
    this.stockOdoo.set({});
    if (!bodegaId || !ids.length) return;
    try {
      const r = await this.odooApi.disponibleBodega(bodegaId, ids);
      if (clave === this.claveOdoo) this.stockOdoo.set(cantidadesOdoo(r.data));
    } catch {
      /* sin respuesta de Odoo no hay aviso */
    }
  }

  private async loadStock(bodegaId: string): Promise<void> {
    if (!bodegaId) { this.stockMap.set({}); return; }
    try {
      const map = await this.stockService.getMapByBodega(bodegaId);
      this.stockCache.update((c) => ({ ...c, [bodegaId]: map })); // BS1 — reutiliza para la cobertura
      // Hotfix 30-nov (reporte de Raykler: «Stock: 4 u» con Bodega Central elegida, hay 26): loadStock se dispara al abrir
      // (almacén por defecto) y otra vez al elegir otro almacén; si la respuesta del primero llegaba DESPUÉS, pisaba el
      // stock del almacén ya elegido. Solo se pinta si el almacén sigue siendo el elegido.
      if (bodegaId === this.bodegaId()) this.stockMap.set(map);
    } catch {
      if (bodegaId === this.bodegaId()) this.stockMap.set({});
    }
  }

  /** Cambia el almacén de despacho y refresca el stock por renglón. */
  onBodegaAprob(id: string) {
    this.bodegaId.set(id);
    void this.loadStock(id);
    void this.compararConOdoo();
    this.precargarCoberturas(); // EI12 — para poder decir dónde sí hay existencia
  }

  itemsCount(r: SolicitudMaterial): number {
    return (r.items ?? []).length;
  }

  // CX3.4 — el renglón muestra SIEMPRE el artículo vinculado (el que trae desde el
  // origen, o el que se eligió al aprobar un renglón LIBRE vía articulo_despacho_id/
  // CJ7); el texto libre que escribió quien pidió queda como detalle pequeño
  // ("pidió: …") en vez de perderse detrás de la descripción original.
  articuloVinculado(i: SolicitudMaterialItem): string | null {
    return i.articulo_despacho?.nombre ?? i.articulo?.nombre ?? null;
  }

  /** Avance de despacho: nombre del artículo vinculado (o el texto original). */
  nombreAvance(a: RequisicionAvanceItem): string {
    return nombreRenglonAvance(a, this.selected()?.items ?? []);
  }

  pidioTexto(i: SolicitudMaterialItem): string | null {
    const vinculado = this.articuloVinculado(i);
    if (!vinculado) return null;
    const pidio = (i.descripcion ?? '').trim();
    return pidio && pidio.toLowerCase() !== vinculado.trim().toLowerCase() ? pidio : null;
  }

  // BC4 — código citable (REQ-XXXXXX) y rol del solicitante para el contexto.
  codigo(r: SolicitudMaterial): string {
    return requisicionCodigo(r);
  }
  rolSolicitante(r: SolicitudMaterial): string {
    return solicitanteRolLabel(r);
  }
  /** BF6 — nombre del solicitante robusto: embed → directorio → '—'. */
  solicitanteNombre(r: SolicitudMaterial): string {
    return r.solicitante?.nombre ?? r.solicitante_nombre_dir ?? '—';
  }

  // BR2 — el picker de responsable emite {usuario_id, nombre}.
  onResponsablePicked(sel: UserPickerSelection) {
    this.responsableId.set(sel.usuario_id);
    this.responsable.set(sel.nombre);
  }

  // ── Detalle ───────────────────────────────────────────────
  // EM14 — órdenes de compra de Odoo vinculadas a la requisición abierta
  ordenesOc = signal<{ orden: string; vinculada_en: string; nota: string | null }[]>([]);
  nuevaOc = signal('');

  private async cargarOc(id: string) {
    this.ordenesOc.set([]);
    try { const o = await this.service.ordenesOc(id); if (this.selected()?.id === id) this.ordenesOc.set(o); } catch { /* sin permiso: la sección queda vacía */ }
  }

  async vincularOc() {
    const s = this.selected();
    const nums = this.nuevaOc().split(/[\s,;]+/).map((x) => x.trim()).filter(Boolean);
    if (!s || !nums.length) return;
    try {
      await this.service.vincularOc(s.id, nums);
      this.nuevaOc.set('');
      await this.cargarOc(s.id);
      this.toast.success(this.i18n.t('Orden vinculada'), '');
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo vincular'), e instanceof Error ? e.message : '');
    }
  }

  async desvincularOc(orden: string) {
    const s = this.selected();
    if (!s) return;
    try { await this.service.desvincularOc(s.id, orden); await this.cargarOc(s.id); } catch (e) { this.toast.error(this.i18n.t('No se pudo quitar'), e instanceof Error ? e.message : ''); }
  }

  abrir(r: SolicitudMaterial) {
    this.selected.set(r);
    void this.cargarOc(r.id);
    this.reqQr.set(null);
    this.docQr.qrDocDataUrl('requisicion', r.id).then((q) => { if (this.selected()?.id === r.id) this.reqQr.set(q); }).catch(() => {});
    this.mode.set('ver');
    this.actionError.set('');
    this.rechazoNota.set('');
    this.responsable.set('');
    this.responsableId.set(null);
    this.observaciones.set('');
    this.fecha.set(hoy());
    // BS1 (regla 16) — preselección por conveniencia (Central si cubre ≥1 renglón;
    // si no, la de la obra), pero el select ofrece TODOS los almacenes.
    this.stockMap.set({});
    void this.preseleccionarBodega(r);
    this.mostrarCancelar.set(false);
    this.cancelarMotivo.set('');
    this.mostrarVincular.set(false);
    this.drawerOpen.set(true);
    void this.cargarAvance(r.id);
    void this.cargarCobertura(r.id);
  }

  cerrar() {
    this.drawerOpen.set(false);
  }

  /**
   * BS1 — preselecciona el almacén de despacho por conveniencia sin ESCONDER el
   * resto (regla 16): Central si cubre ≥1 renglón del pedido; si no, la de la obra;
   * si no hay ninguna, la primera de la lista. El usuario puede cambiarlo.
   */
  private async preseleccionarBodega(r: SolicitudMaterial): Promise<void> {
    const pid = r.proyecto_id ?? null;
    const lista = this.bodegasDespacho();
    const central = lista.find((b) => b.es_central) ?? null;
    const obra = pid ? lista.find((b) => b.proyecto_id === pid) ?? null : null;
    // Provisional inmediato para que el select no quede vacío mientras carga el stock.
    const provisional = central ?? obra ?? lista[0] ?? null;
    if (provisional) this.onBodegaAprob(provisional.id);
    // Refina con la cobertura real: Central si cubre ≥1; si no, la de la obra.
    await Promise.all(
      [central?.id, obra?.id]
        .filter((id): id is string => !!id)
        .map((id) => this.cargarStockBodega(id)),
    );
    if (central && obra) {
      const cov = this.cobertura(central.id);
      if (cov && cov.n === 0) this.onBodegaAprob(obra.id);
    }
  }

  // ── EF6 — imprimir / descargar la requisición ───────────────────────────────
  readonly generandoPdf = signal(false);

  /** Arma el PDF de la requisición abierta (renglones con avance si ya se cargó; si no, los pedidos). */
  private pdfRequisicion(s: SolicitudMaterial): Blob {
    const conAvance = !this.cargandoAvance() && this.avanceItems().length > 0;
    const lineas: RequisicionPdfLinea[] = conAvance
      ? this.avanceItems().filter((a) => a.estado !== 'cancelada').map((a) => ({
          descripcion: a.descripcion, unidad: a.unidad, talla: a.talla, solicitado: a.solicitado, despachado: a.despachado, pendiente: a.pendiente,
        }))
      : (s.items ?? []).map((i) => ({
          descripcion: i.articulo_despacho?.nombre ?? i.articulo?.nombre ?? i.descripcion, unidad: i.unidad, talla: i.talla ?? null,
          solicitado: i.cantidad, despachado: 0, pendiente: i.cantidad,
        }));
    const pdf = construirPdf(
      bloquesRequisicion({
        solicitud: s,
        estadoLabel: this.i18n.t(this.estadoLabel(s.estado)),
        almacen: this.bodegas().find((b) => b.id === s.bodega_id)?.nombre ?? null,
        lineas,
        fechaCreada: this.formatFecha(s.created_at),
        fechaNecesidad: s.fecha_necesidad ? this.formatFecha(s.fecha_necesidad) : null,
      }),
      `Requisicion ${this.codigo(s)}`,
    );
    return new Blob([pdf as BlobPart], { type: 'application/pdf' });
  }

  descargarPdf(s: SolicitudMaterial) {
    if (this.generandoPdf()) return;
    this.generandoPdf.set(true);
    try {
      descargarBlob(this.pdfRequisicion(s), nombreArchivoSeguro(`requisicion-${this.codigo(s)}`, 'pdf'));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo generar el PDF'), e instanceof Error ? e.message : undefined);
    } finally {
      this.generandoPdf.set(false);
    }
  }

  /** «Imprimir»: el PDF se abre en un marco oculto y se manda a imprimir (la página de la lista no se imprime entera). */
  imprimir(s: SolicitudMaterial) {
    if (this.generandoPdf()) return;
    this.generandoPdf.set(true);
    try {
      imprimirPdf(this.pdfRequisicion(s));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo generar el PDF'), e instanceof Error ? e.message : undefined);
    } finally {
      this.generandoPdf.set(false);
    }
  }

  // ── BA / Transporte v3 — despachos ─────────────────────────────────────────
  async cargarAvance(id: string) {
    this.avanceItems.set([]);
    this.cargandoAvance.set(true);
    try {
      this.avanceItems.set(await this.service.avance(id));
    } catch {
      /* avance vacío no es error */
    } finally {
      this.cargandoAvance.set(false);
    }
  }

  /** BV4 — score (0-1) a porcentaje entero para la etiqueta de match por nombre. */
  pctScore(score: number): number {
    return Math.round(score * 100);
  }

  /** BV4 — carga la cobertura implícita (movimientos que matchearon renglones). */
  async cargarCobertura(id: string) {
    this.coberturaReq.set([]);
    try {
      this.coberturaReq.set(await this.service.cobertura(id));
    } catch {
      /* sin cobertura no es error */
    }
  }

  /** BV4 — deshacer un match dudoso; recarga avance + cobertura (el pendiente sube solo). */
  async desvincularCobertura(c: RequisicionCoberturaItem) {
    const s = this.selected();
    if (!s || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.desvincularCobertura(c.id);
      this.toast.success(this.i18n.t('Cobertura deshecha'));
      await this.cargarAvance(s.id);
      await this.cargarCobertura(s.id);
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudo desvincular.');
    } finally {
      this.saving.set(false);
    }
  }

  async cerrarRequisicion() {
    const s = this.selected();
    if (!s || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.cerrar(s.id);
      this.toast.success(this.i18n.t('Requisición cerrada'));
      this.drawerOpen.set(false);
      await this.loadAll();
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudo cerrar.');
    } finally {
      this.saving.set(false);
    }
  }

  /** BJ4 — quitar (cancelar) una línea de la requisición, con motivo, dejando el
   *  resto despachable. Recarga el avance para reflejar el nuevo pendiente/estado. */
  // DM-22 — reporte de Soporte c1102070 (Raykler): el prompt() nativo quedaba
  // FUERA del try/catch — si el navegador lo bloquea o lanza (ocurre en ciertos
  // navegadores/WebViews), la línea no se quitaba y no se mostraba ningún
  // error: parecía que el botón no hacía nada. Panel inline, como el resto
  // del módulo (nunca prompt() nativo).
  quitarLineaPendiente = signal<RequisicionAvanceItem | null>(null);
  quitarLineaMotivo = signal('');

  abrirQuitarLinea(item: RequisicionAvanceItem) {
    if (this.saving()) return;
    this.quitarLineaMotivo.set('');
    this.quitarLineaPendiente.set(item);
  }

  cancelarQuitarLinea() {
    this.quitarLineaPendiente.set(null);
  }

  async confirmarQuitarLinea() {
    const item = this.quitarLineaPendiente();
    const motivo = this.quitarLineaMotivo().trim();
    const s = this.selected();
    if (!item || !motivo || !s || this.saving()) return;
    this.quitarLineaPendiente.set(null);
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.cancelarItem(item.item_id, motivo);
      this.toast.success(this.i18n.t('Línea quitada'), 'El resto de la requisición sigue despachable.');
      await this.cargarAvance(s.id);
      await this.loadAll();
      this.selected.set(this.requisiciones().find((x) => x.id === s.id) ?? null);
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudo quitar la línea.');
    } finally {
      this.saving.set(false);
    }
  }

  // DT3 — cambiar el artículo de un renglón ya aprobado (antes no había forma: "hice los cambios y no se reemplazaron").
  cambiarArticuloPendiente = signal<RequisicionAvanceItem | null>(null);
  cambiarArticuloId = signal<string | null>(null);
  cambiarArticuloMotivo = signal('');

  abrirCambiarArticulo(item: RequisicionAvanceItem) {
    if (this.saving()) return;
    this.cambiarArticuloId.set(null);
    this.cambiarArticuloMotivo.set('');
    this.cambiarArticuloPendiente.set(item);
  }
  cancelarCambiarArticulo() { this.cambiarArticuloPendiente.set(null); }

  async confirmarCambiarArticulo() {
    const item = this.cambiarArticuloPendiente();
    const articuloId = this.cambiarArticuloId();
    const s = this.selected();
    if (!item || !articuloId || !s || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    try {
      const r = await this.service.reemplazarArticuloRenglon(item.item_id, articuloId, this.cambiarArticuloMotivo().trim() || null);
      this.cambiarArticuloPendiente.set(null);
      if (!r.cambiado) {
        this.toast.info(this.i18n.t('Sin cambios'), this.i18n.t('Ese ya es el artículo del renglón.'));
      } else if ((r.despachado_conservado ?? 0) > 0) {
        this.toast.success(this.i18n.t('Artículo cambiado'), this.i18n.t('Se conservó lo ya despachado; el cambio aplica a lo que falta.'));
      } else if (r.compra_ya_avanzo) {
        this.toast.warning(this.i18n.t('Artículo cambiado'), this.i18n.t('La compra de este faltante ya avanzó: avisa a Compras para que use el artículo nuevo.'));
      } else {
        this.toast.success(this.i18n.t('Artículo cambiado'), this.i18n.t('El renglón y su faltante en compra ya usan el artículo nuevo.'));
      }
      await this.cargarAvance(s.id);
      await this.loadAll();
      this.selected.set(this.requisiciones().find((x) => x.id === s.id) ?? null);
    } catch (e) {
      const msg = e instanceof Error ? e.message : this.i18n.t('No se pudo cambiar el artículo.');
      this.actionError.set(msg);
      // EM11.7 — el error también como aviso: dentro del panel de cambio no se veía y Raykler no sabía qué pasó.
      this.toast.error(this.i18n.t('No se pudo cambiar el artículo'), msg);
    } finally {
      this.saving.set(false);
    }
  }

  async confirmarCancelar() {
    const s = this.selected();
    if (!s || this.saving()) return;
    const motivo = this.cancelarMotivo().trim();
    if (!motivo) { this.actionError.set('El motivo de cancelación es obligatorio.'); return; }
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.cancelar(s.id, motivo);
      this.toast.success(this.i18n.t('Requisición cancelada'));
      this.drawerOpen.set(false);
      await this.loadAll();
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudo cancelar.');
    } finally {
      this.saving.set(false);
    }
  }

  async abrirVincular() {
    const s = this.selected();
    if (!s) return;
    this.mostrarVincular.set(true);
    this.cargandoSueltos.set(true);
    this.conducesSueltos.set([]);
    try {
      // Candidatos de la misma obra primero; si no hay, cualquiera sin vincular.
      let sueltos = await this.service.conducesSinVincular(s.proyecto_id);
      if (!sueltos.length) sueltos = await this.service.conducesSinVincular(null);
      this.conducesSueltos.set(sueltos);
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudieron cargar los conduces.');
    } finally {
      this.cargandoSueltos.set(false);
    }
  }

  async vincular(salidaId: string) {
    const s = this.selected();
    if (!s || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.vincularConduce(s.id, salidaId);
      this.toast.success(this.i18n.t('Conduce vinculado'), 'El avance ya cuenta este despacho.');
      this.mostrarVincular.set(false);
      await this.cargarAvance(s.id);
      // EL3.5 — en el panel de aprobación no se recarga la lista (se perdería lo mapeado): solo el avance.
      if (this.mode() !== 'aprobar') await this.loadAll();
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudo vincular.');
    } finally {
      this.saving.set(false);
    }
  }

  // ── CJ5 — conduce externo desde la requisición ──────────────────────────────
  async abrirVincularExterno() {
    const s = this.selected();
    if (!s) return;
    this.mostrarVincularExterno.set(true);
    this.cargandoExternos.set(true);
    this.conducesExternosSueltos.set([]);
    try {
      this.conducesExternosSueltos.set(await this.service.conducesExternosSinVincular(s.proyecto_id));
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudieron cargar los conduces externos.');
    } finally {
      this.cargandoExternos.set(false);
    }
  }

  async vincularExterno(conduceExternoId: string) {
    const s = this.selected();
    if (!s || this.saving()) return;
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.vincularConduceExterno(s.id, conduceExternoId);
      this.toast.success(this.i18n.t('Conduce externo vinculado'), 'El avance ya cuenta este despacho.');
      this.mostrarVincularExterno.set(false);
      await this.cargarAvance(s.id);
      await this.loadAll();
    } catch (e) {
      this.actionError.set(e instanceof Error ? e.message : 'No se pudo vincular.');
    } finally {
      this.saving.set(false);
    }
  }

  iniciarAprobar() {
    this.actionError.set('');
    void this.loadStock(this.bodegaId());
    this.proveedorCompraId.set('');
    this.entregaCompra.set('');
    this.faltanteACompraElegido.set(null);
    if (this.puedeCrearOc() && !this.proveedores().length) {
      void this.service.listarProveedoresActivos().then((p) => this.proveedores.set(p)).catch(() => undefined);
    }
    this.mode.set('aprobar');
  }

  /** AT7 — el mapeador emite los renglones ya resueltos al catálogo. */
  onItemsChange(items: ReqItemMap[]) {
    this.mappedItems.set(items);
    void this.compararConOdoo();
  }
  iniciarRechazar() {
    this.actionError.set('');
    this.mode.set('rechazar');
  }
  volverVer() {
    this.actionError.set('');
    this.mode.set('ver');
  }

  async confirmarAprobar() {
    const s = this.selected();
    if (!s || this.saving()) return;
    if (!this.fecha() && !this.todoCompra()) {
      this.actionError.set('Indica la fecha del despacho.');
      return;
    }
    const items = this.mappedItems();
    // ED18 — reglas por modo (util pura y probada): todo en cero solo bloquea si no hay renglón a
    // despachar NI a comprar; el almacén solo es obligatorio si algún renglón se despacha.
    const err = validarAprobacion(items, this.bodegaId(), this.faltanteACompra()) ?? validarPlan(this.planAprobacion());
    if (err) {
      this.actionError.set(err);
      return;
    }
    this.saving.set(true);
    this.actionError.set('');
    try {
      // AT7 — se envían los renglones YA mapeados al catálogo (preselección + fuzzy +
      // agregados por el aprobador). El servidor despacha lo que hay en stock y crea la
      // compra por el faltante y por los renglones que quedaron sin artículo.
      const res = await this.service.aprobarRequisicion(s.id, {
        bodega_id: this.todoCompra() ? null : this.bodegaId(),
        fecha: this.fecha(),
        responsable: this.responsable().trim() || null,
        responsable_id: this.responsableId(),
        observaciones: this.observaciones().trim() || null,
        // Solo renglones con cantidad (los en cero no se tramitan ahora; el servidor igual los salta).
        // item_id: enlaza el renglón a la compra (origen_item_id) y activa el tope DB9.
        items: items.filter((i) => i.cantidad > 0).map((i) => ({
          articulo_id: i.articulo_id,
          descripcion: i.descripcion,
          unidad: i.unidad,
          cantidad: i.cantidad,
          talla: i.talla ?? null,
          item_id: i.item_id ?? null,
          modo: modoDe(i),
        })),
        faltante_a_compra: this.faltanteACompra(),
      });
      const partes: string[] = [];
      const resumen = textoResumen(resumenModos(items));
      if (res.despachado_total > 0) partes.push(this.i18n.t('despacho generado'));
      let ocCreada = false;
      if (res.solicitud_compra_id && this.proveedorCompraId() && this.puedeCrearOc()) {
        // ED18b — la aprobación ya quedó hecha; si la OC falla, la solicitud sigue pendiente en Compras.
        try {
          const precios: Record<string, number | null> = {};
          for (const a of this.articulos()) precios[a.id] = a.precio_estimado;
          await this.service.crearOcDesdeSolicitudCompra(res.solicitud_compra_id, this.proveedorCompraId(), this.entregaCompra() || null, precios, hoy());
          ocCreada = true;
          partes.push(this.i18n.t('orden de compra en borrador creada'));
        } catch {
          this.toast.info(this.i18n.t('No se pudo crear la orden de compra'), this.i18n.t('La solicitud quedó pendiente en Compras para que la conviertan allí.'));
        }
      }
      if (res.solicitud_compra_id && !ocCreada) partes.push(this.i18n.t('solicitud de compra creada'));
      if ((res.pendiente_total ?? 0) > 0) partes.push(this.i18n.t('lo que no alcanzó queda pendiente en la requisición'));
      this.toast.success(
        this.i18n.t('Requisición aprobada'),
        [resumen, partes.join(' + ')].filter(Boolean).join(' — ') || undefined,
      );
      this.motion.momento('aprobado');
      await this.loadAll();
      if (res.solicitud_compra_id && this.puedeVerCompras()) {
        // ED18 — se queda en el detalle ya aprobado: ahí aparece «Ir a la solicitud de compra».
        this.selected.set(this.requisiciones().find((x) => x.id === s.id) ?? null);
        this.mode.set('ver');
      } else {
        this.drawerOpen.set(false);
      }
    } catch (e: unknown) {
      const msg = e instanceof Error ? humanizeError(e).mensaje : 'Error al aprobar la requisición.';
      this.actionError.set(msg);
      this.toast.error(this.i18n.t('No se pudo aprobar'), msg);
    } finally {
      this.saving.set(false);
    }
  }

  async confirmarRechazar() {
    const s = this.selected();
    if (!s || this.saving()) return;
    // DS-24: motivo obligatorio (el servidor también lo exige).
    if (this.rechazoNota().trim().length < 10) {
      this.actionError.set(this.i18n.t('El motivo del rechazo debe tener al menos 10 caracteres.'));
      return;
    }
    this.saving.set(true);
    this.actionError.set('');
    try {
      await this.service.rechazar(s.id, this.rechazoNota().trim());
      this.toast.info(this.i18n.t('Requisición rechazada'));
      this.drawerOpen.set(false);
      await this.loadAll();
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : 'Error al rechazar la requisición.';
      this.actionError.set(msg);
      this.toast.error(this.i18n.t('No se pudo rechazar'), msg);
    } finally {
      this.saving.set(false);
    }
  }

  // ── Filtros helpers ───────────────────────────────────────
  clearFilters() {
    this.fObra.set('');
    this.fSolicitante.set('');
    this.fEstado.set('');
    this.fUrgencia.set('');
    this.fDesde.set('');
    this.fHasta.set('');
    this.fArticulo.set('');
    this.search.set('');
    this.soloConNecesidad.set(false); // BO8
  }

  async exportar() {
    const rows = this.ordenadas().map((r) => ({
      Código: this.codigo(r),
      Fecha: this.formatFecha(r.created_at),
      Necesidad: r.fecha_necesidad ? this.formatFecha(r.fecha_necesidad) : '', // BO8
      Obra: r.proyecto?.nombre ?? '',
      Solicitante: this.solicitanteNombre(r) === '—' ? '' : this.solicitanteNombre(r),
      Rol: this.rolSolicitante(r),
      Urgencia: r.urgencia === 'urgente' ? 'Urgente' : 'Normal',
      Artículos: this.itemsCount(r),
      Estado: this.estadoLabel(r.estado),
      Notas: r.notas ?? '',
    }));
    await exportarExcel('requisiciones', rows);
  }
}
