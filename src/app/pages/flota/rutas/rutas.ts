import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  effect,
  OnInit,
} from '@angular/core';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { ActivatedRoute } from '@angular/router';
import { RutasService, RutaDetalleTransporte } from '../../../../shared/services/rutas.service';
import { VehiculosService, VehiculoAsignado } from '../../../../shared/services/vehiculos.service';
import { ConductoresService } from '../../../../shared/services/conductores.service';
import { ProyectosService } from '../../../../shared/services/proyectos.service';
import { BodegasService } from '../../../../shared/services/bodegas.service';
import { Bodega } from '../../../../shared/models/bodega.model';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import { Ruta, RutaFormData, RutaEstado, RutaTipo, RutaParada, RutaFoto, RUTA_ESTADOS, RUTA_TIPO_META, destinoCoords, duracionRealMin } from '../../../../shared/models/ruta.model';
import { Vehiculo, identificacionVehiculo } from '../../../../shared/models/vehiculo.model';
import { Conductor } from '../../../../shared/models/conductor.model';
import { Proyecto } from '../../../../shared/models/proyecto.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { VehiculoPicker } from '../../../../shared/components/vehiculo-picker/vehiculo-picker';
import { WeatherCard } from '../../../../shared/context/weather-card/weather-card';
import { LocationPicker, UbicacionSeleccionada } from '../../../../shared/context/location-picker/location-picker';
import { RoutingService } from '../../../../shared/context/routing.service';
import { GeocodingService } from '../../../../shared/context/geocoding.service';
import { RutasClimaService, RutaClima } from '../../../../shared/context/rutas-clima.service';
import { formatFechaDisplay, formatearDuracion, todayIso } from '../../../../shared/utils/fecha.util';
import { traducir } from '../../../../shared/utils/dominio-labels.util';
import { Paginator } from '../../../../shared/ui/paginator/paginator';
import { AudioNotas } from '../../../../shared/components/audio-notas/audio-notas';
import { Lightbox } from '../../../../shared/ui/lightbox/lightbox';
import { TrayectoriaModal } from '../../../../shared/components/trayectoria-modal/trayectoria-modal';
import { Icon } from '../../../../shared/ui/icon/icon';
import { HighlightItemDirective } from '../../../../shared/directives/highlight-item.directive';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { MotionService } from '../../../../shared/services/motion.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { localeActual } from '../../../../shared/i18n/locale.util';

type ObraDestino = Pick<Proyecto, 'id' | 'codigo' | 'nombre' | 'latitud' | 'longitud'>;

/** AC13 — parada editable en el formulario (antes de guardarse vía set_ruta_paradas). */
interface ParadaEdit {
  ubicacion: string;
  lat: number | null;
  lng: number | null;
  notas: string;
  proyecto_id: string | null;
}

