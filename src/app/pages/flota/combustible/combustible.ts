import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  effect,
  OnInit,
} from '@angular/core';
import { FlotaSubnav } from '../flota-subnav/flota-subnav';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { toSignal, takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Observable, combineLatest, of, from, startWith, debounceTime, switchMap, catchError } from 'rxjs';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { VehiculoPicker } from '../../../../shared/components/vehiculo-picker/vehiculo-picker';
import { CombustibleService, LecturaRecibo, SaludCombustible } from '../../../../shared/services/combustible.service';
import { ValidacionKm } from '../../../../shared/services/mantenimientos.service';
import { VehiculosService } from '../../../../shared/services/vehiculos.service';
import { ProyectosService } from '../../../../shared/services/proyectos.service';
import { Proyecto } from '../../../../shared/models/proyecto.model';
import { ConductoresService } from '../../../../shared/services/conductores.service';
import { FlotaConfigService, type FlotaConfigVersion } from '../../../../shared/services/flota-config.service';
import { EstacionesCombustibleService, EstacionCombustible } from '../../../../shared/services/estaciones-combustible.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { MotionService } from '../../../../shared/services/motion.service';
import { UserService } from '../../../core/services/user.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import {
  RegistroCombustible,
  RegistroCombustibleFormData,
  esRegistroV2,
  PrecioCombustibleVigente,
  PRODUCTO_CANONICO_LABEL,
  productoCanonico,
  RendimientoEstado,
  RENDIMIENTO_ESTADO_META,
  EchadaSospechosa,
} from '../../../../shared/models/combustible.model';
import { Vehiculo } from '../../../../shared/models/vehiculo.model';
import { Conductor } from '../../../../shared/models/conductor.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { DateRangeFilter, RangoFecha } from '../../../../shared/ui/date-range-filter/date-range-filter';
import { todayIso, formatFechaDisplay, formatFechaHoraDisplay } from '../../../../shared/utils/fecha.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { Icon } from '../../../../shared/ui/icon/icon';
import { IconName } from '../../../../shared/ui/icon/icons';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

/**
 * CW5 — el recibo trae el producto como texto libre ("DIESEL", "gasolina premium",
 * "GLP"…); el <select> del formulario solo acepta 'diesel' | 'gasolina'. Normaliza
 * lo reconocible; si no coincide con nada (p. ej. GLP), devuelve producto=null para
 * que quede como sugerencia en vez de forzar un valor inválido en el <select>.
 */
function normalizarProductoRecibo(raw: string): { producto: 'diesel' | 'gasolina' | null; subtipo: 'regular' | 'premium' | null } {
  const s = raw.toLowerCase();
  const producto = /di[eé]sel/.test(s) ? 'diesel' : /gasolina|gas\b/.test(s) ? 'gasolina' : null;
  const subtipo = /premium|[oó]ptimo/.test(s) ? 'premium' : /regular/.test(s) ? 'regular' : null;
  return { producto, subtipo };
}

/** CV1 — datos ya validados que llegaron por queryParams desde Compa (preparar_echada). */
interface CompaPrefill {
  vehiculo_id: string;
  galones: number | null;
  monto: number | null;
  km: number | null;
  estacion: string | null;
  producto: string | null;
}

