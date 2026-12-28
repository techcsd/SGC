import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { ListaEstadoService } from '../../../../shared/services/lista-estado.service';
import { SalidasService } from '../../../../shared/services/salidas.service';
import { OdooApiService } from '../../../../shared/services/odoo-api.service';
import { mapaNombreSgcAOdoo } from '../../../../shared/utils/conduce-odoo.util';
import {
  ConduceListadoRow,
  ConduceBucket,
  SALIDA_ESTADO_LABELS,
  conduceNumero,
} from '../../../../shared/models/salida.model';
import { formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

type Tab = 'activos' | 'pendientes_entrega' | 'por_confirmar' | 'historico';

// CX3.2 — snapshot de filtros/pestaña/página que se recuerda mientras la persona
// siga en el módulo Inventario (ver ListaEstadoService).
interface EstadoConduces {
  tab: Tab;
  searchQuery: string;
  obraFilter: string;
  origenFilter: string;
  choferFilter: string;
  responsableFilter: string;
  desde: string;
  hasta: string;
  currentPage: number;
}

const FASE_LABELS: Record<string, string> = {
  emitido: 'Emitido',
  en_transito: 'En tránsito',
  entregando: 'Entregando',
  entregado: 'Entregado',
  pendiente_firma: 'Pendiente de firma',
  confirmado: 'Confirmado',
};

// AO5 — Submódulo Conduces (web): TODOS los conduces con pestañas
// Activos | Pendientes de entrega | Por confirmar | Histórico, filtros por
// obra/chofer/fecha y badges de conteo. Cada fila abre el detalle + PDF (AL4).
@Component({
  selector: 'app-conduces',
  imports: [RouterLink, Skeleton, Icon, StaggerDirective, TranslatePipe],
  templateUrl: './conduces.html',
  styleUrl: './conduces.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Conduces implements OnInit {
  private salidasService = inject(SalidasService);
  private odooApi = inject(OdooApiService);
  /** Nombre de almacén SGC → nombre en Odoo (solo almacenes homologados e inequívocos). */
  private nombresOdoo = signal<Map<string, string>>(new Map());
  /** El almacén se muestra con el nombre de Odoo; si no hay equivalente, el de SGC. */
  almacenNombre(nombre: string | null): string | null {
    return nombre ? this.nombresOdoo().get(nombre) ?? nombre : null;
  }
  private async cargarNombresOdoo() {
    try {
      const [bodegas, almacenes] = await Promise.all([this.salidasService.bodegasConduceOdoo(), this.odooApi.listarAlmacenes()]);
      this.nombresOdoo.set(mapaNombreSgcAOdoo(bodegas, almacenes));
    } catch { /* sin Odoo (o sin acceso) se queda el nombre de SGC */ }
  }
  private toast = inject(ToastService);
  private userService = inject(UserService);
  private route = inject(ActivatedRoute);
  private listaEstado = inject(ListaEstadoService);
  private i18n = inject(I18nService);
  // CX3.2 — clave de pantalla para recordar filtros/pestaña/página mientras la
  // persona siga en Inventario (se limpia al cambiar de módulo o cerrar sesión).
  private readonly ESTADO_KEY = 'inventario.conduces';

  // BV7 — asignar chofer a un conduce sin chofer (logística/flota/admin).
  puedeAsignarChofer = computed(
    () => this.userService.hasRole('admin') || this.userService.hasModulo('flota'),
  );
  // CW1 — "Conduces huérfanos" es admin-only (gate server-side en el RPC también).
  esAdmin = computed(() => this.userService.hasRole('admin'));
  choferesDisponibles = signal<{ conductor_id: string; nombre: string }[]>([]);
  asignandoId = signal<string | null>(null);
  choferSel = signal<string>('');
  asignandoSaving = signal(false);
  // BV7 — asignación múltiple: selección de conduces sin chofer + "Asignar N a…".
  seleccionados = signal<Set<string>>(new Set());
  choferLote = signal<string>('');
  estaSeleccionado = (id: string) => this.seleccionados().has(id);
  toggleSeleccion(id: string) {
    this.seleccionados.update((s) => { const n = new Set(s); n.has(id) ? n.delete(id) : n.add(id); return n; });
  }
  limpiarSeleccion() { this.seleccionados.set(new Set()); }

  formatFecha = formatFechaDisplay;
  readonly ESTADO_LABELS = SALIDA_ESTADO_LABELS;
  readonly FASE_LABELS = FASE_LABELS;
  readonly numero = conduceNumero;

  rows = signal<ConduceListadoRow[]>([]);
  loading = signal(true);
  error = signal('');

  tab = signal<Tab>('activos');
  searchQuery = signal('');
  obraFilter = signal<string>('');        // AP4 — obra DESTINO
  origenFilter = signal<string>('');      // AP4 — obra ORIGEN
  choferFilter = signal<string>('');
  responsableFilter = signal<string>(''); // AP4 — persona (emisor/chofer/receptor)
  estadoFilter = signal<string>('');      // EI-H4 — filtro por estado (sugerencia de Raykler 09-dic)
  desde = signal<string>('');
  hasta = signal<string>('');

  /** AP4 — mapa id→nombre de usuarios para resolver el responsable. */
  private usuariosMap = signal<Record<string, string>>({});

  currentPage = signal(1);
  readonly PAGE_SIZE = 20;

  readonly TABS: { key: Tab; label: string }[] = [
    { key: 'activos', label: 'Activos' },
    { key: 'pendientes_entrega', label: 'Pendientes de entrega' },
    { key: 'por_confirmar', label: 'Por confirmar' },
    { key: 'historico', label: 'Histórico' },
  ];

  /** ¿La fila cae en la pestaña dada? "Activos" = todo lo que no es histórico. */
  private inTab(r: ConduceListadoRow, tab: Tab): boolean {
    if (tab === 'activos') return r.bucket !== 'historico';
    return r.bucket === (tab as ConduceBucket);
  }

  /** Conteos por pestaña (para los badges). */
  counts = computed(() => {
    const c: Record<Tab, number> = { activos: 0, pendientes_entrega: 0, por_confirmar: 0, historico: 0 };
    for (const r of this.rows()) {
      if (r.bucket !== 'historico') c.activos++;
      if (r.bucket === 'pendientes_entrega') c.pendientes_entrega++;
      else if (r.bucket === 'por_confirmar') c.por_confirmar++;
      else c.historico++;
    }
    return c;
  });

  /** Opciones de obra (destino/origen) y chofer para los selects. */
  obras = computed(() => {
    const m = new Map<string, string>();
    for (const r of this.rows()) if (r.proyecto_id && r.proyecto) m.set(r.proyecto_id, r.proyecto);
    return [...m.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  obrasOrigen = computed(() => {
    const m = new Map<string, string>();
    for (const r of this.rows()) if (r.origen_proyecto_id && r.origen_proyecto) m.set(r.origen_proyecto_id, r.origen_proyecto);
    return [...m.entries()].map(([id, nombre]) => ({ id, nombre })).sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  choferes = computed(() => {
    const s = new Set<string>();
    for (const r of this.rows()) if (r.conductor) s.add(r.conductor);
    return [...s].sort((a, b) => a.localeCompare(b));
  });

  /** AP4 — personas que participan como emisor/chofer/receptor en algún conduce. */
  responsables = computed(() => {
    const names = this.usuariosMap();
    const ids = new Set<string>();
    for (const r of this.rows()) {
      if (r.emisor_id) ids.add(r.emisor_id);
      if (r.chofer_usuario_id) ids.add(r.chofer_usuario_id);
      if (r.receptor_id) ids.add(r.receptor_id);
    }
    return [...ids]
      .map((id) => ({ id, nombre: names[id] ?? '—' }))
      .filter((u) => u.nombre !== '—')
      .sort((a, b) => a.nombre.localeCompare(b.nombre));
  });

  /** AP4 — en qué rol(es) matcheó el responsable seleccionado en una fila. */
  responsableMatch(r: ConduceListadoRow): string[] {
    const uid = this.responsableFilter();
    if (!uid) return [];
    const out: string[] = [];
    if (r.emisor_id === uid) out.push('Emisor');
    if (r.chofer_usuario_id === uid) out.push('Chofer');
    if (r.receptor_id === uid) out.push('Receptor');
    return out;
  }

  filtered = computed(() => {
    const tab = this.tab();
    const q = this.searchQuery().toLowerCase().trim();
    const obra = this.obraFilter();
    const origen = this.origenFilter();
    const chofer = this.choferFilter();
    const responsable = this.responsableFilter();
    const estado = this.estadoFilter();
    const desde = this.desde();
    const hasta = this.hasta();
    return this.rows().filter((r) => {
      if (!this.inTab(r, tab)) return false;
      if (obra && r.proyecto_id !== obra) return false;
      if (origen && r.origen_proyecto_id !== origen) return false;
      if (chofer && r.conductor !== chofer) return false;
      if (estado && r.estado !== estado) return false;
      if (
        responsable &&
        r.emisor_id !== responsable &&
        r.chofer_usuario_id !== responsable &&
        r.receptor_id !== responsable
      )
        return false;
      // Comparación de fechas por string YYYY-MM-DD (sin round-trip por Date).
      if (desde && r.fecha < desde) return false;
      if (hasta && r.fecha > hasta) return false;
      if (q) {
        const haystack = [this.numero(r.id), r.proyecto ?? '', r.responsable ?? '', r.bodega ?? '', r.conductor ?? '']
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  });

  paginated = computed(() => {
    const start = (this.currentPage() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  // DM-23 — ids de la página actual (filtros ya aplicados), para que el detalle
  // del conduce ofrezca "← Anterior · Siguiente →" sobre esta misma lista.
  idsPagina = computed(() => this.paginated().map((r) => r.id));

  totalPages = computed(() => Math.max(1, Math.ceil(this.filtered().length / this.PAGE_SIZE)));

  hasActiveFilters = computed(
    () =>
      !!this.searchQuery() ||
      !!this.obraFilter() ||
      !!this.origenFilter() ||
      !!this.choferFilter() ||
      !!this.responsableFilter() ||
      !!this.estadoFilter() ||
      !!this.desde() ||
      !!this.hasta(),
  );

  async ngOnInit() {
    // CX3.1 — deep link desde el Dashboard ("Entregas por confirmar" sin Bitácora
    // → aquí, pestaña "Por confirmar"). Un link explícito gana sobre el estado
    // recordado (CX3.2): la persona pidió ver justo eso.
    const tabParam = this.route.snapshot.queryParamMap.get('tab') as Tab | null;
    if (tabParam && this.TABS.some((t) => t.key === tabParam)) {
      this.tab.set(tabParam);
    } else {
      // CX3.2 — restaura filtros/pestaña/página si la persona ya estaba en esta
      // pantalla (p. ej. volvió de abrir un conduce) dentro del mismo módulo.
      const guardado = this.listaEstado.obtener<EstadoConduces>(this.ESTADO_KEY);
      if (guardado) {
        this.tab.set(guardado.tab);
        this.searchQuery.set(guardado.searchQuery);
        this.obraFilter.set(guardado.obraFilter);
        this.origenFilter.set(guardado.origenFilter);
        this.choferFilter.set(guardado.choferFilter);
        this.responsableFilter.set(guardado.responsableFilter);
        this.desde.set(guardado.desde);
        this.hasta.set(guardado.hasta);
        this.currentPage.set(guardado.currentPage);
      }
    }

    this.loading.set(true);
    this.error.set('');
    try {
      const [rows, usuarios, choferes] = await Promise.all([
        this.salidasService.getConducesWebListado(),
        this.salidasService.getUsuariosDirectorio().catch(() => []),
        this.puedeAsignarChofer() ? this.salidasService.choferesActivos().catch(() => []) : Promise.resolve([]),
      ]);
      this.rows.set(rows);
      void this.cargarNombresOdoo(); // no bloqueante
      this.usuariosMap.set(Object.fromEntries(usuarios.map((u) => [u.id, u.nombre])));
      this.choferesDisponibles.set(choferes);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('Error al cargar los conduces.'));
    } finally {
      this.loading.set(false);
    }
  }

  // CX3.2 — se llama tras cada cambio de filtro/pestaña/página.
  private guardarEstado() {
    this.listaEstado.guardar<EstadoConduces>(this.ESTADO_KEY, {
      tab: this.tab(),
      searchQuery: this.searchQuery(),
      obraFilter: this.obraFilter(),
      origenFilter: this.origenFilter(),
      choferFilter: this.choferFilter(),
      responsableFilter: this.responsableFilter(),
      desde: this.desde(),
      hasta: this.hasta(),
      currentPage: this.currentPage(),
    });
  }

  setTab(t: Tab) {
    this.tab.set(t);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  // ── BV7 — asignar chofer ────────────────────────────────────────────────────
  abrirAsignar(id: string) {
    this.asignandoId.set(id);
    this.choferSel.set('');
  }
  cancelarAsignar() {
    this.asignandoId.set(null);
    this.choferSel.set('');
  }
  async confirmarAsignar(id: string) {
    const chofer = this.choferSel();
    if (!chofer || this.asignandoSaving()) return;
    this.asignandoSaving.set(true);
    try {
      await this.salidasService.asignarChofer(id, chofer, null);
      this.toast.success(this.i18n.t('Chofer asignado'), 'El chofer verá el conduce en su ruta.');
      this.asignandoId.set(null);
      this.choferSel.set('');
      await this.ngOnInit();
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo asignar el chofer'));
    } finally {
      this.asignandoSaving.set(false);
    }
  }

  /** BV7 — asigna el chofer elegido a TODOS los conduces seleccionados. */
  async asignarLote() {
    const chofer = this.choferLote();
    const ids = [...this.seleccionados()];
    if (!chofer || !ids.length || this.asignandoSaving()) return;
    this.asignandoSaving.set(true);
    let ok = 0;
    for (const id of ids) {
      try { await this.salidasService.asignarChofer(id, chofer, null); ok++; } catch { /* sigue con los demás */ }
    }
    this.toast.success(this.i18n.t('Chofer asignado a {ok} de {total} conduce(s)', { ok, total: ids.length }));
    this.seleccionados.set(new Set());
    this.choferLote.set('');
    this.asignandoSaving.set(false);
    await this.ngOnInit();
  }

  faseLabel(fase: string): string {
    return this.FASE_LABELS[fase] ?? fase;
  }

  faseModifier(bucket: ConduceBucket): string {
    return bucket === 'historico' ? 'success' : bucket === 'por_confirmar' ? 'warning' : 'info';
  }

  onSearch(value: string) {
    this.searchQuery.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  onObra(value: string) {
    this.obraFilter.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  onOrigen(value: string) {
    this.origenFilter.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  onChofer(value: string) {
    this.choferFilter.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  /** EI-H4 — estados que existen en la lista actual (para no ofrecer opciones vacías). */
  estadosPresentes = computed(() => {
    const set = new Set(this.rows().map((r) => r.estado as string));
    return Object.keys(this.ESTADO_LABELS).filter((k) => set.has(k));
  });
  /** EM11.3 — chips «Filtrar por estado» con cuántos hay de cada uno. */
  chipsEstado = computed(() => {
    const n = new Map<string, number>();
    for (const r of this.rows()) n.set(r.estado as string, (n.get(r.estado as string) ?? 0) + 1);
    return this.estadosPresentes().map((valor) => ({ valor, total: n.get(valor) ?? 0 }));
  });
  verEstados = signal(false);
  onEstado(value: string) {
    this.estadoFilter.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  onResponsable(value: string) {
    this.responsableFilter.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  onDesde(value: string) {
    this.desde.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }
  onHasta(value: string) {
    this.hasta.set(value);
    this.currentPage.set(1);
    this.guardarEstado();
  }

  clearFilters() {
    this.searchQuery.set('');
    this.obraFilter.set('');
    this.origenFilter.set('');
    this.choferFilter.set('');
    this.responsableFilter.set('');
    this.estadoFilter.set('');
    this.desde.set('');
    this.hasta.set('');
    this.currentPage.set(1);
    this.guardarEstado();
  }

  goToPage(page: number) {
    if (page >= 1 && page <= this.totalPages()) this.currentPage.set(page);
    this.guardarEstado();
  }

  get pages(): number[] {
    return Array.from({ length: this.totalPages() }, (_, i) => i + 1);
  }

  /** Exporta los conduces filtrados (pestaña actual) a Excel. */
  async exportar() {
    const rows = this.filtered().map((r) => ({
      'No. Conduce': this.numero(r.id),
      Fecha: this.formatFecha(r.fecha),
      Almacén: r.bodega ?? '',
      Obra: r.proyecto ?? '',
      Chofer: r.conductor ?? '',
      Estado: this.faseLabel(r.fase),
      Artículos: r.items,
    }));
    await exportarExcel('conduces', rows);
  }
}