@Component({
  selector: 'app-rutas',
  imports: [ReactiveFormsModule, FormDrawer, WeatherCard, LocationPicker, VehiculoPicker, Skeleton, Paginator, AudioNotas, Lightbox, TrayectoriaModal, Icon, HighlightItemDirective, StaggerDirective, TranslatePipe],
  templateUrl: './rutas.html',
  styleUrl: './rutas.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Rutas implements OnInit {
  formatFecha = formatFechaDisplay;
  formatDur = formatearDuracion; // U23 — duración legible ("1 h 28 min")
  readonly idVehiculo = identificacionVehiculo;
  // AU15 — etiqueta legible del estado del conduce (diccionario central).
  readonly estadoConduce = (v: string | null | undefined) => traducir('conduce_estado', v);

  private route = inject(ActivatedRoute);
  private rutasService = inject(RutasService);
  private vehiculosService = inject(VehiculosService);
  private conductoresService = inject(ConductoresService);
  private proyectosService = inject(ProyectosService);
  private bodegasService = inject(BodegasService);
  private rutasClima = inject(RutasClimaService);
  private routingService = inject(RoutingService);
  private geocoding = inject(GeocodingService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private datosPrueba = inject(DatosPruebaService);
  private motion = inject(MotionService);

  // T2 — solo admin ve/gestiona datos de prueba.
  esAdmin = computed(() => this.userService.hasRole('admin'));
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  mostrarPrueba = this.datosPruebaViewSvc.ver;

  // ── Data state ──────────────────────────────────────────
  rutas = signal<Ruta[]>([]);
  vehiculos = signal<Vehiculo[]>([]);
  conductores = signal<Conductor[]>([]);
  obrasDestino = signal<ObraDestino[]>([]);
  /** U22 — almacenes con coordenadas, usables como origen/destino. */
  almacenes = signal<Bodega[]>([]);
  rutasClimaMap = signal<Map<string, RutaClima>>(new Map());
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  // ── Destination weather (drawer) ─────────────────────────
  private destinoProyectoId = signal<string | null>(null);
  private destinoLat = signal<number | null>(null);
  private destinoLng = signal<number | null>(null);
  private formFecha = signal<string>('');
  drawerClima = signal<RutaClima | null>(null);

  // ── Origin + auto route estimate (drawer) ────────────────
  private origenLat = signal<number | null>(null);
  private origenLng = signal<number | null>(null);
  calculandoRuta = signal(false);
  autoEstimado = signal(false);

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedEstado = signal('');

  readonly RUTA_ESTADOS = RUTA_ESTADOS;
  readonly today = todayIso();

  // ── Create/edit drawer ────────────────────────────────────
  drawerOpen = signal(false);
  editingId = signal<string | null>(null);

  // ── AC13 — Paradas intermedias (multi-stop) del formulario ──
  paradas = signal<ParadaEdit[]>([]);

  // ── AC6 — Fotos de evidencia a subir al crear/editar la ruta ──
  fotoFiles = signal<File[]>([]);
  fotoPreviews = signal<string[]>([]);

  // ── AC8 — vehículos ya retenidos/asignados (por vehiculo_id) ──
  private asignadosMap = signal<Map<string, VehiculoAsignado>>(new Map());
  /** Solo los que tiene OTRA persona (excluye los del usuario actual). */
  asignadosOtros = computed(() => {
    const self = this.userService.profile()?.id ?? null;
    const out = new Map<string, { nombre: string; motivo: string }>();
    for (const [id, a] of this.asignadosMap()) {
      if (a.usuario_id !== self) out.set(id, { nombre: a.nombre, motivo: a.motivo });
    }
    return out;
  });

  // ── R3 — Detalle de ruta (read-only) ─────────────────────
  detailOpen = signal(false);
  detailRuta = signal<Ruta | null>(null);
  /** Coordenadas del destino de la ruta en detalle (para mini-mapa + clima). */
  detailDestino = computed(() => {
    const r = this.detailRuta();
    return r ? destinoCoords(r) : null;
  });

  /** Z22.2 — conduces + notas de voz de la ruta en detalle. */
  detalleTransporte = signal<RutaDetalleTransporte | null>(null);
  detalleTransporteCargando = signal(false);

  // ── AC13/AC6 — paradas y fotos de la ruta en detalle (read-only) ──
  detailParadas = signal<RutaParada[]>([]);
  detailFotos = signal<(RutaFoto & { url: string })[]>([]);
  /** AC6 — foto abierta en grande (lightbox in-page). */
  fotoLightbox = signal<string | null>(null);
  /** AU5 — ruta cuya trayectoria se está viendo (replay). */
  trayectoriaRutaId = signal<string | null>(null);
  verTrayectoria(id: string) { this.trayectoriaRutaId.set(id); }
  cerrarTrayectoria() { this.trayectoriaRutaId.set(null); }

  openDetail(r: Ruta) {
    this.detailRuta.set(r);
    this.detailOpen.set(true);
    this.detailParadas.set([]);
    this.detailFotos.set([]);
    this.cargarTransporte(r.id);
    void this.cargarParadasFotos(r.id);
  }

  private async cargarParadasFotos(rutaId: string) {
    try {
      const [paradas, fotos] = await Promise.all([
        this.rutasService.getParadas(rutaId),
        this.rutasService.getRutaFotos(rutaId),
      ]);
      this.detailParadas.set(paradas);
      this.detailFotos.set(fotos.filter((f) => f.url));
    } catch {
      /* no bloquea el detalle si falla */
    }
  }

  /** AC6 — abre una foto de la ruta en grande (URL original firmada). */
  async abrirFotoLightbox(path: string) {
    const url = await this.rutasService.getRutaFotoUrl(path);
    if (url) this.fotoLightbox.set(url);
  }

  private async cargarTransporte(rutaId: string) {
    this.detalleTransporte.set(null);
    this.detalleTransporteCargando.set(true);
    try {
      this.detalleTransporte.set(await this.rutasService.getDetalleTransporte(rutaId));
    } catch {
      /* no bloquea el detalle si falla */
    } finally {
      this.detalleTransporteCargando.set(false);
    }
  }
  closeDetail() {
    this.detailOpen.set(false);
  }

  // ── T2 — datos de prueba (solo admin) ────────────────────
  /** Marca o desmarca una ruta como dato de prueba. */
  async marcarPrueba(r: Ruta, valor: boolean) {
    if (!this.esAdmin()) return;
    try {
      await this.datosPrueba.marcar('rutas', r.id, valor);
      this.rutas.update((list) => list.map((x) => (x.id === r.id ? { ...x, es_prueba: valor } : x)));
      this.detailRuta.update((d) => (d && d.id === r.id ? { ...d, es_prueba: valor } : d));
      this.toast.success(this.i18n.t(valor ? 'Marcado como dato de prueba' : 'Ya no es dato de prueba'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  /** Elimina definitivamente una ruta de prueba (solo admin). */
  async eliminarPrueba(r: Ruta) {
    if (!this.esAdmin() || !r.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar este dato de prueba? Esta acción no se puede deshacer.'))) return;
    try {
      await this.datosPrueba.eliminar('rutas', r.id);
      this.rutas.update((list) => list.filter((x) => x.id !== r.id));
      this.detailOpen.set(false);
      this.toast.success(this.i18n.t('Dato de prueba eliminado'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  form = new FormGroup({
    tipo: new FormControl<RutaTipo>('material', [Validators.required]),
    vehiculo_id: new FormControl('', [Validators.required]),
    conductor_id: new FormControl<string | null>(null),
    origen: new FormControl('', [Validators.required]),
    destino: new FormControl('', [Validators.required]),
    origen_lat: new FormControl<number | null>(null),
    origen_lng: new FormControl<number | null>(null),
    destino_proyecto_id: new FormControl<string | null>(null),
    destino_lat: new FormControl<number | null>(null),
    destino_lng: new FormControl<number | null>(null),
    fecha: new FormControl(this.today, [Validators.required]),
    km_estimado: new FormControl<number | null>(null, [Validators.min(0)]),
    tiempo_estimado_min: new FormControl<number | null>(null, [Validators.min(0)]),
    estado: new FormControl<RutaEstado>('planificada', [Validators.required]),
    notas: new FormControl<string | null>(null),
  });

  constructor() {
    // Keep the drawer's destination weather in sync with the picked obra/point + date.
    effect(() => {
      const coords = this.drawerDestinoCoords();
      const fecha = this.formFecha();
      if (!this.drawerOpen() || !coords || !fecha) {
        this.drawerClima.set(null);
        return;
      }
      void this.cargarDrawerClima(coords.latitud, coords.longitud, fecha);
    });
  }

  // ── Registrar real drawer ──────────────────────────────────
  registrarDrawerOpen = signal(false);
  registrarTarget = signal<Ruta | null>(null);
  registrarForm = new FormGroup({
    km_real: new FormControl<number | null>(null, [Validators.min(0)]),
    tiempo_real_min: new FormControl<number | null>(null, [Validators.min(0)]),
    estado: new FormControl<RutaEstado>('completada', [Validators.required]),
  });

  // ── Computed ─────────────────────────────────────────────
  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const estado = this.selectedEstado();
    // T2 — admin: oculta datos de prueba salvo que active el toggle (no-admin nunca los recibe).
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    return this.rutas().filter((r) => {
      if (r.es_prueba && !verPrueba) return false;
      if (
        q &&
        !r.origen.toLowerCase().includes(q) &&
        !r.destino.toLowerCase().includes(q) &&
        !(r.vehiculo?.placa ?? '').toLowerCase().includes(q)
      ) {
        return false;
      }
      if (estado && r.estado !== estado) return false;
      return true;
    });
  });

  page = signal(1);
  readonly PAGE_SIZE = 20;
  paginated = computed(() => {
    const start = (this.page() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  // QA-001 — un vehículo dado de baja o no disponible no puede asignarse a una ruta.
  activeVehiculos = computed(() =>
    this.datosPruebaViewSvc.visibles(this.vehiculos()).filter(
      (v) => v.activo && v.estado !== 'no_disponible' && v.estado !== 'baja' && v.estado !== 'alquilada',
    ),
  );
  activeConductores = computed(() =>
    this.datosPruebaViewSvc.visibles(this.conductores()).filter((c) => c.activo),
  );

  private obrasMap = computed(() => new Map(this.obrasDestino().map((o) => [o.id, o])));

  /** Destination coordinates currently selected in the drawer (obra wins over point). */
  drawerDestinoCoords = computed<{ latitud: number; longitud: number } | null>(() => {
    const pid = this.destinoProyectoId();
    if (pid) {
      const o = this.obrasMap().get(pid);
      if (o?.latitud != null && o?.longitud != null) return { latitud: o.latitud, longitud: o.longitud };
    }
    const lat = this.destinoLat();
    const lng = this.destinoLng();
    if (lat != null && lng != null) return { latitud: lat, longitud: lng };
    return null;
  });

  drawerTitle = computed(() => (this.editingId() ? 'Editar ruta' : 'Planificar ruta'));
  obraSeleccionada = computed(() => !!this.destinoProyectoId());

  private async cargarDrawerClima(latitud: number, longitud: number, fecha: string) {
    try {
      this.drawerClima.set(await this.rutasClima.getClimaDestino({ latitud, longitud }, fecha));
    } catch {
      this.drawerClima.set(null);
    }
  }

  async ngOnInit() {
    await this.loadAll();
    // S16 — deep-link desde la notificación de ruta asignada (?item=): abre el detalle.
    // BQ9 — deep-link desde una incidencia del incentivo (?ruta=): abre el mismo detalle.
    const target =
      this.route.snapshot.queryParamMap.get('item') ??
      this.route.snapshot.queryParamMap.get('ruta');
    if (target) {
      const r = this.rutas().find((x) => x.id === target);
      if (r) {
        // Coloca la ruta en la página visible para que el highlight de la fila enganche.
        const idx = this.filtered().findIndex((x) => x.id === r.id);
        if (idx >= 0) this.page.set(Math.floor(idx / this.PAGE_SIZE) + 1);
        this.openDetail(r);
      }
    }
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [rutas, vehiculos, conductores, obras, bodegas] = await Promise.all([
        this.rutasService.getAll(),
        this.vehiculosService.getAll(),
        this.conductoresService.getAll(),
        this.proyectosService.getActivasConUbicacion(),
        this.bodegasService.getAll(),
      ]);
      this.rutas.set(rutas);
      this.vehiculos.set(vehiculos);
      this.conductores.set(conductores);
      this.obrasDestino.set(obras as ObraDestino[]);
      this.almacenes.set(
        this.datosPruebaViewSvc
          .visibles(bodegas)
          .filter((b) => b.latitud != null && b.longitud != null && b.activo),
      );
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar los datos.');
    } finally {
      this.loading.set(false);
    }
    // Weather-at-destination for upcoming trips — best-effort, after the list shows.
    void this.cargarClimaRutas();
    // AC8 — vehículos ya retenidos/asignados (para deshabilitarlos en el selector).
    void this.cargarAsignados();
  }

  /** AC8 — carga el mapa de vehículos retenidos/asignados (best-effort). */
  private async cargarAsignados() {
    try {
      this.asignadosMap.set(await this.vehiculosService.getVehiculosAsignados());
    } catch {
      /* enrichment only — si falla, el selector no anota nada */
    }
  }

  /** Trip-day weather for upcoming (not-yet-done) rutas that have a destination point. */
  private async cargarClimaRutas() {
    const hoy = this.today;
    const proximas = this.rutas()
      .filter((r) => (r.estado === 'planificada' || r.estado === 'en_curso') && r.fecha >= hoy)
      .map((r) => ({ id: r.id, coords: destinoCoords(r), fecha: r.fecha }))
      .filter((r): r is { id: string; coords: { latitud: number; longitud: number }; fecha: string } => r.coords !== null);
    if (proximas.length === 0) return;
    try {
      this.rutasClimaMap.set(await this.rutasClima.getClimaRutas(proximas));
    } catch {
      /* enrichment only */
    }
  }

  /** Advisory chip for a ruta row (null = none/favorable/past). */
  climaRuta(r: Ruta): RutaClima['recomendacion'] | null {
    return this.rutasClimaMap().get(r.id)?.recomendacion ?? null;
  }

  // ── Filters ──────────────────────────────────────────────
  onSearch(value: string) {
    this.searchQuery.set(value);
    this.page.set(1);
  }

  onEstadoChange(value: string) {
    this.selectedEstado.set(value);
    this.page.set(1);
  }

  clearFilters() {
    this.searchQuery.set('');
    this.selectedEstado.set('');
    this.page.set(1);
  }

  // ── Create/edit drawer ────────────────────────────────────
  openCreate() {
    this.editingId.set(null);
    this.saveError.set('');
    this.form.reset({ fecha: this.today, estado: 'planificada', tipo: 'material' });
    this.origenLat.set(null);
    this.origenLng.set(null);
    this.autoEstimado.set(false);
    this.syncDestinoSignals(null, null, null, this.today);
    this.paradas.set([]);
    this.limpiarFotos();
    this.drawerOpen.set(true);
  }

  openEdit(r: Ruta) {
    this.editingId.set(r.id);
    this.saveError.set('');
    this.form.reset({
      tipo: r.tipo ?? 'material',
      vehiculo_id: r.vehiculo_id,
      conductor_id: r.conductor_id,
      origen: r.origen,
      destino: r.destino,
      origen_lat: r.origen_lat ?? null,
      origen_lng: r.origen_lng ?? null,
      destino_proyecto_id: r.destino_proyecto_id,
      destino_lat: r.destino_lat,
      destino_lng: r.destino_lng,
      fecha: r.fecha,
      km_estimado: r.km_estimado,
      tiempo_estimado_min: r.tiempo_estimado_min,
      estado: r.estado,
      notas: r.notas,
    });
    this.origenLat.set(r.origen_lat ?? null);
    this.origenLng.set(r.origen_lng ?? null);
    this.autoEstimado.set(false);
    this.syncDestinoSignals(r.destino_proyecto_id, r.destino_lat, r.destino_lng, r.fecha);
    this.paradas.set([]);
    this.limpiarFotos();
    void this.cargarParadasEdit(r.id);
    this.drawerOpen.set(true);
  }

  /** AC13 — carga las paradas existentes al editar una ruta. */
  private async cargarParadasEdit(rutaId: string) {
    try {
      const paradas = await this.rutasService.getParadas(rutaId);
      this.paradas.set(
        paradas.map((p) => ({
          ubicacion: p.ubicacion,
          lat: p.lat ?? null,
          lng: p.lng ?? null,
          notas: p.notas ?? '',
          proyecto_id: p.proyecto_id ?? null,
        })),
      );
    } catch {
      /* si falla, se edita sin paradas precargadas */
    }
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  private syncDestinoSignals(pid: string | null, lat: number | null, lng: number | null, fecha: string) {
    this.destinoProyectoId.set(pid);
    this.destinoLat.set(lat);
    this.destinoLng.set(lng);
    this.formFecha.set(fecha);
  }

  // ── AC13 — Paradas intermedias (multi-stop) ──────────────
  agregarParada() {
    this.paradas.update((list) => [
      ...list,
      { ubicacion: '', lat: null, lng: null, notas: '', proyecto_id: null },
    ]);
  }

  quitarParada(i: number) {
    this.paradas.update((list) => list.filter((_, idx) => idx !== i));
  }

  moverParada(i: number, dir: -1 | 1) {
    const j = i + dir;
    this.paradas.update((list) => {
      if (j < 0 || j >= list.length) return list;
      const copia = [...list];
      [copia[i], copia[j]] = [copia[j], copia[i]];
      return copia;
    });
  }

  onParadaPicked(i: number, u: UbicacionSeleccionada) {
    this.paradas.update((list) =>
      list.map((p, idx) =>
        idx === i
          ? { ...p, lat: u.latitud, lng: u.longitud, ubicacion: p.ubicacion.trim() || u.direccion }
          : p,
      ),
    );
  }

  updateParadaCampo(i: number, campo: 'ubicacion' | 'notas', valor: string) {
    this.paradas.update((list) => list.map((p, idx) => (idx === i ? { ...p, [campo]: valor } : p)));
  }

  // ── AC6 — Fotos de evidencia de la ruta ──────────────────
  async onRutaFotosSelected(event: Event) {
    const input = event.target as HTMLInputElement;
    const files = Array.from(input.files ?? []);
    input.value = '';
    for (const file of files) {
      this.fotoFiles.update((l) => [...l, file]);
      this.fotoPreviews.update((l) => [...l, URL.createObjectURL(file)]);
    }
  }

  quitarRutaFoto(i: number) {
    const prev = this.fotoPreviews()[i];
    if (prev) URL.revokeObjectURL(prev);
    this.fotoFiles.update((l) => l.filter((_, idx) => idx !== i));
    this.fotoPreviews.update((l) => l.filter((_, idx) => idx !== i));
  }

  private limpiarFotos() {
    for (const p of this.fotoPreviews()) URL.revokeObjectURL(p);
    this.fotoFiles.set([]);
    this.fotoPreviews.set([]);
  }

  // ── Origin selection + auto route estimate ───────────────
  onOrigenPicked(u: UbicacionSeleccionada) {
    this.form.patchValue({ origen_lat: u.latitud, origen_lng: u.longitud });
    this.origenLat.set(u.latitud);
    this.origenLng.set(u.longitud);
    if (u.direccion) {
      this.form.patchValue({ origen: u.direccion });
    }
    void this.recalcularRuta();
  }

  /** "Usar mi ubicación actual" — geolocate the browser, set origin, then estimate. */
  usarUbicacionActual() {
    if (!('geolocation' in navigator)) {
      this.saveError.set('Tu navegador no permite obtener la ubicación actual.');
      return;
    }
    navigator.geolocation.getCurrentPosition(
      async (pos) => {
        const lat = pos.coords.latitude;
        const lng = pos.coords.longitude;
        this.form.patchValue({ origen_lat: lat, origen_lng: lng });
        this.origenLat.set(lat);
        this.origenLng.set(lng);
        const dir = await this.geocoding.reverse({ latitud: lat, longitud: lng });
        if (dir) this.form.patchValue({ origen: dir });
        void this.recalcularRuta();
      },
      () => {
        this.saveError.set('No se pudo obtener tu ubicación actual. Marca el origen en el mapa.');
      },
      { enableHighAccuracy: true, timeout: 10000 },
    );
  }

  /**
   * Auto-fill km/tiempo from the map (OSRM) whenever both origin and destination
   * points are known. Fields stay editable — this only patches the estimate.
   */
  async recalcularRuta() {
    const oLat = this.origenLat();
    const oLng = this.origenLng();
    const dest = this.drawerDestinoCoords();
    if (oLat == null || oLng == null || !dest) return;

    this.calculandoRuta.set(true);
    try {
      const res = await this.routingService.calcular(oLat, oLng, dest.latitud, dest.longitud);
      if (res) {
        this.form.patchValue({
          km_estimado: res.distancia_km,
          tiempo_estimado_min: res.duracion_min,
        });
        this.autoEstimado.set(true);
      }
    } finally {
      this.calculandoRuta.set(false);
    }
  }

  // ── Destination selection ────────────────────────────────
  onObraChange(proyectoId: string) {
    const id = proyectoId || null;
    // Picking an obra takes over the destination point; clear any manual point.
    this.form.patchValue({ destino_proyecto_id: id, destino_lat: null, destino_lng: null });
    this.destinoProyectoId.set(id);
    this.destinoLat.set(null);
    this.destinoLng.set(null);
    if (id) {
      const o = this.obrasMap().get(id);
      if (o && !this.form.controls.destino.value?.trim()) {
        this.form.patchValue({ destino: o.nombre });
      }
    }
    void this.recalcularRuta();
  }

  onDestinoPicked(u: UbicacionSeleccionada) {
    // A manual map point clears the obra link.
    this.form.patchValue({ destino_lat: u.latitud, destino_lng: u.longitud, destino_proyecto_id: null });
    this.destinoLat.set(u.latitud);
    this.destinoLng.set(u.longitud);
    this.destinoProyectoId.set(null);
    if (!this.form.controls.destino.value?.trim() && u.direccion) {
      this.form.patchValue({ destino: u.direccion });
    }
    void this.recalcularRuta();
  }

  onFechaChange(fecha: string) {
    this.formFecha.set(fecha);
  }

  // ── U22 — origen/destino desde una obra o un almacén del sistema ──────────
  private coordsDeLugar(v: string): { lat: number; lng: number; label: string } | null {
    const [kind, id] = v.split(':');
    if (kind === 'obra') {
      const o = this.obrasMap().get(id);
      if (o?.latitud != null && o?.longitud != null) return { lat: o.latitud, lng: o.longitud, label: o.nombre };
    } else if (kind === 'alm') {
      const b = this.almacenes().find((x) => x.id === id);
      if (b?.latitud != null && b?.longitud != null) return { lat: b.latitud, lng: b.longitud, label: b.nombre };
    }
    return null;
  }

  onOrigenLugar(v: string) {
    const c = v ? this.coordsDeLugar(v) : null;
    if (!c) return;
    this.form.patchValue({ origen_lat: c.lat, origen_lng: c.lng, origen: c.label });
    this.origenLat.set(c.lat);
    this.origenLng.set(c.lng);
    void this.recalcularRuta();
  }

  onDestinoLugar(v: string) {
    if (!v) return;
    if (v.startsWith('obra:')) {
      this.onObraChange(v.slice(5));
      return;
    }
    const c = this.coordsDeLugar(v);
    if (!c) return;
    // Almacén = punto de destino (no hay link de proyecto).
    this.form.patchValue({ destino_lat: c.lat, destino_lng: c.lng, destino_proyecto_id: null, destino: c.label });
    this.destinoLat.set(c.lat);
    this.destinoLng.set(c.lng);
    this.destinoProyectoId.set(null);
    void this.recalcularRuta();
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    this.saving.set(true);
    this.saveError.set('');

    const payload = this.form.value as RutaFormData;
    const userId = this.userService.profile()?.id ?? null;

    try {
      const id = this.editingId();
      let rutaId: string;
      if (id) {
        const updated = await this.rutasService.update(id, payload);
        this.rutas.update((list) => list.map((r) => (r.id === id ? updated : r)));
        rutaId = id;
      } else {
        const created = await this.rutasService.create(payload, userId);
        this.rutas.update((list) => [created, ...list]);
        rutaId = created.id;
      }

      // AC13 — persistir las paradas (reemplaza todas). Solo paradas con ubicación.
      const paradas: RutaParada[] = this.paradas()
        .filter((p) => p.ubicacion.trim() || (p.lat != null && p.lng != null))
        .map((p, i) => ({
          orden: i + 1,
          ubicacion: p.ubicacion.trim() || 'Parada sin nombre',
          lat: p.lat,
          lng: p.lng,
          notas: p.notas.trim() || null,
          proyecto_id: p.proyecto_id,
        }));
      // Si editando y quedaron 0 paradas, igual reemplaza (limpia las anteriores).
      if (paradas.length > 0 || id) {
        await this.rutasService.setParadas(rutaId, paradas);
      }

      // AC6 — subir las fotos de evidencia seleccionadas.
      for (const file of this.fotoFiles()) {
        await this.rutasService.uploadRutaFoto(rutaId, file, 'inicial');
      }

      this.drawerOpen.set(false);
      this.limpiarFotos();
      void this.cargarClimaRutas();

      // CN4 (Nota #204) — celebración "ruta creada" (camión + calle, CJ3) solo al CREAR.
      if (!id) {
        this.motion.celebrar('ruta', {
          destino: payload.destino || null,
          verUrl: '/flota/rutas',
          verLabel: 'Ir a mis rutas',
        });
      }
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  nivelClima(nivel: string): string {
    return nivel === 'peligro' ? 'clima-chip--peligro' : 'clima-chip--precaucion';
  }

  // ── Registrar real (actual km/time) ───────────────────────
  openRegistrar(r: Ruta) {
    this.registrarTarget.set(r);
    this.saveError.set('');
    this.registrarForm.reset({
      km_real: r.km_real ?? r.km_estimado,
      tiempo_real_min: r.tiempo_real_min ?? r.tiempo_estimado_min,
      estado: 'completada',
    });
    this.registrarDrawerOpen.set(true);
  }

  closeRegistrar() {
    this.registrarDrawerOpen.set(false);
    this.registrarTarget.set(null);
  }

  async onSaveRegistrar() {
    const target = this.registrarTarget();
    if (!target || this.saving()) return;

    this.saving.set(true);
    this.saveError.set('');

    const v = this.registrarForm.value;

    try {
      const updated = await this.rutasService.registrarReal(target.id, {
        km_real: v.km_real ?? null,
        tiempo_real_min: v.tiempo_real_min ?? null,
        estado: v.estado ?? 'completada',
      });
      this.rutas.update((list) => list.map((r) => (r.id === target.id ? updated : r)));
      this.closeRegistrar();
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  // ── Helpers ──────────────────────────────────────────────
  getEstadoInfo(estado: RutaEstado) {
    return RUTA_ESTADOS.find((e) => e.value === estado);
  }

  // AD6 — tipo de ruta (chip + selector).
  readonly RUTA_TIPOS = (Object.keys(RUTA_TIPO_META) as RutaTipo[]).map((t) => ({
    value: t,
    ...RUTA_TIPO_META[t],
  }));
  getTipoInfo(tipo: RutaTipo | undefined | null) {
    return RUTA_TIPO_META[(tipo ?? 'material') as RutaTipo];
  }

  kmDesvio(r: Ruta): number | null {
    if (r.km_real == null || r.km_estimado == null) return null;
    return r.km_real - r.km_estimado;
  }

  tiempoDesvio(r: Ruta): number | null {
    if (r.tiempo_real_min == null || r.tiempo_estimado_min == null) return null;
    return r.tiempo_real_min - r.tiempo_estimado_min;
  }

  // ── Y4 — tiempos reales de ruta (TAP inicio/fin) ─────────
  /** Duración real (min) desde los timestamps del TAP; null si no hay ambos. */
  duracionReal(r: Ruta): number | null {
    return duracionRealMin(r);
  }

  /** Hora local legible del timestamp ("6:17 p. m."). */
  formatHora(iso: string | null | undefined): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleTimeString(localeActual(this.i18n.idioma()), { hour: 'numeric', minute: '2-digit' });
  }

  /** AV13 — fecha + hora ("18/08 · 3:42 p. m.") para "(modificada)" e historial. */
  formatFechaHora(iso: string | null | undefined): string {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d.getTime())) return '—';
    return d.toLocaleString(localeActual(this.i18n.idioma()), {
      day: '2-digit', month: '2-digit', hour: 'numeric', minute: '2-digit',
    });
  }

  /** AV13 — etiqueta legible de un evento del historial de ruta. */
  eventoLabel(tipo: string): string {
    switch (tipo) {
      case 'destino_cambiado': return 'Destino cambiado';
      case 'parada_agregada': return 'Parada agregada';
      case 'parada_omitida': return 'Parada omitida';
      case 'iniciada': return 'Ruta iniciada';
      case 'finalizada': return 'Ruta finalizada';
      case 'documento_adjunto': return 'Documento adjunto';
      default: return tipo;
    }
  }

  // AE5 — etiqueta/badge del estado de una parada.
  paradaEstadoLabel(estado: string): string {
    switch (estado) {
      case 'en_camino': return 'En camino';
      case 'entregada': return 'Entregada';
      case 'omitida': return 'Omitida';
      default: return 'Pendiente';
    }
  }
  paradaEstadoBadge(estado: string): string {
    switch (estado) {
      case 'en_camino': return 'info';
      case 'entregada': return 'success';
      case 'omitida': return 'neutral';
      default: return 'warning';
    }
  }

  /** Desvío % de la duración real vs. la estimada del maps (+18% = 18% más lenta). */
  desvioDuracionPct(r: Ruta): number | null {
    const real = duracionRealMin(r);
    if (real == null || r.tiempo_estimado_min == null || r.tiempo_estimado_min <= 0) return null;
    return Math.round(((real - r.tiempo_estimado_min) / r.tiempo_estimado_min) * 100);
  }

  get f() {
    return this.form.controls;
  }

  get rf() {
    return this.registrarForm.controls;
  }
}