@Component({
  selector: 'app-combustible',
  imports: [FlotaSubnav, ReactiveFormsModule, FormDrawer, DecimalPipe, RouterLink, VehiculoPicker, Skeleton, DateRangeFilter, Icon, TranslatePipe],
  templateUrl: './combustible.html',
  styleUrl: './combustible.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Combustible implements OnInit {
  private combustibleService = inject(CombustibleService);
  private vehiculosService = inject(VehiculosService);
  private proyectosService = inject(ProyectosService);
  private conductoresService = inject(ConductoresService);
  protected flotaConfig = inject(FlotaConfigService);
  private estacionesService = inject(EstacionesCombustibleService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private userService = inject(UserService);
  private datosPrueba = inject(DatosPruebaService);
  private motion = inject(MotionService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);

  formatFecha = formatFechaDisplay;
  esV2 = esRegistroV2;

  // T2 — solo admin ve/gestiona datos de prueba.
  esAdmin = computed(() => this.userService.hasRole('admin'));
  // BQ5 — el saneamiento/edición de echadas lo gestiona flota elevado (mismo
  // predicado que registrar_combustible_app / echadas_sospechosas en el servidor).
  esFlotaElevado = computed(() =>
    ['admin', 'direccion', 'gerencia', 'jefe_flota', 'logistica'].some((r) => this.userService.hasRole(r)),
  );
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  mostrarPrueba = this.datosPruebaViewSvc.ver;

  // ── Data state ──────────────────────────────────────────
  registros = signal<RegistroCombustible[]>([]);
  vehiculos = signal<Vehiculo[]>([]);
  conductores = signal<Conductor[]>([]);
  estaciones = signal<EstacionCombustible[]>([]);
  // AC11 — obras activas para asociar el combustible de depósito en obra.
  proyectos = signal<Proyecto[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedVehiculoId = signal('');
  dateFrom = signal('');
  dateTo = signal('');

  // ── Pagination ───────────────────────────────────────────
  currentPage = signal(1);
  readonly PAGE_SIZE = 20;

  // ── Create drawer ────────────────────────────────────────
  drawerOpen = signal(false);
  reciboFile = signal<File | null>(null);
  tableroFile = signal<File | null>(null);
  reciboPreview = signal<string | null>(null);
  tableroPreview = signal<string | null>(null);

  // ── Detail drawer ────────────────────────────────────────
  detailOpen = signal(false);
  selected = signal<RegistroCombustible | null>(null);
  detailReciboUrl = signal<string | null>(null);
  detailTableroUrl = signal<string | null>(null);
  detailBombaUrl = signal<string | null>(null); // Y4 — 3ª foto (bomba en 0)
  loadingDetail = signal(false);

  readonly today = todayIso();

  form = new FormGroup({
    vehiculo_id: new FormControl('', [Validators.required]),
    conductor_id: new FormControl<string | null>(null),
    fecha: new FormControl(this.today, [Validators.required]),
    kilometraje: new FormControl<number | null>(null, [Validators.required, Validators.min(1)]),
    galones: new FormControl<number | null>(null, [Validators.required, Validators.min(0.01)]),
    monto: new FormControl<number | null>(null, [Validators.required, Validators.min(0.01)]),
    // AC11 — origen: estación (conciliable) o depósito/garrafón en obra.
    origen: new FormControl<'estacion' | 'deposito_obra'>('estacion', { nonNullable: true }),
    proyecto_id: new FormControl<string | null>(null),
    // T4 — estación desde el catálogo (Total Energies default); 'Otro' habilita texto libre.
    estacionSel: new FormControl<string>('Total Energies'),
    estacion: new FormControl<string | null>(null),
    notas: new FormControl<string | null>(null),
    // Z23.4 — datos de conciliación con el reporte del proveedor (opcionales).
    producto: new FormControl<string | null>(null),
    // AA20 — subtipo regular|premium (se pide tras elegir gasolina/diésel).
    subtipo: new FormControl<string | null>(null),
    // CW5 — número de recibo/ticket (la foto ya lo lee; antes se perdía).
    numero_recibo: new FormControl<string | null>(null),
    tarjeta: new FormControl<string | null>(null),
    titular: new FormControl<string | null>(null),
    titular_es_persona: new FormControl<boolean>(false, { nonNullable: true }),
  });

  private estacionSelVal = toSignal(this.form.controls.estacionSel.valueChanges, {
    initialValue: this.form.controls.estacionSel.value,
  });
  estacionEsOtro = computed(() => this.estacionSelVal() === 'Otro');

  // AC11 — depósito en obra: monto opcional, sin conciliación, con obra asociada.
  private origenVal = toSignal(this.form.controls.origen.valueChanges, {
    initialValue: this.form.controls.origen.value,
  });
  esDepositoObra = computed(() => this.origenVal() === 'deposito_obra');

  // BV5 — borrador local de la echada en curso: si la app/pestaña se cierra o
  // crashea a mitad de llenar, se puede retomar. Solo texto (las fotos hay que
  // volver a tomarlas). Se limpia al registrar o al descartar explícitamente.
  private readonly DRAFT_KEY = 'sgc:echada-borrador';
  borradorPendiente = signal<Record<string, unknown> | null>(null);

  // CV1 — el formulario llegó prellenado desde Compa ("Abrir formulario" de la
  // tarjeta "Echada preparada"). `avisoCompa` controla el banner + los mensajes
  // "obligatoria"/"Compa no la inventa"; `prellenadoCompa` qué campos llevan el
  // chip "Compa" (se quita si la persona edita ese campo a mano).
  avisoCompa = signal(false);
  prellenadoCompa = signal<Set<string>>(new Set());
  /** CV1.6 — si había un borrador sin terminar, los datos de Compa esperan a que
   *  la persona decida (Retomar = se pierden; Descartar = se aplican). */
  private compaPendientePorAplicar: CompaPrefill | null = null;
  /** Evita que aplicarPrefillCompa() dispare la lógica de "quitar chip al editar". */
  private aplicandoPrefillCompa = false;

  constructor() {
    // BV5 — autoguardado del borrador mientras el drawer está abierto.
    this.form.valueChanges.pipe(takeUntilDestroyed()).subscribe(() => this.guardarBorrador());

    // CV1 — un edit real del usuario sobre un campo "de Compa" le quita el chip
    // (programático, vía aplicarPrefillCompa, no cuenta como edición).
    (['vehiculo_id', 'galones', 'monto', 'kilometraje', 'estacionSel', 'producto'] as const).forEach((campo) => {
      const valueChanges$: Observable<unknown> = this.form.controls[campo].valueChanges;
      valueChanges$.pipe(takeUntilDestroyed()).subscribe(() => {
        if (this.aplicandoPrefillCompa) return;
        this.prellenadoCompa.update((s) => {
          if (!s.has(campo)) return s;
          const next = new Set(s);
          next.delete(campo);
          return next;
        });
      });
    });

    // AC11 — el origen reconfigura las validaciones: en depósito de obra el monto
    // es opcional (garrafón sin factura) y la obra pasa a ser obligatoria.
    effect(() => {
      const deposito = this.esDepositoObra();
      const monto = this.form.controls.monto;
      const proyecto = this.form.controls.proyecto_id;
      monto.setValidators(deposito ? [] : [Validators.required, Validators.min(0.01)]);
      proyecto.setValidators(deposito ? [Validators.required] : []);
      monto.updateValueAndValidity({ emitEvent: false });
      proyecto.updateValueAndValidity({ emitEvent: false });
    });

    // CZ1 — cada vez que cambia el veredicto del km, se exige volver a confirmar
    // un salto inverosímil (ámbar).
    effect(() => {
      this.kmValidacion();
      this.kmConfirmado.set(false);
    });
  }

  // Z23.4 — el campo "titular" solo aplica cuando la tarjeta es de una persona.
  private titularEsPersonaVal = toSignal(this.form.controls.titular_es_persona.valueChanges, {
    initialValue: this.form.controls.titular_es_persona.value,
  });
  tarjetaEsPersona = computed(() => this.titularEsPersonaVal() === true);

  // ── AA20 — subtipo + precios oficiales ────────────────────
  preciosVigentes = signal<PrecioCombustibleVigente[]>([]);
  productoCanonicoLabel(p: string): string { return PRODUCTO_CANONICO_LABEL[p] ?? p; }

  // ── AD7 — estado calibrado del rendimiento (4 estados) ────
  /** Estado del registro; si `estado` no vino (legacy), se deriva de forma segura. */
  estadoDe(r: RegistroCombustible): RendimientoEstado {
    if (r.estado) return r.estado;
    if (r.rendimiento_km_gal == null) return 'datos_insuficientes';
    return r.alerta_consumo ? 'anormal' : 'optimo';
  }
  estadoMeta(r: RegistroCombustible) { return RENDIMIENTO_ESTADO_META[this.estadoDe(r)]; }
  estadoIcon(r: RegistroCombustible): IconName {
    return ({ optimo: 'check', bajo: 'arrow-down', anormal: 'alert-triangle', datos_insuficientes: 'info' } as const)[this.estadoDe(r)];
  }

  // ── Precios de combustible: override manual (admin/flota) ─
  preciosEditOpen = signal(false);
  savingPrecios = signal(false);
  preciosEdit = signal<Record<string, number>>({});

  togglePreciosEdit() {
    const open = !this.preciosEditOpen();
    this.preciosEditOpen.set(open);
    if (open) {
      const map: Record<string, number> = {};
      for (const p of this.preciosVigentes()) map[p.producto] = p.precio;
      this.preciosEdit.set(map);
    }
  }
  setPrecioForm(producto: string, valor: string) {
    const n = Number(valor);
    this.preciosEdit.update((m) => ({ ...m, [producto]: Number.isFinite(n) ? n : 0 }));
  }
  async guardarPrecios() {
    if (this.savingPrecios()) return;
    this.savingPrecios.set(true);
    try {
      const actuales = new Map(this.preciosVigentes().map((p) => [p.producto, p.precio]));
      const edits = this.preciosEdit();
      let cambios = 0;
      for (const [producto, precio] of Object.entries(edits)) {
        if (precio > 0 && precio !== actuales.get(producto)) {
          await this.combustibleService.setPrecio(producto, precio);
          cambios++;
        }
      }
      if (cambios > 0) {
        this.preciosVigentes.set(await this.combustibleService.getPreciosVigentes());
        this.toast.success(this.i18n.t('Precios actualizados'), `Se actualizaron ${cambios} precio(s).`);
      }
      this.preciosEditOpen.set(false);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudieron guardar los precios'), e instanceof Error ? e.message : undefined);
    } finally {
      this.savingPrecios.set(false);
    }
  }

  // ── AD7/CE13 — panel de umbrales (admin o flota elevado) ─────────
  configPanelOpen = signal(false);
  savingConfig = signal(false);
  umbralHistorial = signal<FlotaConfigVersion[]>([]);
  configForm = new FormGroup({
    dist_min_km: new FormControl(50, [Validators.required, Validators.min(1)]),
    rendimiento_minimo_km_gal: new FormControl(10, [Validators.required, Validators.min(0.01)]),
    rendimiento_maximo_km_gal: new FormControl(35, [Validators.required, Validators.min(1)]),
    umbral_consumo_pct: new FormControl(20, [Validators.required, Validators.min(1), Validators.max(99)]),
    umbral_anormal_pct: new FormControl(40, [Validators.required, Validators.min(1), Validators.max(99)]),
    // AW3 — topes de capacidad de tanque por clase (galones) + banda de precio.
    tanque_cap_automovil: new FormControl(25, [Validators.required, Validators.min(1)]),
    tanque_cap_suv: new FormControl(45, [Validators.required, Validators.min(1)]),
    tanque_cap_pickup: new FormControl(45, [Validators.required, Validators.min(1)]),
    tanque_cap_camion: new FormControl(120, [Validators.required, Validators.min(1)]),
    tanque_cap_pesado: new FormControl(250, [Validators.required, Validators.min(1)]),
    tanque_cap_no_vehiculo: new FormControl(500, [Validators.required, Validators.min(1)]),
    precio_gal_min: new FormControl(100, [Validators.required, Validators.min(1)]),
    precio_gal_max: new FormControl(600, [Validators.required, Validators.min(1)]),
  });

  toggleConfig() {
    const open = !this.configPanelOpen();
    this.configPanelOpen.set(open);
    if (open) {
      this.resetConfigForm();
      void this.cargarHistorialUmbrales();
    }
  }

  private resetConfigForm() {
    this.configForm.reset({
        dist_min_km: this.flotaConfig.distMinKm(),
        rendimiento_minimo_km_gal: this.flotaConfig.rendimientoMinimoKmGal(),
        rendimiento_maximo_km_gal: this.flotaConfig.rendimientoMaximoKmGal(),
        umbral_consumo_pct: this.flotaConfig.umbralConsumoPct(),
        umbral_anormal_pct: this.flotaConfig.umbralAnormalPct(),
        tanque_cap_automovil: this.flotaConfig.capAutomovil(),
        tanque_cap_suv: this.flotaConfig.capSuv(),
        tanque_cap_pickup: this.flotaConfig.capPickup(),
        tanque_cap_camion: this.flotaConfig.capCamion(),
        tanque_cap_pesado: this.flotaConfig.capPesado(),
        tanque_cap_no_vehiculo: this.flotaConfig.capNoVehiculo(),
        precio_gal_min: this.flotaConfig.precioGalMin(),
        precio_gal_max: this.flotaConfig.precioGalMax(),
      });
  }

  // CE13 — historial de versiones de umbrales + restaurar.
  async cargarHistorialUmbrales() {
    try {
      this.umbralHistorial.set(await this.flotaConfig.historialUmbrales(20));
    } catch {
      this.umbralHistorial.set([]);
    }
  }

  formatFechaHora(ts: string): string {
    return formatFechaHoraDisplay(ts);
  }

  async restaurarUmbral(lote: string) {
    if (this.savingConfig()) return;
    this.savingConfig.set(true);
    try {
      const n = await this.flotaConfig.restaurarUmbrales(lote);
      await this.flotaConfig.recargar();
      this.resetConfigForm();
      await this.cargarHistorialUmbrales();
      this.toast.success(this.i18n.t('Versión restaurada'), `Se restauraron ${n} umbral(es).`);
      await this.loadAll();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo restaurar'), e instanceof Error ? e.message : undefined);
    } finally {
      this.savingConfig.set(false);
    }
  }

  async saveConfig() {
    if (this.configForm.invalid || this.savingConfig()) return;
    this.savingConfig.set(true);
    try {
      const v = this.configForm.value;
      const entries: [string, number][] = [
        ['dist_min_km', v.dist_min_km!],
        ['rendimiento_minimo_km_gal', v.rendimiento_minimo_km_gal!],
        ['rendimiento_maximo_km_gal', v.rendimiento_maximo_km_gal!],
        ['umbral_consumo_pct', v.umbral_consumo_pct!],
        ['umbral_anormal_pct', v.umbral_anormal_pct!],
        ['tanque_cap_automovil', v.tanque_cap_automovil!],
        ['tanque_cap_suv', v.tanque_cap_suv!],
        ['tanque_cap_pickup', v.tanque_cap_pickup!],
        ['tanque_cap_camion', v.tanque_cap_camion!],
        ['tanque_cap_pesado', v.tanque_cap_pesado!],
        ['tanque_cap_no_vehiculo', v.tanque_cap_no_vehiculo!],
        ['precio_gal_min', v.precio_gal_min!],
        ['precio_gal_max', v.precio_gal_max!],
      ];
      // CE13 — una sola llamada: una versión en el historial + un aviso a Tecnología.
      await this.flotaConfig.guardarConfig(Object.fromEntries(entries));
      // Refleja en los signals + recalcula el histórico con los nuevos umbrales.
      this.flotaConfig.distMinKm.set(v.dist_min_km!);
      this.flotaConfig.rendimientoMinimoKmGal.set(v.rendimiento_minimo_km_gal!);
      this.flotaConfig.rendimientoMaximoKmGal.set(v.rendimiento_maximo_km_gal!);
      this.flotaConfig.umbralConsumoPct.set(v.umbral_consumo_pct!);
      this.flotaConfig.umbralAnormalPct.set(v.umbral_anormal_pct!);
      this.flotaConfig.capAutomovil.set(v.tanque_cap_automovil!);
      this.flotaConfig.capSuv.set(v.tanque_cap_suv!);
      this.flotaConfig.capPickup.set(v.tanque_cap_pickup!);
      this.flotaConfig.capCamion.set(v.tanque_cap_camion!);
      this.flotaConfig.capPesado.set(v.tanque_cap_pesado!);
      this.flotaConfig.capNoVehiculo.set(v.tanque_cap_no_vehiculo!);
      this.flotaConfig.precioGalMin.set(v.precio_gal_min!);
      this.flotaConfig.precioGalMax.set(v.precio_gal_max!);
      const n = await this.flotaConfig.recalcularEstados();
      this.toast.success(this.i18n.t('Umbrales guardados'), `Se recalcularon ${n} registros con las reglas nuevas.`);
      this.configPanelOpen.set(false);
      await this.loadAll();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudieron guardar los umbrales'), e instanceof Error ? e.message : undefined);
    } finally {
      this.savingConfig.set(false);
    }
  }
  private productoVal = toSignal(this.form.controls.producto.valueChanges, { initialValue: null as string | null });
  private subtipoVal = toSignal(this.form.controls.subtipo.valueChanges, { initialValue: null as string | null });

  /** Precio oficial vigente del producto+subtipo seleccionado (RD$/gal), o null. */
  precioReferencia = computed<number | null>(() => {
    const canon = productoCanonico(this.productoVal(), this.subtipoVal());
    if (!canon) return null;
    return this.preciosVigentes().find((p) => p.producto === canon)?.precio ?? null;
  });

  /** Desviación del precio pagado vs. el oficial (%), o null si no hay referencia. */
  desviacionPrecio = computed<number | null>(() => {
    const ref = this.precioReferencia();
    const g = this.galonesVal() ?? 0;
    const m = this.montoVal() ?? 0;
    if (!ref || g <= 0 || m <= 0) return null;
    const pagado = m / g;
    return Math.round(((pagado - ref) / ref) * 100);
  });

  // ── Filtering ────────────────────────────────────────────
  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const vId = this.selectedVehiculoId();
    const from = this.dateFrom();
    const to = this.dateTo();
    // T2 — admin: oculta datos de prueba salvo que active el toggle (no-admin nunca los recibe).
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    return this.registros().filter((r) => {
      if (r.es_prueba && !verPrueba) return false;
      if (q && !r.vehiculo?.placa?.toLowerCase().includes(q) && !r.estacion?.toLowerCase().includes(q)) {
        return false;
      }
      if (vId && r.vehiculo_id !== vId) return false;
      if (from && r.fecha < from) return false;
      if (to && r.fecha > to) return false;
      return true;
    });
  });

  paginated = computed(() => {
    const start = (this.currentPage() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  totalPages = computed(() => Math.ceil(this.filtered().length / this.PAGE_SIZE));

  // ── Monthly totals (current month) ───────────────────────
  // Z5(c) — los KPIs del mes excluyen datos de prueba salvo que el admin active el toggle.
  private mesActual = computed(() => {
    const ym = todayIso().slice(0, 7);
    const verPrueba = this.esAdmin() && this.mostrarPrueba();
    // AW3 — las echadas invalidadas quedan fuera de los KPIs del mes.
    return this.registros().filter(
      (r) => r.fecha.startsWith(ym) && !r.invalidada && !(r.es_prueba && !verPrueba),
    );
  });
  totalGalonesMes = computed(() =>
    this.mesActual().reduce((s, r) => s + (r.galones ?? r.litros ?? 0), 0),
  );
  totalGastoMes = computed(() =>
    this.mesActual().reduce((s, r) => s + (r.monto ?? r.total ?? 0), 0),
  );

  // ── Live calculation (reactive to form value changes) ────
  private galonesVal = toSignal(this.form.controls.galones.valueChanges, { initialValue: null });
  private montoVal = toSignal(this.form.controls.monto.valueChanges, { initialValue: null });
  private kmVal = toSignal(this.form.controls.kilometraje.valueChanges, { initialValue: null });
  private vehiculoVal = toSignal(this.form.controls.vehiculo_id.valueChanges, { initialValue: '' });

  /**
   * Y5 — Odómetro actual del vehículo (vehiculos.kilometraje): pista de referencia
   * en pantalla. CZ1: el odómetro VIVO ya no bloquea el guardado (no tiene fecha,
   * así que rechazaba cualquier echada retroactiva aunque fuera correcta para su
   * fecha) — el bloqueo real lo da `kmValidacion` más abajo.
   */
  odometroActual = computed<number | null>(() => {
    const vId = this.vehiculoVal();
    if (!vId) return null;
    return this.vehiculos().find((v) => v.id === vId)?.kilometraje ?? null;
  });

  /**
   * CZ1 — validación del km contra TODAS las lecturas con fecha del vehículo
   * (echadas, inspecciones, entregas, mantenimientos), con debounce. Misma regla
   * que CH1 en mantenimientos: reemplaza el falso positivo "km < odómetro vivo"
   * (un recibo retroactivo con menos km que el odómetro actual es NORMAL).
   */
  private kmValidacion$ = combineLatest([
    this.form.controls.vehiculo_id.valueChanges.pipe(startWith(this.form.controls.vehiculo_id.value)),
    this.form.controls.fecha.valueChanges.pipe(startWith(this.form.controls.fecha.value)),
    this.form.controls.kilometraje.valueChanges.pipe(startWith(this.form.controls.kilometraje.value)),
  ]).pipe(
    debounceTime(350),
    switchMap(([veh, fecha, km]) => {
      if (!veh || !fecha || km == null || Number.isNaN(Number(km))) return of<ValidacionKm | null>(null);
      return from(this.combustibleService.validarKm(veh, Number(km), fecha)).pipe(
        catchError(() => of<ValidacionKm | null>(null)),
      );
    }),
  );
  kmValidacion = toSignal(this.kmValidacion$, { initialValue: null as ValidacionKm | null });
  /** Confirmación del usuario ante un salto inverosímil (aviso ámbar). */
  kmConfirmado = signal(false);
  /** DH2 — un flota-elevado puede forzar un bloqueo real (fechas distintas) explicando por qué. */
  kmForzarAbierto = signal(false);
  kmMotivo = signal('');

  // AA18.3 — unidad del vehículo seleccionado (km | horas) para labels/mensajes.
  medidaSel = computed<'km' | 'horas'>(() => {
    const vId = this.vehiculoVal();
    return (this.vehiculos().find((v) => v.id === vId)?.medida_uso as 'km' | 'horas') ?? 'km';
  });
  unidadSel = computed(() => (this.medidaSel() === 'horas' ? 'h' : 'km'));
  labelLectura = computed(() => (this.medidaSel() === 'horas' ? 'Horas de uso actual' : 'Kilometraje actual'));

  /**
   * Km de la última echada del vehículo, en el MISMO contexto es_prueba del vehículo
   * (AD7c: un vehículo de prueba compara contra sus echadas de prueba; uno real,
   * contra las reales). Igual que el servidor. Solo para el preview de km recorridos/
   * rendimiento, NO para el no-retroceso (eso lo gobierna el odómetro).
   */
  kmAnterior = computed<number | null>(() => {
    const vId = this.vehiculoVal();
    if (!vId) return null;
    const vEsPrueba = !!this.vehiculos().find((v) => v.id === vId)?.es_prueba;
    const kms = this.registros()
      .filter((r) => r.vehiculo_id === vId && r.kilometraje != null && !!r.es_prueba === vEsPrueba)
      .map((r) => r.kilometraje as number);
    return kms.length ? Math.max(...kms) : null;
  });

  /**
   * AW3 — rendimientos "sanos" del propio vehículo, con el MISMO criterio que el
   * servidor: excluye invalidadas y datos fuera del rango físico (piso..techo) o
   * con muy poca distancia. Ya no arrastra echadas basura al promedio (fin del
   * "Promedio: 7.21" envenenado).
   */
  private rendimientosSanos(vehiculoId: string): number[] {
    const piso = this.flotaConfig.rendimientoMinimoKmGal();
    const techo = this.flotaConfig.rendimientoMaximoKmGal();
    const distMin = this.flotaConfig.distMinKm();
    return this.registros()
      .filter((r) =>
        r.vehiculo_id === vehiculoId &&
        !r.invalidada &&
        r.rendimiento_km_gal != null &&
        (r.km_recorridos ?? 0) >= distMin &&
        (r.rendimiento_km_gal as number) >= piso &&
        (r.rendimiento_km_gal as number) <= techo,
      )
      .map((r) => r.rendimiento_km_gal as number);
  }

  /** AW3 — capacidad de tanque estimada del vehículo (override → clase). */
  capVehiculo(v: Vehiculo | undefined | null): number {
    if (!v) return this.flotaConfig.capDefault();
    if (v.capacidad_tanque_gal && v.capacidad_tanque_gal > 0) return v.capacidad_tanque_gal;
    switch (v.tipo) {
      case 'motocicleta': return this.flotaConfig.capMotocicleta();
      case 'automovil': return this.flotaConfig.capAutomovil();
      case 'suv': return this.flotaConfig.capSuv();
      case 'pickup': return this.flotaConfig.capPickup();
      case 'camion': return this.flotaConfig.capCamion();
      case 'excavadora': case 'retroexcavadora': case 'bulldozer': case 'grua':
      case 'mixer': case 'compactadora': case 'montacargas': case 'telehandler':
        return this.flotaConfig.capPesado();
      default: return this.flotaConfig.capDefault();
    }
  }

  /** Capacidad del vehículo seleccionado en el formulario (para el preview). */
  capVehiculoSel = computed<number>(() => {
    const vId = this.vehiculoVal();
    return this.capVehiculo(this.vehiculos().find((v) => v.id === vId));
  });

  /** Promedio de rendimiento histórico SANO del vehículo (para la alerta preview). */
  private promedioRendimientoVeh = computed<number | null>(() => {
    const vId = this.vehiculoVal();
    if (!vId) return null;
    const rends = this.rendimientosSanos(vId);
    return rends.length >= this.flotaConfig.minRegistrosBaseline()
      ? rends.reduce((a, b) => a + b, 0) / rends.length
      : null;
  });

  /** Rendimiento esperado del vehículo seleccionado (S20), para el preview de la alerta. */
  private esperadoVeh = computed<number | null>(() => {
    const vId = this.vehiculoVal();
    if (!vId) return null;
    return this.vehiculos().find((v) => v.id === vId)?.rendimiento_esperado_km_gal ?? null;
  });

  calc = computed(() => {
    const gal = this.galonesVal() ?? 0;
    const monto = this.montoVal() ?? 0;
    const km = this.kmVal() ?? 0;
    const kmAnt = this.kmAnterior();
    const precio = gal > 0 && monto > 0 ? monto / gal : null;
    const kmRec = kmAnt != null && km > kmAnt ? km - kmAnt : null;
    const rend = kmRec != null && gal > 0 ? kmRec / gal : null;
    const costoKm = kmRec != null && kmRec > 0 ? monto / kmRec : null;
    const prom = this.promedioRendimientoVeh();
    const esperado = this.esperadoVeh();
    const piso = this.flotaConfig.rendimientoMinimoKmGal();
    const factor = 1 - this.flotaConfig.umbralConsumoPct() / 100;
    // T5 + U10 — cascada: esperado → promedio propio → piso absoluto (respaldo final).
    let alerta = false;
    let refTipo: 'esperado' | 'propio' | 'piso' | null = null;
    if (rend != null && kmRec != null && kmRec > 0) {
      if (esperado != null && esperado > 0 && rend < esperado * factor) {
        alerta = true;
        refTipo = 'esperado';
      } else if (prom != null && rend < prom * factor) {
        alerta = true;
        refTipo = 'propio';
      }
      // Piso absoluto: rendimiento imposiblemente bajo alerta SIEMPRE.
      if (rend < piso) {
        alerta = true;
        if (refTipo == null) refTipo = 'piso';
      }
    }
    return { precio, kmRec, rend, costoKm, prom, esperado, piso, alerta, refTipo };
  });

  hasFilters = computed(() =>
    !!(this.searchQuery() || this.selectedVehiculoId() || this.dateFrom() || this.dateTo()),
  );

  // QA-001 — solo vehículos usables pueden echar combustible (no baja / no_disponible).
  vehiculosDisponibles = computed(() =>
    this.datosPruebaViewSvc.visibles(this.vehiculos()).filter(
      (v) => v.activo && v.estado !== 'no_disponible' && v.estado !== 'baja' && v.estado !== 'alquilada',
    ),
  );
  // AT14/AT26 — datos de prueba fuera de los selectores para no-admin.
  conductoresVisibles = computed(() => this.datosPruebaViewSvc.visibles(this.conductores()));
  proyectosVisibles = computed(() => this.datosPruebaViewSvc.visibles(this.proyectos()));

  // W2 (DS-37/#60) — salud de la importación de estación y del km pendiente.
  salud = signal<SaludCombustible | null>(null);
  saludAyudaAbierta = signal(false);

  async ngOnInit() {
    void this.combustibleService.saludCombustible().then((s) => this.salud.set(s)).catch(() => this.salud.set(null));
    await this.loadAll();
    this.procesarQueryParamsCompa();
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [registros, vehiculos, conductores, estaciones, precios, proyectos] = await Promise.all([
        this.combustibleService.getAll(),
        this.vehiculosService.getAll(),
        this.conductoresService.getAll(),
        this.estacionesService.getActivas(),
        this.combustibleService.getPreciosVigentes(), // AA20
        this.proyectosService.getAll(), // AC11 — obras para depósito en obra
      ]);
      this.registros.set(registros);
      this.vehiculos.set(vehiculos);
      this.conductores.set(conductores);
      this.estaciones.set(estaciones);
      this.preciosVigentes.set(precios);
      // AC11 — solo obras activas en el selector de depósito en obra.
      this.proyectos.set(proyectos.filter((p) => p.activo));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar los datos.');
    } finally {
      this.loading.set(false);
    }
  }

  // ── Filters ──────────────────────────────────────────────
  onSearch(v: string) { this.searchQuery.set(v); this.currentPage.set(1); }
  onVehiculoChange(v: string | null) { this.selectedVehiculoId.set(v ?? ''); this.currentPage.set(1); }
  onDateFromChange(v: string) { this.dateFrom.set(v); this.currentPage.set(1); }
  onDateToChange(v: string) { this.dateTo.set(v); this.currentPage.set(1); }
  /** R12 — filtro de fechas unificado. */
  onRango(r: RangoFecha) { this.dateFrom.set(r.desde ?? ''); this.dateTo.set(r.hasta ?? ''); this.currentPage.set(1); }
  clearFilters() {
    this.searchQuery.set(''); this.selectedVehiculoId.set('');
    this.dateFrom.set(''); this.dateTo.set(''); this.currentPage.set(1);
  }

  // ── Pagination ───────────────────────────────────────────
  goToPage(page: number) {
    if (page >= 1 && page <= this.totalPages()) this.currentPage.set(page);
  }
  get pages(): number[] {
    const total = this.totalPages();
    const current = this.currentPage();
    const range: number[] = [];
    for (let i = Math.max(1, current - 2); i <= Math.min(total, current + 2); i++) range.push(i);
    return range;
  }

  /** Exporta los registros de combustible filtrados a Excel. */
  async exportar() {
    const rows = this.filtered().map((r) => ({
      Fecha: this.formatFecha(r.fecha),
      Vehículo: r.vehiculo?.placa ?? '',
      Conductor: r.conductor?.nombre ?? '',
      Km: r.kilometraje ?? '',
      Galones: r.galones ?? r.litros ?? '',
      Monto: r.monto ?? r.total ?? '',
      'Rendimiento (km/gal)': r.rendimiento_km_gal ?? '',
    }));
    await exportarExcel('combustible', rows);
  }

  // ── Create ───────────────────────────────────────────────
  openCreate() {
    this.saveError.set('');
    this.clearFiles();
    this.form.reset({ fecha: this.today, vehiculo_id: '', conductor_id: null,
      kilometraje: null, galones: null, monto: null,
      origen: 'estacion', proyecto_id: null,
      estacionSel: 'Total Energies', estacion: null, notas: null,
      producto: null, subtipo: null, numero_recibo: null, tarjeta: null, titular: null, titular_es_persona: false });
    this.avisoCompa.set(false);
    this.prellenadoCompa.set(new Set());
    this.drawerOpen.set(true);
    // BV5 — ¿quedó una echada sin terminar? Ofrecer retomarla.
    const b = this.leerBorrador();
    this.borradorPendiente.set(b && this.tieneContenidoBorrador(b) ? b : null);
  }

  closeDrawer() {
    this.drawerOpen.set(false);
    this.clearFiles();
    this.borradorPendiente.set(null);
    this.compaPendientePorAplicar = null;
    this.avisoCompa.set(false);
    this.prellenadoCompa.set(new Set());
  }

  // ── CV1 — Compa ("Registra una echada" → preparar_echada → "Abrir formulario") ──
  /** CV1.5 — los parámetros de la URL son entrada NO confiable: se validan,
   *  se recortan y se consumen (se quitan de la URL) de inmediato. Nunca autoenvía. */
  private procesarQueryParamsCompa() {
    const qp = this.route.snapshot.queryParamMap;
    if (qp.get('desde') !== 'compa') return;
    void this.router.navigate([], { relativeTo: this.route, queryParams: {}, replaceUrl: true });

    const vehiculoId = qp.get('vehiculo');
    const vehiculo = vehiculoId ? this.vehiculosDisponibles().find((v) => v.id === vehiculoId) : null;
    this.openCreate();
    if (!vehiculo) {
      this.toast.warning(this.i18n.t('Compa no pudo identificar el vehículo'), 'Completa el formulario a mano.');
      return;
    }

    const num = (raw: string | null, min: number, max: number): number | null => {
      if (raw == null) return null;
      const n = Number(raw);
      return Number.isFinite(n) && n >= min && n <= max ? n : null;
    };
    const galones = num(qp.get('galones'), 0.01, 500);
    const monto = num(qp.get('monto'), 0, 10_000_000);
    const kmNum = num(qp.get('km'), 0, 10_000_000);
    const km = kmNum !== null ? Math.trunc(kmNum) : null;
    const estacion = (qp.get('estacion') ?? '').trim().slice(0, 60) || null;
    const productoRaw = (qp.get('producto') ?? '').trim().toLowerCase();
    const producto = productoRaw === 'diesel' || productoRaw === 'gasolina' ? productoRaw : null;

    const datos: CompaPrefill = { vehiculo_id: vehiculo.id, galones, monto, km, estacion, producto };
    // CV1.6 — si hay un borrador sin terminar, se muestra su aviso de siempre;
    // los datos de Compa se aplican solo si la persona lo descarta (ver
    // descartarBorrador()/retomarBorrador()).
    if (this.borradorPendiente()) this.compaPendientePorAplicar = datos;
    else this.aplicarPrefillCompa(datos);
  }

  private aplicarPrefillCompa(d: CompaPrefill) {
    this.aplicandoPrefillCompa = true;
    const campos = new Set<string>();
    this.form.patchValue({ vehiculo_id: d.vehiculo_id }); campos.add('vehiculo_id');
    if (d.galones !== null) { this.form.patchValue({ galones: d.galones }); campos.add('galones'); }
    if (d.monto !== null) { this.form.patchValue({ monto: d.monto }); campos.add('monto'); }
    if (d.km !== null) { this.form.patchValue({ kilometraje: d.km }); campos.add('kilometraje'); }
    if (d.estacion) {
      const match = this.estaciones().find((e) => e.nombre.toLowerCase() === d.estacion!.toLowerCase());
      this.form.patchValue({ estacionSel: match ? match.nombre : 'Otro', estacion: match ? null : d.estacion });
      campos.add('estacionSel');
    }
    if (d.producto) { this.form.patchValue({ producto: d.producto }); campos.add('producto'); }
    this.aplicandoPrefillCompa = false;
    this.prellenadoCompa.set(campos);
    this.avisoCompa.set(true);
  }

  // ── BV5 — borrador de echada ────────────────────────────────────────────────
  private tieneContenidoBorrador(v: Record<string, unknown>): boolean {
    return !!(v['vehiculo_id'] || v['kilometraje'] || v['galones'] || v['monto'] || v['tarjeta'] || v['titular'] || v['notas']);
  }
  private guardarBorrador() {
    if (!this.drawerOpen() || typeof localStorage === 'undefined') return;
    const v = this.form.getRawValue() as Record<string, unknown>;
    if (!this.tieneContenidoBorrador(v)) return;
    try { localStorage.setItem(this.DRAFT_KEY, JSON.stringify({ v, ts: Date.now() })); } catch { /* cuota / modo privado */ }
  }
  private leerBorrador(): Record<string, unknown> | null {
    if (typeof localStorage === 'undefined') return null;
    try { const s = localStorage.getItem(this.DRAFT_KEY); return s ? (JSON.parse(s)?.v ?? null) : null; } catch { return null; }
  }
  private limpiarBorrador() {
    this.borradorPendiente.set(null);
    if (typeof localStorage !== 'undefined') { try { localStorage.removeItem(this.DRAFT_KEY); } catch { /* noop */ } }
  }
  retomarBorrador() {
    const b = this.borradorPendiente();
    if (b) this.form.patchValue(b);
    this.borradorPendiente.set(null); // el banner se va; el borrador sigue hasta registrar
    // CV1.6 — retomó el borrador: lo de Compa NO se aplica (no se pisa lo que ya tenía).
    if (this.compaPendientePorAplicar) {
      this.compaPendientePorAplicar = null;
      this.toast.info(this.i18n.t('Compa había preparado otra echada'), 'No se aplicó: tenías un borrador sin terminar.');
    }
  }
  descartarBorrador() {
    this.limpiarBorrador();
    // CV1.6 — descartó el borrador: ahora sí se aplican los datos de Compa (si los había).
    if (this.compaPendientePorAplicar) {
      const datos = this.compaPendientePorAplicar;
      this.compaPendientePorAplicar = null;
      this.aplicarPrefillCompa(datos);
    }
  }

  private clearFiles() {
    const r = this.reciboPreview(); if (r) URL.revokeObjectURL(r);
    const t = this.tableroPreview(); if (t) URL.revokeObjectURL(t);
    this.reciboFile.set(null); this.tableroFile.set(null);
    this.reciboPreview.set(null); this.tableroPreview.set(null);
  }

  onFileSelected(slot: 'recibo' | 'tablero', event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0] ?? null;
    if (slot === 'recibo') {
      const prev = this.reciboPreview(); if (prev) URL.revokeObjectURL(prev);
      this.reciboFile.set(file);
      this.reciboPreview.set(file ? URL.createObjectURL(file) : null);
    } else {
      const prev = this.tableroPreview(); if (prev) URL.revokeObjectURL(prev);
      this.tableroFile.set(file);
      this.tableroPreview.set(file ? URL.createObjectURL(file) : null);
    }
    // CF4 — al subir la foto, leer el recibo en segundo plano y rellenar (el usuario confirma).
    if (file) void this.leerReciboAuto();
  }

  // ── CF4 — lectura automática del recibo (visión) ───────────────────────────
  leyendoRecibo = signal(false);
  lecturaError = signal('');
  leidoCampos = signal<string[]>([]);       // campos auto-rellenados (chip "Leído del recibo")
  lecturaSugerencias = signal<{ campo: string; etiqueta: string; valor: string; conf: number }[]>([]);
  lecturaCruda = signal<LecturaRecibo | null>(null); // CF4 — lo leído, para comparar al guardar

  /** Reduce una imagen a ~1600 px de lado mayor y devuelve base64 (sin el prefijo data:). */
  private async imagenBase64(file: File, max = 1600): Promise<{ data: string; mime: string }> {
    const bitmap = await createImageBitmap(file);
    const escala = Math.min(1, max / Math.max(bitmap.width, bitmap.height));
    const w = Math.round(bitmap.width * escala), h = Math.round(bitmap.height * escala);
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    ctx.drawImage(bitmap, 0, 0, w, h);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
    return { data: dataUrl.split(',')[1] ?? '', mime: 'image/jpeg' };
  }

  // CF4 — bandera "No coincide con el recibo": lo confirmado difiere > 2% de lo leído.
  private formTick = toSignal(this.form.valueChanges, { initialValue: null });
  discrepanciaRecibo = computed(() => {
    this.formTick(); // recomputa al editar galones/monto
    const l = this.lecturaCruda();
    if (!l) return '';
    const dif: string[] = [];
    const chk = (leido: number | null, actual: number | null, etq: string) => {
      if (leido == null || actual == null || leido === 0) return;
      if (Math.abs(actual - leido) / Math.abs(leido) > 0.02) dif.push(`${etq} (recibo ${leido}, tú ${actual})`);
    };
    const g = this.form.controls.galones.value;
    const m = this.form.controls.monto.value;
    chk(l.galones, g ?? null, 'galones');
    chk(l.monto, m ?? null, 'monto');
    return dif.length ? 'No coincide con el recibo: ' + dif.join(' · ') : '';
  });

  async leerReciboAuto() {
    const recibo = this.reciboFile();
    if (!recibo || this.leyendoRecibo()) return;
    this.leyendoRecibo.set(true);
    this.lecturaError.set('');
    try {
      const imgs: { tipo: 'recibo' | 'tablero' | 'bomba'; data: string; mime: string }[] = [];
      imgs.push({ tipo: 'recibo', ...(await this.imagenBase64(recibo)) });
      const tablero = this.tableroFile();
      if (tablero) imgs.push({ tipo: 'tablero', ...(await this.imagenBase64(tablero)) });

      const res = await this.combustibleService.leerRecibo(imgs);
      if (!res.ok || !res.lectura) { this.lecturaError.set(res.error ?? 'No se pudo leer el recibo.'); return; }
      this.aplicarLectura(res.lectura, res.confianza ?? {});
    } catch (e: unknown) {
      this.lecturaError.set(e instanceof Error ? e.message : 'No se pudo leer el recibo.');
    } finally {
      this.leyendoRecibo.set(false);
    }
  }

  /** Rellena los campos con confianza ≥ 0.9; los de confianza menor se ofrecen como sugerencia. */
  private aplicarLectura(l: LecturaRecibo, conf: Record<string, number>) {
    this.lecturaCruda.set(l);
    const UMBRAL = 0.9;
    const llenados: string[] = [];
    const sugerencias: { campo: string; etiqueta: string; valor: string; conf: number }[] = [];
    const set = (campo: keyof LecturaRecibo, etiqueta: string, apply: (v: string) => void) => {
      const val = l[campo];
      if (val === null || val === undefined || val === '') return;
      const c = conf[campo as string] ?? 0;
      if (c >= UMBRAL) { apply(String(val)); llenados.push(etiqueta); }
      else sugerencias.push({ campo: etiqueta, etiqueta, valor: String(val), conf: c });
    };
    set('galones', 'Galones', (v) => this.form.get('galones')?.setValue(Number(v) as never));
    set('monto', 'Monto', (v) => this.form.get('monto')?.setValue(Number(v) as never));
    set('km', 'Kilometraje', (v) => this.form.get('kilometraje')?.setValue(Number(v) as never));
    set('estacion', 'Estación', (v) => { this.form.get('estacionSel')?.setValue('Otro'); this.form.get('estacion')?.setValue(v); });
    set('fecha', 'Fecha', (v) => this.form.get('fecha')?.setValue(v));
    set('tarjeta_ult4', 'Tarjeta', (v) => this.form.get('tarjeta')?.setValue(v));
    // CW5 — brecha de paridad: el recibo también trae producto y número de
    // recibo, pero antes se descartaban. "producto" solo se auto-rellena si el
    // texto leído resuelve a un valor válido del <select> (diesel|gasolina);
    // si no (p. ej. "GLP"), se deja como sugerencia aunque la confianza sea alta,
    // porque forzar un valor inválido en el <select> lo dejaría en blanco.
    const prodVal = l.producto;
    if (prodVal) {
      const { producto, subtipo } = normalizarProductoRecibo(prodVal);
      const c = conf['producto'] ?? 0;
      if (producto && c >= UMBRAL) {
        this.form.get('producto')?.setValue(producto);
        if (subtipo) this.form.get('subtipo')?.setValue(subtipo);
        llenados.push('Producto');
      } else {
        sugerencias.push({ campo: 'producto', etiqueta: 'Producto', valor: prodVal, conf: c });
      }
    }
    set('numero_recibo', 'Número de recibo', (v) => this.form.get('numero_recibo')?.setValue(v));
    this.leidoCampos.set(llenados);
    this.lecturaSugerencias.set(sugerencias);
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    const recibo = this.reciboFile();
    const tablero = this.tableroFile();
    if (!recibo || !tablero) {
      this.saveError.set('Ambas fotos (recibo y tablero) son obligatorias.');
      return;
    }

    const raw = this.form.getRawValue();
    // CZ1 — bloquea retroceso/exceso contra las lecturas CON FECHA del vehículo
    // (echadas, inspecciones, entregas, mantenimientos); exige confirmar un salto
    // inverosímil (ámbar). Ya NO compara contra el odómetro vivo (sin fecha), que
    // rechazaba cualquier echada retroactiva con km menor al actual aunque fuera
    // correcta para su fecha (mismo bug que CH1 ya resolvió para mantenimientos).
    const km = this.kmValidacion();
    const kmForzando = km?.nivel === 'error' && this.esFlotaElevado() && this.kmForzarAbierto();
    if (km?.nivel === 'error' && !kmForzando) {
      this.saveError.set(km.mensaje ?? 'El kilometraje no es coherente con las lecturas del vehículo.');
      return;
    }
    if (kmForzando && !this.kmMotivo().trim()) {
      this.saveError.set('Explica el motivo para forzar este kilometraje.');
      return;
    }
    if (km?.nivel === 'aviso' && !this.kmConfirmado()) {
      this.saveError.set('Marca "Sí, es correcto" para confirmar el kilometraje, o corrígelo.');
      return;
    }

    // AW3 — validación de UX (el servidor la vuelve a hacer por integridad):
    // tope de galones por capacidad de tanque + banda de precio.
    const gal = raw.galones ?? 0;
    const esPersona = !!raw.titular_es_persona;
    const cap = esPersona ? this.flotaConfig.capNoVehiculo() : this.capVehiculoSel();
    if (cap > 0 && gal > cap * this.flotaConfig.margenBloqueo()) {
      this.saveError.set(
        `La cantidad de galones (${gal}) supera la capacidad estimada del ${esPersona ? 'depósito' : 'tanque'} (~${cap} gal). Verifica el valor — ¿sobró un punto o coma?`,
      );
      return;
    }
    const montoNum = raw.monto ?? 0;
    if (montoNum > 0 && gal > 0) {
      const precio = montoNum / gal;
      if (precio < this.flotaConfig.precioGalMin() || precio > this.flotaConfig.precioGalMax()) {
        this.saveError.set(
          `El precio por galón resultante (RD$${precio.toFixed(2)}) está fuera de la banda plausible (RD$${this.flotaConfig.precioGalMin()}–RD$${this.flotaConfig.precioGalMax()}). Revisa galones y monto.`,
        );
        return;
      }
    }

    this.saving.set(true);
    this.saveError.set('');

    // AC11 — depósito en obra: no entra a conciliación de estación, así que no se
    // envían estación/producto/tarjeta/titular; el monto es opcional.
    const deposito = raw.origen === 'deposito_obra';
    const payload: RegistroCombustibleFormData = {
      vehiculo_id: raw.vehiculo_id!,
      conductor_id: raw.conductor_id || null,
      fecha: raw.fecha!,
      kilometraje: raw.kilometraje!,
      galones: raw.galones!,
      monto: raw.monto ?? 0,
      estacion: deposito
        ? null
        : raw.estacionSel === 'Otro' ? raw.estacion?.trim() || 'Otro' : raw.estacionSel || null,
      notas: raw.notas?.trim() || null,
      // Z23.4 — datos de conciliación (solo aplican a estación).
      producto: deposito ? null : raw.producto || null,
      subtipo: deposito ? null : raw.subtipo || null, // AA20
      // CW5 — número de recibo/ticket; un depósito/garrafón en obra no trae ticket de estación.
      numero_recibo: deposito ? null : raw.numero_recibo?.trim() || null,
      tarjeta: deposito ? null : raw.tarjeta?.trim() || null,
      titular: deposito ? null : (raw.titular_es_persona ? raw.titular?.trim() || null : null),
      titular_es_persona: deposito ? false : !!raw.titular_es_persona,
      // AC11 — origen + obra asociada.
      origen: deposito ? 'deposito_obra' : 'estacion',
      proyecto_id: deposito ? raw.proyecto_id || null : null,
    };

    // DH2 — excepción con motivo (solo tiene efecto en el servidor si el choque
    // de km es real y el usuario es flota-elevado; ver validar_km_vehiculo).
    const kmOpts = kmForzando ? { kmForzar: true, kmMotivo: this.kmMotivo().trim() } : {};

    try {
      let res = await this.combustibleService.registrar(payload, recibo, tablero, kmOpts);

      // AW3 — el servidor pidió confirmar un valor inusual (alto pero no imposible).
      if (res.needsConfirm) {
        this.saving.set(false);
        if (!confirm(res.message)) return; // el usuario canceló → no se registra
        this.saving.set(true);
        res = await this.combustibleService.registrar(payload, recibo, tablero, {
          confirmado: true,
          clientUuid: res.clientUuid,
          ...kmOpts,
        });
        if (res.needsConfirm) return; // no debería repetir; corte de seguridad
      }

      const { registro, derivados } = res;
      this.registros.update((list) => [registro, ...list]);
      this.drawerOpen.set(false);
      this.clearFiles();
      this.limpiarBorrador(); // BV5 — echada registrada → el borrador ya no aplica

      // CN4 (Nota #204) — momento "combustible" al registrar (como el resto de Flota).
      this.motion.momento('combustible', { texto: this.i18n.t('Combustible registrado') });

      if (derivados.alerta_consumo) {
        // AW2 — anomalía con dirección: alto = error de dato (revisar lectura),
        // bajo = posible falla mecánica (aviso a mantenimiento).
        if (derivados.direccion_alerta === 'alto') {
          this.toast.warning(
            this.i18n.t('Revisa la lectura'),
            `${derivados.motivo_alerta ?? `${derivados.rendimiento_km_gal} km/gal, inusualmente alto.`} Se pidió revisar la lectura (no es ticket de mantenimiento).`,
          );
        } else {
          this.combustibleService.notificarConsumoAnormal(registro); // email no bloqueante
          this.toast.warning(
            this.i18n.t('Consumo anormal detectado'),
            `${derivados.motivo_alerta ?? `${derivados.rendimiento_km_gal} km/gal, por debajo de lo normal.`} Se notificó a Flota.`,
          );
        }
      } else {
        const rendTxt = derivados.rendimiento_km_gal != null
          ? `${derivados.rendimiento_km_gal} km/gal` : 'primera echada del vehículo';
        this.toast.success(this.i18n.t('Combustible registrado'), `Rendimiento: ${rendTxt}.`);
      }
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  // ── Detail ───────────────────────────────────────────────
  async openDetail(row: RegistroCombustible) {
    this.detailOpen.set(true);
    this.selected.set(row);
    this.detailReciboUrl.set(null);
    this.detailTableroUrl.set(null);
    this.detailBombaUrl.set(null); // Y4
    this.loadingDetail.set(true);
    try {
      const [recibo, tablero, bomba] = await Promise.all([
        this.combustibleService.getFotoUrl(row.foto_recibo_path),
        this.combustibleService.getFotoUrl(row.foto_tablero_path),
        this.combustibleService.getFotoUrl(row.foto_bomba_path), // Y4
      ]);
      this.detailReciboUrl.set(recibo);
      this.detailTableroUrl.set(tablero);
      this.detailBombaUrl.set(bomba); // Y4
    } finally {
      this.loadingDetail.set(false);
    }
  }
  closeDetail() { this.detailOpen.set(false); }

  // ── T2 — datos de prueba (solo admin) ────────────────────
  /** Marca o desmarca un registro como dato de prueba. */
  async marcarPrueba(r: RegistroCombustible, valor: boolean) {
    if (!this.esAdmin()) return;
    try {
      await this.datosPrueba.marcar('registros_combustible', r.id, valor);
      this.registros.update((list) => list.map((x) => (x.id === r.id ? { ...x, es_prueba: valor } : x)));
      this.selected.update((s) => (s && s.id === r.id ? { ...s, es_prueba: valor } : s));
      this.toast.success(this.i18n.t(valor ? 'Marcado como dato de prueba' : 'Ya no es dato de prueba'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  /** Elimina definitivamente un registro de prueba (solo admin). */
  async eliminarPrueba(r: RegistroCombustible) {
    if (!this.esAdmin() || !r.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar este dato de prueba? Esta acción no se puede deshacer.'))) return;
    try {
      await this.datosPrueba.eliminar('registros_combustible', r.id);
      this.registros.update((list) => list.filter((x) => x.id !== r.id));
      this.detailOpen.set(false);
      this.toast.success(this.i18n.t('Dato de prueba eliminado'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  /** T5 — referencias para el "Análisis automático" del detalle. */
  esperadoDeVehiculo(vehiculoId: string): number | null {
    return this.vehiculos().find((v) => v.id === vehiculoId)?.rendimiento_esperado_km_gal ?? null;
  }
  promedioVehiculo(vehiculoId: string): number | null {
    // AW3 — mismo criterio "sano" que el servidor (excluye invalidadas/outliers).
    const rends = this.rendimientosSanos(vehiculoId);
    return rends.length ? rends.reduce((a, b) => a + b, 0) / rends.length : null;
  }
  promedioFlota(): number | null {
    const piso = this.flotaConfig.rendimientoMinimoKmGal();
    const techo = this.flotaConfig.rendimientoMaximoKmGal();
    const distMin = this.flotaConfig.distMinKm();
    const rends = this.registros()
      .filter((r) => !r.invalidada && r.rendimiento_km_gal != null &&
        (r.km_recorridos ?? 0) >= distMin &&
        (r.rendimiento_km_gal as number) >= piso && (r.rendimiento_km_gal as number) <= techo)
      .map((r) => r.rendimiento_km_gal as number);
    return rends.length ? rends.reduce((a, b) => a + b, 0) / rends.length : null;
  }

  /** Precio/galón promedio de la flota en el mes del registro (análisis). */
  precioPromedioFlotaMes(row: RegistroCombustible): number | null {
    const ym = row.fecha.slice(0, 7);
    const precios = this.registros()
      .filter((r) => r.fecha.startsWith(ym) && r.precio_por_galon != null)
      .map((r) => r.precio_por_galon as number);
    return precios.length ? precios.reduce((a, b) => a + b, 0) / precios.length : null;
  }

  /** AC11 — nombre de la obra asociada a una echada de depósito (o null). */
  proyectoNombre(id: string | null | undefined): string | null {
    if (!id) return null;
    const p = this.proyectos().find((x) => x.id === id);
    return p ? (p.codigo ? `${p.codigo} · ${p.nombre}` : p.nombre) : null;
  }

  /** AC11 — etiqueta legible del origen de la echada. */
  origenLabel(r: RegistroCombustible): string {
    return r.origen === 'deposito_obra' ? 'Depósito en obra' : 'Estación';
  }

  // ── AW3 — Panel de saneamiento de echadas (solo admin) ────
  saneamientoOpen = signal(false);
  loadingSospechosas = signal(false);
  // BQ3 — null = no cargado / error (distinto de [] = "no hay"). Regla 8.
  sospechosas = signal<EchadaSospechosa[] | null>(null);
  sospechosasError = signal<string | null>(null);

  async toggleSaneamiento() {
    const open = !this.saneamientoOpen();
    this.saneamientoOpen.set(open);
    if (open) await this.cargarSospechosas();
  }

  async cargarSospechosas() {
    if (!this.esFlotaElevado()) return;
    this.loadingSospechosas.set(true);
    this.sospechosasError.set(null);
    try {
      this.sospechosas.set(await this.combustibleService.echadasSospechosas());
    } catch (e: unknown) {
      // BQ3 — no dejar la lista en []: eso pintaría "Todo limpio" mintiendo.
      this.sospechosas.set(null);
      this.sospechosasError.set(e instanceof Error ? e.message : 'Error inesperado');
      this.toast.error(this.i18n.t('No se pudieron cargar las echadas sospechosas'), this.sospechosasError() ?? undefined);
    } finally {
      this.loadingSospechosas.set(false);
    }
  }

  /** Invalida (excluye de promedios/KPIs/incentivo) una echada, con traza. */
  async invalidarEchada(e: EchadaSospechosa) {
    if (!this.esFlotaElevado()) return;
    const motivo = prompt('Motivo para excluir esta echada (queda en la traza):', 'Dato inválido');
    if (motivo === null) return;
    try {
      await this.combustibleService.sanearEchada(e.id, 'invalidar', { motivo });
      this.toast.success(this.i18n.t('Echada excluida'), 'Fuera de promedios, KPIs e incentivo. Se conserva el registro.');
      await Promise.all([this.loadAll(), this.cargarSospechosas()]);
    } catch (err: unknown) {
      this.toast.error(this.i18n.t('No se pudo excluir'), err instanceof Error ? err.message : undefined);
    }
  }

  /** Corrige los galones de una echada (caso decimal perdido), con traza. */
  async corregirEchada(e: EchadaSospechosa) {
    if (!this.esFlotaElevado()) return;
    const txt = prompt(
      `Galones correctos para esta echada (actual: ${e.galones}).\nEj.: si se registró 34118 y era 34.118, escribe 34.118`,
      String(e.galones ?? ''),
    );
    if (txt === null) return;
    const galones = Number(txt.replace(',', '.'));
    if (!Number.isFinite(galones) || galones <= 0) {
      this.toast.error(this.i18n.t('Valor inválido'), 'Escribe una cantidad de galones válida.');
      return;
    }
    try {
      await this.combustibleService.sanearEchada(e.id, 'corregir', { galones, motivo: 'Corrección de galones (AW3)' });
      this.toast.success(this.i18n.t('Echada corregida'), 'Se recalcularon rendimiento y promedios.');
      await Promise.all([this.loadAll(), this.cargarSospechosas()]);
    } catch (err: unknown) {
      this.toast.error(this.i18n.t('No se pudo corregir'), err instanceof Error ? err.message : undefined);
    }
  }

  get f() { return this.form.controls; }
}
