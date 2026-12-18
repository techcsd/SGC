import { Component, ChangeDetectionStrategy, inject, signal, computed, effect, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { NgTemplateOutlet, DecimalPipe } from '@angular/common';
import { UserService } from '../../core/services/user.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { DatosPruebaViewService } from '../../../shared/services/datos-prueba-view.service';
import { ProyectosService, KpiProyectoRaw } from '../../../shared/services/proyectos.service';
import { IncentivosService, MiRendimientoSemana } from '../../../shared/services/incentivos.service';
import { VehiculosService } from '../../../shared/services/vehiculos.service';
import { SalidasService } from '../../../shared/services/salidas.service';
import { StockService } from '../../../shared/services/stock.service';
import { daysAgoIso, daysFromNowIso, todayIso, formatFechaDisplay } from '../../../shared/utils/fecha.util';
import { Skeleton } from '../../../shared/components/skeleton/skeleton';
import { CountUpDirective } from '../../../shared/motion/count-up.directive';
import { TableroVivoComponent } from '../../components/tablero-vivo/tablero-vivo';
import { SeccionesOcultas } from '../../components/secciones-ocultas/secciones-ocultas';
import { SaludoAnimado } from '../../../shared/ui/saludo-animado/saludo-animado';
import { PulsoObrasComponent } from '../../components/pulso-obras/pulso-obras';
import { MiAgenteResumen } from '../../components/mi-agente-resumen/mi-agente-resumen';
import { FlujoRequisicionComponent } from '../../components/flujo-requisicion/flujo-requisicion';
import { identificacionVehiculo } from '../../../shared/models/vehiculo.model';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { VetoPersonalService } from '../../../shared/services/veto-personal.service';
import { I18nService } from '../../../shared/i18n/i18n.service';

interface ModuleCard {
  label: string;
  description: string;
  route: string;
  modulo: string;
  icon: string;
  color: string;
}

interface DayMovement {
  label: string;
  entradas: number;
  salidas: number;
}

interface DonutSlice {
  label: string;
  value: number;
  color: string;
  key?: string; // Q3 — clave de estado para drill-down filtrado
}

interface BarItem {
  label: string;
  value: number;
  color: string;
  key?: string; // Q3 — clave de estado para drill-down filtrado
}

@Component({
  selector: 'app-dashboard',
  imports: [RouterLink, NgTemplateOutlet, DecimalPipe, Skeleton, CountUpDirective, TableroVivoComponent, SeccionesOcultas, SaludoAnimado, PulsoObrasComponent, FlujoRequisicionComponent, MiAgenteResumen, TranslatePipe],
  templateUrl: './dashboard.html',
  styleUrl: './dashboard.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Dashboard implements OnInit {
  protected i18n = inject(I18nService);
  private userService = inject(UserService);
  private supabase = inject(SupabaseService);
  private proyectosService = inject(ProyectosService);
  private incentivosService = inject(IncentivosService);
  private vehiculosService = inject(VehiculosService);
  private salidasService = inject(SalidasService);
  private stockService = inject(StockService);
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);

  formatFecha = formatFechaDisplay;
  // AT9 — identificación homologada "Marca Modelo · Color · Placa".
  readonly idVehiculo = identificacionVehiculo;

  // Z5(c) — el admin oculta datos de prueba por defecto; los KPIs los excluyen salvo
  // que active el toggle global. `verPrueba` gobierna las queries de KPIs.
  mostrarPrueba = this.datosPruebaViewSvc.ver;
  verPrueba = computed(() => this.userService.hasRole('admin') && this.mostrarPrueba());

  // AS8 — usuario SIN rol/módulos: entra igual y usa los módulos globales (Notas,
  // Tareas, Mensajes, Dudas, Reportar problema). Se le muestra un banner
  // informativo (no un bloqueo). No aplica a admin.
  sinRol = computed(
    () => (this.userService.modulos()?.length ?? 0) === 0 && !this.userService.hasRole('admin'),
  );
  private kpisCargados = false;

  // AU17 — Dashboard del chofer: en vez de la pared de KPIs de gestión (que no le
  // aplican y disparaban 23 queries sin permiso), el chofer ve SU día. `esChofer`
  // gobierna qué mitad del dashboard se pinta y qué se carga.
  esChofer = this.userService.esChofer;
  // CG6 — el chofer privado no ve conduces/rendimiento/incentivo (solo su vehículo + tareas).
  esChoferPrivado = this.userService.esChoferPrivado;
  miVehiculo = signal<{ placa: string; marca: string; modelo: string } | null>(null);
  miPuntaje = signal<MiRendimientoSemana | null>(null);
  misConducesPendientes = signal(0);
  /** EC — conduces atascados en «despachado» hace 3 días o más (solo admin; lo mismo que lista Administración › Conduces huérfanos). */
  conducesAtascados = signal(0);
  // ED — «Vetados activos en obra» (solo si hay y la persona puede verlos; no es una sección ocultable EC2: no aparece en 0).
  private vetoSvc = inject(VetoPersonalService);
  vetadosEnObra = signal(0);
  private async cargarVetadosEnObra() {
    if (!this.userService.puedeVerSubmodulo('proyectos.vetos')) return;
    try {
      this.vetadosEnObra.set((await this.vetoSvc.cargarVetadosActivos()).length);
    } catch {
      this.vetadosEnObra.set(0);
    }
  }
  miPuntajePct = computed(() => {
    const s = this.miPuntaje();
    if (!s || !s.minimo) return 0;
    return Math.min(100, Math.round((s.puntaje / s.minimo) * 100));
  });

  constructor() {
    // Al cambiar el toggle global de datos de prueba, recargar los KPIs (la primera
    // carga la dispara ngOnInit).
    effect(() => {
      const v = this.mostrarPrueba(); // seguimiento reactivo del interruptor
      // EH13 — solo recarga si el interruptor REALMENTE cambió (antes recargaba los ~60 KPIs dos veces al entrar)
      if (this.kpisCargados && v !== this.pruebaCargada) { this.pruebaCargada = v; void this.loadAll(); }
    });
  }

  profile = this.userService.profile;

  /** W2 (DS-33/#56) — KPI de solicitudes de material atascadas (la RPC devuelve {} a quien no tiene acceso). */
  private async cargarSolicitudesAtascadas(): Promise<void> {
    try {
      const { data, error } = await this.supabase.client.rpc('solicitudes_material_kpi');
      if (error || !data || typeof (data as { pendientes?: number }).pendientes !== 'number') { this.solicitudesAtascadas.set(null); return; }
      this.solicitudesAtascadas.set(data as { pendientes: number; mayores_n_dias: number; mas_antigua_dias: number });
    } catch {
      this.solicitudesAtascadas.set(null);
    }
  }

  /** El dashboard varía por rol: cada usuario solo ve las áreas de sus módulos. */
  canSee(modulo: string): boolean {
    return this.userService.hasRole('admin') || this.userService.hasModulo(modulo);
  }
  /** Montos de contrato: solo Dirección/Admin (regla dura — obra nunca ve montos). */
  canVerMontos = computed(() => this.userService.hasRole('admin') || this.userService.hasModulo('direccion'));
  /** Y12 — KPI de errores de app solo para admin/tecnología. */
  esTecnologia = this.userService.esTecnologia;

  loading = signal(true);
  error = signal('');

  allModules: ModuleCard[] = [
    {
      label: 'Inventario',
      description: 'Artículos, activos, entradas, salidas y almacenes.',
      route: '/inventario',
      modulo: 'inventario',
      icon: 'inventory',
      color: '#1F4E79',
    },
    {
      label: 'Compras',
      description: 'Proveedores y órdenes de compra.',
      route: '/compras',
      modulo: 'compras',
      icon: 'purchases',
      color: '#5B3A8E',
    },
    {
      label: 'RRHH',
      description: 'Empleados, asistencia y nómina.',
      route: '/rrhh',
      modulo: 'rrhh',
      icon: 'hr',
      color: '#2D7D46',
    },
    {
      label: 'Proyectos',
      description: 'Obras en ejecución, fases y presupuestos.',
      route: '/proyectos',
      modulo: 'proyectos',
      icon: 'projects',
      color: '#B45309',
    },
    {
      label: 'Flota',
      description: 'Vehículos, mantenimientos y combustible.',
      route: '/flota',
      modulo: 'flota',
      icon: 'fleet',
      color: '#C0392B',
    },
    {
      label: 'Bitácora',
      description: 'Registro diario de obra e ingenieros de campo.',
      route: '/bitacora',
      modulo: 'bitacora',
      icon: 'bitacora',
      color: '#0E7490',
    },
    {
      label: 'Documentos',
      description: 'Plantillas, contratos y documentos generados.',
      route: '/documentos',
      modulo: 'documentos',
      icon: 'documentos',
      color: '#4D4D4D',
    },
    {
      label: 'Legal',
      description: 'Expedientes, contratos y aprobaciones legales.',
      route: '/legal',
      modulo: 'legal',
      icon: 'legal',
      color: '#6B4226',
    },
    {
      label: 'Tareas',
      description: 'Asigna y da seguimiento a las tareas del equipo.',
      route: '/tareas/gestion',
      modulo: 'tareas',
      icon: 'tareas',
      color: '#0F766E',
    },
    {
      label: 'Tecnología',
      description: 'Homologación de herramientas, inventario tecnológico y compras.',
      route: '/tecnologia/homologacion',
      modulo: 'tecnologia',
      icon: 'tecnologia',
      color: '#1D4ED8',
    },
  ];

  isAdmin = computed(() => this.userService.hasRole('admin'));

  // AU17 — solo se pintan las tarjetas de módulo accesibles (antes se mostraba una
  // pared de tarjetas grises "Sin acceso asignado"). Las inaccesibles se resumen en
  // una línea discreta con el conteo.
  modulosAccesibles = computed(() => this.allModules.filter((m) => this.canAccess(m.modulo)));
  modulosSinAcceso = computed(() => this.allModules.filter((m) => !this.canAccess(m.modulo)).length);

  // CX3.1 — cada tarjeta del inicio debe llevar a donde la persona SÍ puede
  // entrar; si no hay ningún destino permitido, la tarjeta no se muestra (en vez
  // de prometer algo que su botón no deja abrir, como pasaba con "Entregas por
  // confirmar" → 403 para Raykler, almacén con Inventario pero sin Bitácora).
  //
  // "Solicitudes pendientes" mezcla material (Inventario) y compra (Compras); el
  // guard real de /inventario/salidas no es por módulo (puedeCrearConduceGuard),
  // así que un compras-sin-inventario va a /compras/ordenes en su lugar.
  solicitudesDestino = computed<{ ruta: string; label: string } | null>(() => {
    if (this.isAdmin() || this.canAccess('inventario')) return { ruta: '/inventario/salidas', label: this.i18n.t('Solicitudes pendientes') };
    if (this.canAccess('compras')) return { ruta: '/compras/ordenes', label: this.i18n.t('Solicitudes pendientes') };
    return null;
  });
  // /bitacora/historial exige el módulo Bitácora exacto (moduleGuard('bitacora'));
  // Proyectos no tiene una vista equivalente de conteo de bitácoras, así que sin
  // Bitácora la tarjeta no se muestra (no hay a dónde llevar).
  canSeeBitacora = computed(() => this.isAdmin() || this.canAccess('bitacora'));
  // /bitacora/entregas exige el módulo Bitácora; sin él, Inventario › Conduces
  // (pestaña "Por confirmar") es el destino equivalente para almacén.
  entregasDestino = computed<{ ruta: string; queryParams?: Record<string, string> } | null>(() => {
    if (this.isAdmin() || this.canAccess('bitacora')) return { ruta: '/bitacora/entregas' };
    if (this.canAccess('inventario')) return { ruta: '/inventario/conduces', queryParams: { tab: 'por_confirmar' } };
    return null;
  });

  // ── Raw data signals ─────────────────────────────────────
  private articulos = signal<{ id: string; precio_estimado: number | null; stock_minimo: number; activo: boolean; categoria_id: number; categoria?: { nombre: string } }[]>([]);
  private stock = signal<{ articulo_id: string; cantidad: number }[]>([]);
  private movimientos7d = signal<DayMovement[]>([]);
  private ordenes = signal<{ estado: string; fecha: string; total: number }[]>([]);
  private empleados = signal<{ activo: boolean; departamento: string | null }[]>([]);
  private asistenciaHoy = signal<{ estado: string }[]>([]);
  private proyectos = signal<{ estado: string; presupuesto: number | null }[]>([]);
  private vehiculos = signal<{ estado: string; activo: boolean }[]>([]);
  private mantenimientos = signal<{ estado: string; fecha: string; vehiculo?: { placa: string | null; marca?: string | null; modelo?: string | null; color?: string | null } }[]>([]);
  private solicitudesMaterialCount = signal(0);
  private solicitudesCompraCount = signal(0);
  solicitudesRecientes = signal<
    { tipo: 'material' | 'compra'; proyecto: string; solicitante: string; urgencia: string; created_at: string }[]
  >([]);
  bitacorasSemana = signal(0);
  entregasPendientesCount = signal(0);
  entregasIncompletasCount = signal(0);
  expedientesLegalesAbiertos = signal(0);
  contratosPorVencer = signal(0);
  misTareasPendientes = signal(0);
  ausenciasPendientes = signal(0);
  // Y12 — KPIs operativos nuevos
  flotaAvisosActivos = signal(0);
  flotaDocsPorVencer = signal(0);
  checklistsHoy = signal(0);
  erroresApp7d = signal(0);
  // W2 (DS-33/#56) — solicitudes de material pendientes y las que superan el umbral de días. null = sin acceso.
  solicitudesAtascadas = signal<{ pendientes: number; mayores_n_dias: number; mas_antigua_dias: number } | null>(null);

  // ── KPIs ─────────────────────────────────────────────────
  private stockMap = computed(() => {
    const map = new Map<string, number>();
    for (const s of this.stock()) {
      map.set(s.articulo_id, (map.get(s.articulo_id) ?? 0) + s.cantidad);
    }
    return map;
  });

  valorInventario = computed(() =>
    this.articulos().reduce((sum, a) => {
      if (a.precio_estimado == null) return sum;
      return sum + (this.stockMap().get(a.id) ?? 0) * a.precio_estimado;
    }, 0),
  );

  stockCritico = computed(
    () => this.articulos().filter((a) => a.activo && (this.stockMap().get(a.id) ?? 0) <= a.stock_minimo).length,
  );

  gastoComprasDelMes = computed(() => {
    const now = new Date();
    const currentYearMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    return this.ordenes()
      .filter((o) => {
        return (
          (o.estado === 'aprobada' || o.estado === 'recibida') &&
          o.fecha.slice(0, 7) === currentYearMonth
        );
      })
      .reduce((sum, o) => sum + o.total, 0);
  });

  empleadosActivos = computed(() => this.empleados().filter((e) => e.activo).length);

  proyectosActivos = computed(() => this.proyectos().filter((p) => p.estado === 'en_progreso').length);

  vehiculosActivos = computed(() => this.vehiculos().filter((v) => v.activo).length);

  solicitudesPendientesTotal = computed(() => this.solicitudesMaterialCount() + this.solicitudesCompraCount());

  // ── Chart: movimientos de inventario (7 días) ─────────────
  movimientosChart = computed(() => this.movimientos7d());

  movimientosMax = computed(() =>
    Math.max(1, ...this.movimientos7d().map((d) => Math.max(d.entradas, d.salidas))),
  );

  // ── Chart: stock por categoría (top 6) ────────────────────
  stockPorCategoria = computed((): BarItem[] => {
    const map = new Map<string, number>();
    for (const a of this.articulos()) {
      const nombre = a.categoria?.nombre ?? 'Sin categoría';
      map.set(nombre, (map.get(nombre) ?? 0) + (this.stockMap().get(a.id) ?? 0));
    }
    const colors = ['#1F4E79', '#2E75B6', '#5B3A8E', '#2D7D46', '#B45309', '#C0392B'];
    return [...map.entries()]
      .filter(([, v]) => v > 0)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value], i) => ({ label, value, color: colors[i % colors.length] }));
  });

  stockPorCategoriaMax = computed(() => Math.max(1, ...this.stockPorCategoria().map((c) => c.value)));

  // ── Chart: órdenes de compra por estado (donut) ───────────
  ordenesPorEstado = computed((): DonutSlice[] => {
    const colors: Record<string, string> = {
      borrador: '#94a3b8',
      aprobada: '#0284c7',
      recibida: '#2d7d46',
      cancelada: '#c0392b',
    };
    const labels: Record<string, string> = {
      borrador: 'Borrador',
      aprobada: 'Aprobada',
      recibida: 'Recibida',
      cancelada: 'Cancelada',
    };
    const map = new Map<string, number>();
    for (const o of this.ordenes()) {
      map.set(o.estado, (map.get(o.estado) ?? 0) + 1);
    }
    return [...map.entries()]
      .filter(([, v]) => v > 0)
      .map(([estado, value]) => ({ label: labels[estado] ?? estado, value, color: colors[estado] ?? '#94a3b8' }));
  });

  // ── Chart: asistencia de hoy (donut) ──────────────────────
  asistenciaChart = computed((): DonutSlice[] => {
    const colors: Record<string, string> = {
      presente: '#2d7d46',
      ausente: '#c0392b',
      tardanza: '#b45309',
      permiso: '#0284c7',
      feriado: '#94a3b8',
    };
    const labels: Record<string, string> = {
      presente: 'Presente',
      ausente: 'Ausente',
      tardanza: 'Tardanza',
      permiso: 'Permiso',
      feriado: 'Feriado',
    };
    const map = new Map<string, number>();
    for (const a of this.asistenciaHoy()) {
      map.set(a.estado, (map.get(a.estado) ?? 0) + 1);
    }
    return [...map.entries()]
      .filter(([, v]) => v > 0)
      .map(([estado, value]) => ({ label: labels[estado] ?? estado, value, color: colors[estado] ?? '#94a3b8' }));
  });

  // ── Chart: proyectos por estado ────────────────────────────
  proyectosPorEstado = computed((): BarItem[] => {
    const colors: Record<string, string> = {
      planificacion: '#94a3b8',
      en_progreso: '#0284c7',
      pausado: '#b45309',
      completado: '#2d7d46',
      cancelado: '#c0392b',
    };
    const labels: Record<string, string> = {
      planificacion: 'Planificación',
      en_progreso: 'En progreso',
      pausado: 'Pausado',
      completado: 'Completado',
      cancelado: 'Cancelado',
    };
    const map = new Map<string, number>();
    for (const p of this.proyectos()) {
      map.set(p.estado, (map.get(p.estado) ?? 0) + 1);
    }
    return [...map.entries()]
      .filter(([, v]) => v > 0)
      .map(([estado, value]) => ({ label: labels[estado] ?? estado, value, color: colors[estado] ?? '#94a3b8', key: estado }));
  });

  proyectosPorEstadoMax = computed(() => Math.max(1, ...this.proyectosPorEstado().map((p) => p.value)));

  presupuestoTotalProyectos = computed(() =>
    this.proyectos().reduce((sum, p) => sum + (p.presupuesto ?? 0), 0),
  );

  // ── Chart: flota (vehículos por estado + mantenimientos) ──
  vehiculosPorEstado = computed((): DonutSlice[] => {
    const colors: Record<string, string> = {
      activo: '#2d7d46',
      mantenimiento: '#b45309',
      baja: '#c0392b',
    };
    const labels: Record<string, string> = {
      activo: 'Activo',
      mantenimiento: 'En mantenimiento',
      baja: 'Dado de baja',
    };
    const map = new Map<string, number>();
    for (const v of this.vehiculos()) {
      map.set(v.estado, (map.get(v.estado) ?? 0) + 1);
    }
    return [...map.entries()]
      .filter(([, v]) => v > 0)
      .map(([estado, value]) => ({ label: labels[estado] ?? estado, value, color: colors[estado] ?? '#94a3b8', key: estado }));
  });

  mantenimientosPendientes = computed(
    () => this.mantenimientos().filter((m) => m.estado === 'pendiente' || m.estado === 'en_proceso').length,
  );

  // ── Chart: empleados por departamento ─────────────────────
  empleadosPorDepartamento = computed((): BarItem[] => {
    const colors = ['#1F4E79', '#2E75B6', '#5B3A8E', '#2D7D46', '#B45309', '#C0392B'];
    const map = new Map<string, number>();
    for (const e of this.empleados()) {
      if (!e.activo) continue;
      const dept = e.departamento || 'Sin departamento';
      map.set(dept, (map.get(dept) ?? 0) + 1);
    }
    return [...map.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 6)
      .map(([label, value], i) => ({ label, value, color: colors[i % colors.length] }));
  });

  empleadosPorDepartamentoMax = computed(() => Math.max(1, ...this.empleadosPorDepartamento().map((d) => d.value)));

  // ── Alerta: próximos mantenimientos (7 días) ──────────────
  proximosMantenimientos = computed(() => {
    const today = todayIso();
    const in7Str = daysFromNowIso(7);

    return this.mantenimientos()
      .filter((m) => m.estado !== 'completado' && m.fecha >= today && m.fecha <= in7Str)
      .sort((a, b) => a.fecha.localeCompare(b.fecha));
  });

  // ── Ranking de Encargados (compacto; sin exponer montos) ──
  private kpiRaw = signal<KpiProyectoRaw[]>([]);
  canSeeRanking = computed(() => this.canSee('proyectos') || this.canSee('direccion'));
  // CX3.1 — el footer "Ver ranking completo" lleva a /proyectos/kpi, cuyo guard
  // real es el submódulo proyectos.ranking (no "módulo proyectos O direccion"):
  // alguien con solo el módulo Dirección puede ver este resumen pero chocar con
  // 403 al pedir el detalle completo si su rol no tiene ese submódulo granular.
  canSeeRankingCompleto = computed(() => this.isAdmin() || this.userService.puedeVerSubmodulo('proyectos.ranking'));
  ranking = computed(() => {
    return [...this.kpiRaw()]
      .map((k) => {
        const avance = Math.max(0, Math.min(100, Number(k.avance_promedio ?? 0)));
        const bitacora = Math.min(1, Number(k.bitacoras_30d ?? 0) / 20) * 100;
        const seguridad = Math.max(0, 100 - Number(k.incidentes_90d ?? 0) * 25);
        const score = Math.round(avance * 0.4 + bitacora * 0.3 + seguridad * 0.3);
        return { proyecto: k.nombre, encargado: k.responsable_nombre || '—', avance: Math.round(avance), score };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map((r, i) => ({ ...r, pos: i + 1 }));
  });

  // ── Donut helper (conic-gradient background) ──────────────
  donutBackground(slices: DonutSlice[]): string {
    const total = slices.reduce((s, x) => s + x.value, 0);
    if (total === 0) return 'conic-gradient(var(--sgc-border) 0deg 360deg)';
    let acc = 0;
    const stops: string[] = [];
    for (const s of slices) {
      const start = (acc / total) * 360;
      acc += s.value;
      const end = (acc / total) * 360;
      stops.push(`${s.color} ${start}deg ${end}deg`);
    }
    return `conic-gradient(${stops.join(', ')})`;
  }

  donutTotal(slices: DonutSlice[]): number {
    return slices.reduce((s, x) => s + x.value, 0);
  }

  private pruebaCargada: boolean | null = null;

  async ngOnInit() {
    // AU17 — el chofer no carga los KPIs de gestión (no le aplican y varias queries
    // fallaban por RLS, dejando los skeletons colgados). Carga solo SU día.
    if (this.esChofer() && !this.isAdmin()) {
      await this.cargarChofer();
    } else {
      this.pruebaCargada = this.mostrarPrueba();
      await this.loadAll();
      this.kpisCargados = true;
      void this.cargarConducesAtascados();
      void this.cargarVetadosEnObra();
    }
  }

  /** EC — KPI «Conduces atascados» para admin. Best-effort: si el RPC falla, la tarjeta no aparece (no rompe el Dashboard). */
  private async cargarConducesAtascados() {
    if (!this.isAdmin()) return;
    try {
      this.conducesAtascados.set((await this.salidasService.conducesHuerfanos(3)).length);
    } catch {
      this.conducesAtascados.set(0);
    }
  }

  /** AU17 — datos propios del chofer para el dashboard "Mi día". Todo best-effort:
   *  un fallo puntual no rompe el resto. */
  private async cargarChofer() {
    this.loading.set(true);
    const uid = this.profile()?.id ?? '00000000-0000-0000-0000-000000000000';
    const [asig, rend, conducesCount, tareasRes] = await Promise.allSettled([
      this.vehiculosService.getMisAsignaciones(),
      this.incentivosService.miRendimiento(),
      this.salidasService.countPendientesEntrega(),
      this.supabase.client
        .from('tareas')
        .select('id', { count: 'exact', head: true })
        .eq('asignado_a', uid)
        .in('estado', ['pendiente', 'en_progreso']),
    ]);
    if (asig.status === 'fulfilled') {
      this.miVehiculo.set(asig.value?.[0]?.vehiculo ?? null);
    }
    if (rend.status === 'fulfilled') this.miPuntaje.set(rend.value?.[0] ?? null);
    if (conducesCount.status === 'fulfilled') this.misConducesPendientes.set(conducesCount.value ?? 0);
    if (tareasRes.status === 'fulfilled') this.misTareasPendientes.set(tareasRes.value.count ?? 0);
    this.loading.set(false);
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const fechaDesde = daysAgoIso(6);
      const hoy = todayIso();
      const soloReales = !this.verPrueba();
      if (!(await this.cargarDesdeRpc(fechaDesde, hoy, soloReales))) {
        await this.cargarPorConsultas(fechaDesde, hoy, soloReales);
      }
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar los indicadores del sistema.');
    } finally {
      this.loading.set(false);
    }

    // Ranking de Encargados — solo para quien ve proyectos/dirección (best-effort).
    if (this.canSeeRanking()) {
      try {
        this.kpiRaw.set(await this.proyectosService.getKpiProyectos());
      } catch {
        /* ranking is enrichment only */
      }
    }
  }

  /** EH13c — todos los KPI en UNA llamada (sgc.dashboard_resumen, security invoker: misma RLS). false = usa las consultas sueltas de siempre. */
  private async cargarDesdeRpc(fechaDesde: string, hoy: string, soloReales: boolean): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('dashboard_resumen', {
      p_solo_reales: soloReales, p_desde: fechaDesde, p_hoy: hoy, p_desde29: daysAgoIso(29), p_venc30: daysFromNowIso(30),
    });
    if (error || !data || typeof data !== 'object') return false;
    const d = data as Record<string, any>;
    // si falta alguna pieza (falló dentro del servidor), se usa el camino de siempre para no mostrar ceros falsos
    const claves = ['articulos', 'stock', 'entradas_por_dia', 'salidas_por_dia', 'ordenes', 'empleados', 'asistencia_hoy', 'proyectos', 'vehiculos', 'mantenimientos', 'solicitudes_material', 'solicitudes_compra', 'solicitudes_material_count', 'solicitudes_compra_count', 'bitacoras_semana', 'entregas_pendientes', 'entregas_incompletas', 'expedientes_abiertos', 'contratos_por_vencer', 'mis_tareas', 'ausencias_pendientes', 'flota_avisos', 'flota_docs', 'checklists_hoy', 'errores_7d'];
    if (claves.some((k) => d[k] === undefined || d[k] === null)) return false;
    this.articulos.set(d['articulos']);
    this.stock.set(d['stock']);
    this.ordenes.set(d['ordenes']);
    this.empleados.set(d['empleados']);
    this.asistenciaHoy.set(d['asistencia_hoy']);
    this.proyectos.set(d['proyectos']);
    this.vehiculos.set(d['vehiculos']);
    this.mantenimientos.set(d['mantenimientos']);
    this.solicitudesMaterialCount.set(Number(d['solicitudes_material_count']));
    this.solicitudesCompraCount.set(Number(d['solicitudes_compra_count']));
    this.bitacorasSemana.set(Number(d['bitacoras_semana']));
    this.entregasPendientesCount.set(Number(d['entregas_pendientes']));
    this.entregasIncompletasCount.set(Number(d['entregas_incompletas']));
    this.expedientesLegalesAbiertos.set(Number(d['expedientes_abiertos']));
    this.contratosPorVencer.set(Number(d['contratos_por_vencer']));
    this.misTareasPendientes.set(Number(d['mis_tareas']));
    this.ausenciasPendientes.set(Number(d['ausencias_pendientes']));
    this.flotaAvisosActivos.set(Number(d['flota_avisos']));
    this.flotaDocsPorVencer.set(Number(d['flota_docs']));
    this.checklistsHoy.set(Number(d['checklists_hoy']));
    this.erroresApp7d.set(Number(d['errores_7d']));
    void this.cargarSolicitudesAtascadas();
    const material = (d['solicitudes_material'] as any[]).map((s) => ({ tipo: 'material' as const, proyecto: s.proyecto?.nombre ?? '—', solicitante: s.solicitante?.nombre ?? '—', urgencia: s.urgencia, created_at: s.created_at }));
    const compra = (d['solicitudes_compra'] as any[]).map((s) => ({ tipo: 'compra' as const, proyecto: s.proyecto?.nombre ?? '—', solicitante: s.solicitante?.nombre ?? '—', urgencia: 'normal', created_at: s.created_at }));
    this.solicitudesRecientes.set([...material, ...compra].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5));
    const ent = d['entradas_por_dia'] as Record<string, number>;
    const sal = d['salidas_por_dia'] as Record<string, number>;
    const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    const dias: DayMovement[] = [];
    for (let i = 6; i >= 0; i--) {
      const key = daysAgoIso(i);
      const [y, m, day] = key.split('-').map(Number);
      dias.push({ label: dayNames[new Date(y, m - 1, day).getDay()], entradas: Number(ent[key] ?? 0), salidas: Number(sal[key] ?? 0) });
    }
    this.movimientos7d.set(dias);
    return true;
  }

  /** Camino de respaldo: las consultas sueltas de siempre (si la RPC no existe o falla). */
  private async cargarPorConsultas(fechaDesde: string, hoy: string, soloReales: boolean) {
    // Z5(c) — por defecto los KPIs excluyen datos de prueba (es_prueba). Solo un admin
    // que activa el toggle global los ve. Se aplica a las tablas que tienen la columna.
    // NB: typed as `any` on purpose — chaining `.eq()` on the Supabase query
    // builder through a generic makes TS expand its recursive type (TS2589).
    // The client is untyped here anyway, so `any` is the pragmatic, safe choice.
    const sinPrueba = (q: any): any => (soloReales ? q.eq('es_prueba', false) : q);
    const [
      articulosRes,
      stockRes,
      entradasRes,
      salidasRes,
      ordenesRes,
      empleadosRes,
      asistenciaRes,
      proyectosRes,
      vehiculosRes,
      mantenimientosRes,
      solicitudesMaterialRes,
      solicitudesCompraRes,
      bitacorasSemanaRes,
      entregasPendientesRes,
      entregasIncompletasRes,
      expedientesLegalesRes,
      contratosPorVencerRes,
      misTareasRes,
      ausenciasPendientesRes,
      flotaAvisosActivosRes,
      flotaDocsPorVencerRes,
      checklistsHoyRes,
      erroresApp7dRes,
    ] = await Promise.all([
      sinPrueba(this.supabase.client.from('articulos').select('id, precio_estimado, stock_minimo, activo, categoria_id, es_prueba, categoria:categorias_inventario(nombre)')),
      this.stockService.getAll().then((data) => ({ data })), // paginado (PostgREST corta en 1,000 filas); DT2 — se filtra el stock de almacenes de prueba más abajo
      sinPrueba(this.supabase.client
        .from('entradas_inventario')
        .select('fecha, detalle_entradas(cantidad)')
        .gte('fecha', fechaDesde)),
      sinPrueba(this.supabase.client
        .from('salidas_inventario')
        .select('fecha, detalle_salidas(cantidad)')
        .gte('fecha', fechaDesde)),
      sinPrueba(this.supabase.client.from('ordenes_compra').select('estado, fecha, total')),
      sinPrueba(this.supabase.client.from('empleados').select('activo, departamento, es_prueba')),
      // asistencia no tiene es_prueba: se excluye por el empleado padre (inner join filtrado).
      soloReales
        ? this.supabase.client.from('asistencia').select('estado, empleado:empleados!inner(es_prueba)').eq('fecha', hoy).eq('empleado.es_prueba', false)
        : this.supabase.client.from('asistencia').select('estado').eq('fecha', hoy),
      sinPrueba(this.supabase.client.from('proyectos').select('estado, presupuesto, es_prueba')),
      sinPrueba(this.supabase.client.from('vehiculos').select('estado, activo')),
      sinPrueba(this.supabase.client.from('mantenimientos').select('estado, fecha, vehiculo:vehiculos(placa, marca, modelo, color)')),
      this.supabase.client
        .from('solicitudes_material')
        .select('proyecto:proyectos(nombre), solicitante:usuarios!solicitudes_material_solicitante_id_fkey(nombre), urgencia, created_at', { count: 'exact' })
        .eq('estado', 'pendiente')
        .order('created_at', { ascending: false })
        .limit(5),
      this.supabase.client
        .from('solicitudes_compra')
        .select('proyecto:proyectos(nombre), solicitante:usuarios!solicitudes_compra_solicitante_id_fkey(nombre), created_at', { count: 'exact' })
        .eq('estado', 'pendiente')
        .order('created_at', { ascending: false })
        .limit(5),
      sinPrueba(this.supabase.client
        .from('bitacoras')
        .select('id', { count: 'exact', head: true })
        .gte('fecha', fechaDesde)),
      sinPrueba(this.supabase.client
        .from('salidas_inventario')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'despachado')),
      sinPrueba(this.supabase.client
        .from('salidas_inventario')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'entregado_incompleto')
        .gte('fecha', daysAgoIso(29))),
      this.supabase.client
        .from('expedientes_legales')
        .select('id', { count: 'exact', head: true })
        .neq('estado', 'cerrado'),
      this.supabase.client
        .from('contratos')
        .select('id', { count: 'exact', head: true })
        .in('estado', ['firmado', 'en_revision'])
        .not('fecha_vencimiento', 'is', null)
        .lte('fecha_vencimiento', daysFromNowIso(30)),
      this.supabase.client
        .from('tareas')
        .select('id', { count: 'exact', head: true })
        .eq('asignado_a', this.profile()?.id ?? '00000000-0000-0000-0000-000000000000')
        .in('estado', ['pendiente', 'en_progreso']),
      // solicitudes_ausencia no tiene es_prueba: se excluye por el empleado padre.
      soloReales
        ? this.supabase.client
            .from('solicitudes_ausencia')
            .select('id, empleado:empleados!inner(es_prueba)', { count: 'exact', head: true })
            .eq('estado', 'pendiente')
            .eq('empleado.es_prueba', false)
        : this.supabase.client
            .from('solicitudes_ausencia')
            .select('id', { count: 'exact', head: true })
            .eq('estado', 'pendiente'),
      // Y12 — alertas de flota activas (avisos pendientes)
      sinPrueba(this.supabase.client
        .from('avisos_flota')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')),
      // Y12 — documentos de flota por vencer/vencidos (subconjunto de avisos)
      sinPrueba(this.supabase.client
        .from('avisos_flota')
        .select('id', { count: 'exact', head: true })
        .eq('estado', 'pendiente')
        .in('tipo', [
          'seguro', 'seguro_por_vencer', 'matricula', 'matricula_por_vencer',
          'licencia', 'licencia_por_vencer', 'licencia_vencida', 'documento', 'documento_por_vencer',
        ])),
      // Y12 — checklists de vehículo enviados hoy
      sinPrueba(this.supabase.client
        .from('checklists_vehiculo')
        .select('id', { count: 'exact', head: true })
        .eq('fecha', hoy)),
      // Y12 — errores de app últimos 7 días (RLS: solo admin/tecnologia ven filas)
      this.supabase.client
        .from('app_error_reports')
        .select('id', { count: 'exact', head: true })
        .gte('created_at', `${fechaDesde}T00:00:00`),
    ]);

    this.articulos.set(
      (articulosRes.data ?? []) as unknown as {
        id: string;
        precio_estimado: number | null;
        stock_minimo: number;
        activo: boolean;
        categoria_id: number;
        categoria?: { nombre: string };
      }[],
    );
    // DT2 — mismo criterio que Artículos/Reportes: sin 'Mostrar datos de prueba' no se suma el stock de almacenes de prueba.
    const stockRows = (stockRes.data ?? []) as unknown as { articulo_id: string; cantidad: number; bodega?: { es_prueba?: boolean; activo?: boolean } | null }[];
    this.stock.set(stockRows.filter((r) => r.bodega?.activo !== false && (!soloReales || !r.bodega?.es_prueba)).map((r) => ({ articulo_id: r.articulo_id, cantidad: r.cantidad })));
    this.ordenes.set((ordenesRes.data ?? []) as { estado: string; fecha: string; total: number }[]);
    this.empleados.set((empleadosRes.data ?? []) as unknown as { activo: boolean; departamento: string | null }[]);
    this.asistenciaHoy.set((asistenciaRes.data ?? []) as { estado: string }[]);
    this.proyectos.set((proyectosRes.data ?? []) as { estado: string; presupuesto: number | null }[]);
    this.vehiculos.set((vehiculosRes.data ?? []) as { estado: string; activo: boolean }[]);
    this.mantenimientos.set(
      (mantenimientosRes.data ?? []) as unknown as { estado: string; fecha: string; vehiculo?: { placa: string | null; marca?: string | null; modelo?: string | null; color?: string | null } }[],
    );

    this.solicitudesMaterialCount.set(solicitudesMaterialRes.count ?? 0);
    this.solicitudesCompraCount.set(solicitudesCompraRes.count ?? 0);
    this.bitacorasSemana.set(bitacorasSemanaRes.count ?? 0);
    this.entregasPendientesCount.set(entregasPendientesRes.count ?? 0);
    this.entregasIncompletasCount.set(entregasIncompletasRes.count ?? 0);
    this.expedientesLegalesAbiertos.set(expedientesLegalesRes.count ?? 0);
    this.contratosPorVencer.set(contratosPorVencerRes.count ?? 0);
    this.misTareasPendientes.set(misTareasRes.count ?? 0);
    this.ausenciasPendientes.set(ausenciasPendientesRes.count ?? 0);
    this.flotaAvisosActivos.set(flotaAvisosActivosRes.count ?? 0);
    this.flotaDocsPorVencer.set(flotaDocsPorVencerRes.count ?? 0);
    this.checklistsHoy.set(checklistsHoyRes.count ?? 0);
    this.erroresApp7d.set(erroresApp7dRes.count ?? 0);
    void this.cargarSolicitudesAtascadas();

    const materialItems = (
      (solicitudesMaterialRes.data ?? []) as unknown as {
        proyecto?: { nombre: string }; solicitante?: { nombre: string }; urgencia: string; created_at: string;
      }[]
    ).map((s) => ({
      tipo: 'material' as const,
      proyecto: s.proyecto?.nombre ?? '—',
      solicitante: s.solicitante?.nombre ?? '—',
      urgencia: s.urgencia,
      created_at: s.created_at,
    }));
    const compraItems = (
      (solicitudesCompraRes.data ?? []) as unknown as {
        proyecto?: { nombre: string }; solicitante?: { nombre: string }; created_at: string;
      }[]
    ).map((s) => ({
      tipo: 'compra' as const,
      proyecto: s.proyecto?.nombre ?? '—',
      solicitante: s.solicitante?.nombre ?? '—',
      urgencia: 'normal',
      created_at: s.created_at,
    }));
    this.solicitudesRecientes.set(
      [...materialItems, ...compraItems].sort((a, b) => b.created_at.localeCompare(a.created_at)).slice(0, 5),
    );

    // Build 7-day movement series
    const entradasByDay = new Map<string, number>();
    for (const row of (entradasRes.data ?? []) as { fecha: string; detalle_entradas: { cantidad: number }[] }[]) {
      const total = (row.detalle_entradas ?? []).reduce((s, d) => s + d.cantidad, 0);
      entradasByDay.set(row.fecha, (entradasByDay.get(row.fecha) ?? 0) + total);
    }
    const salidasByDay = new Map<string, number>();
    for (const row of (salidasRes.data ?? []) as { fecha: string; detalle_salidas: { cantidad: number }[] }[]) {
      const total = (row.detalle_salidas ?? []).reduce((s, d) => s + d.cantidad, 0);
      salidasByDay.set(row.fecha, (salidasByDay.get(row.fecha) ?? 0) + total);
    }

    const dias: DayMovement[] = [];
    const dayNames = ['Dom', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb'];
    for (let i = 6; i >= 0; i--) {
      const key = daysAgoIso(i);
      const [y, m, day] = key.split('-').map(Number);
      dias.push({
        label: dayNames[new Date(y, m - 1, day).getDay()],
        entradas: entradasByDay.get(key) ?? 0,
        salidas: salidasByDay.get(key) ?? 0,
      });
    }
    this.movimientos7d.set(dias);
  }

  canAccess(modulo: string): boolean {
    return this.userService.hasModulo(modulo);
  }

  getGreeting(): string {
    const nombre = this.profile()?.nombre?.split(' ')[0] ?? 'Usuario';
    return `Bienvenido, ${nombre}`;
  }
}
