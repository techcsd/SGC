import { conConcurrencia } from '../../../../shared/utils/cola-concurrente.util';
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
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import {
  AbstractControl,
  FormControl,
  FormGroup,
  ReactiveFormsModule,
  ValidationErrors,
  Validators,
} from '@angular/forms';
import { toSignal } from '@angular/core/rxjs-interop';
import { DecimalPipe } from '@angular/common';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { VehiculosService } from '../../../../shared/services/vehiculos.service';
import { FlotaConfigService } from '../../../../shared/services/flota-config.service';
import {
  Vehiculo,
  VehiculoFormData,
  VehiculoMedidaUso,
  VEHICULO_TIPOS,
  VEHICULO_ESTADOS,
  VEHICULO_USOS,
  VEHICULO_MEDIDAS_USO,
  VEHICULO_COLORES,
  VEHICULO_ASEGURADORAS,
  CAPACIDAD_UNIDADES,
  estadoVencimiento,
  VENCIMIENTO_LABEL,
  VENCIMIENTO_BADGE,
  proximoMantenimientoKm,
  kmFaltanMantenimiento,
  unidadUso,
  labelLecturaUso,
  tipoSinPlaca,
} from '../../../../shared/models/vehiculo.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ExportExcel, ExportColumn, ExportSection } from '../../../../shared/components/export-excel/export-excel';
import { Img } from '../../../../shared/components/img/img';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

interface PendingFoto {
  file: File;
  preview: string;
}

/**
 * Y9 3.1 — El km del último mantenimiento no puede superar el odómetro
 * (vehiculos.kilometraje). Valida en cliente antes de escribir; el trigger de BD
 * lo refuerza. Error en el grupo: `kmUltimoMantMayor`.
 */
function kmUltimoMantCoherente(group: AbstractControl): ValidationErrors | null {
  const odo = group.get('kilometraje')?.value;
  const kmUlt = group.get('km_ultimo_mantenimiento')?.value;
  if (odo != null && kmUlt != null && Number(kmUlt) > Number(odo)) {
    return { kmUltimoMantMayor: true };
  }
  return null;
}

@Component({
  selector: 'app-flota-vehiculos',
  imports: [Skeleton, ReactiveFormsModule, FormDrawer, DecimalPipe, RouterLink, Img, ExportExcel, Icon, ErrorState, StaggerDirective, TranslatePipe],
  templateUrl: './vehiculos.html',
  styleUrl: './vehiculos.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class FlotaVehiculos implements OnInit {
  private vehiculosService = inject(VehiculosService);
  private flotaConfig = inject(FlotaConfigService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private userService = inject(UserService);
  private route = inject(ActivatedRoute);

  // P6 — solo roles elevados crean/editan/activan/desactivan (espejo de RLS).
  puedeGestionar = this.userService.esFlotaElevado;
  // T2 — solo admin ve/gestiona datos de prueba.
  esAdmin = computed(() => this.userService.hasRole('admin'));
  // CE12 — carga masiva de especificación de combustible por placa (Excel).
  importandoSpecs = signal(false);

  async onImportSpecs(ev: Event) {
    const input = ev.target as HTMLInputElement;
    const file = input.files?.[0];
    if (!file || this.importandoSpecs()) return;
    this.importandoSpecs.set(true);
    try {
      const XLSX = await import('xlsx');
      const buf = await file.arrayBuffer();
      const wb = XLSX.read(buf, { type: 'array' });
      const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(wb.Sheets[wb.SheetNames[0]]);
      const get = (r: Record<string, unknown>, ...keys: string[]) => {
        for (const k of Object.keys(r)) {
          const kn = k.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').trim();
          if (keys.some((kk) => kn.includes(kk))) return r[k];
        }
        return undefined;
      };
      const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? n : null; };
      const filas = rows
        .map((r) => ({
          placa: String(get(r, 'placa', 'ficha', 'matricula') ?? '').trim(),
          esperado: num(get(r, 'esperado', 'rendimiento')),
          min: num(get(r, 'min')),
          max: num(get(r, 'max')),
          unidad: String(get(r, 'unidad') ?? '').trim() || null,
        }))
        .filter((f) => f.placa);
      if (filas.length === 0) { this.toast.warning(this.i18n.t('Sin filas'), 'No se encontró ninguna placa en el archivo.'); return; }
      const res = await this.vehiculosService.importarSpecs(filas) as { ok?: number; errores?: unknown[] };
      const ok = res.ok ?? 0;
      const errores = res.errores ?? [];
      this.toast.success(this.i18n.t('Rendimientos importados'), `${ok} vehículo(s) actualizado(s)${errores.length ? `, ${errores.length} con error` : ''}.`);
      await this.loadAll();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo importar'), e instanceof Error ? e.message : undefined);
    } finally {
      this.importandoSpecs.set(false);
      input.value = '';
    }
  }

  // ── Drawer photos ────────────────────────────────────────
  fotoPaths = signal<string[]>([]); // existing persisted photo paths
  fotoFiles = signal<PendingFoto[]>([]); // newly picked, not yet uploaded
  fotoUrls = signal<Record<string, string>>({}); // path → signed URL for thumbnails
  private originalFotos: string[] = [];

  // ── Data ─────────────────────────────────────────────────
  vehiculos = signal<Vehiculo[]>([]);
  // AG8 — mapa vehiculo_id → estado de placa provisional activa (para el badge PP).
  ppMap = signal<Record<string, 'pendiente' | 'entregada' | 'vencida'>>({});
  ppEstado(v: Vehiculo): 'pendiente' | 'vencida' | null {
    const e = this.ppMap()[v.id];
    return e === 'pendiente' || e === 'vencida' ? e : null;
  }

  // ── Export a Excel (con seccionado por tipo / estado / uso / medida) ──────
  readonly exportCols: ExportColumn[] = [
    { key: 'placa', label: 'Placa', value: (r) => (r as Vehiculo).placa ?? '(sin placa)' },
    { key: 'marca', label: 'Marca', value: (r) => (r as Vehiculo).marca },
    { key: 'modelo', label: 'Modelo', value: (r) => (r as Vehiculo).modelo },
    { key: 'anio', label: 'Año', value: (r) => (r as Vehiculo).anio ?? '' },
    { key: 'tipo', label: 'Tipo', value: (r) => this.getTipoLabel((r as Vehiculo).tipo) },
    { key: 'estado', label: 'Estado', value: (r) => this.vehiculoEstadoLabel(r as Vehiculo) },
    { key: 'uso', label: 'Uso', value: (r) => this.usoLabel((r as Vehiculo).uso) },
    { key: 'lectura', label: 'Km / Horas', value: (r) => (r as Vehiculo).kilometraje ?? '' },
    { key: 'aseguradora', label: 'Aseguradora', value: (r) => (r as Vehiculo).aseguradora ?? '' },
    { key: 'venc_seguro', label: 'Venc. seguro', value: (r) => (r as Vehiculo).vencimiento_seguro ?? '' },
    { key: 'venc_matricula', label: 'Venc. matrícula', value: (r) => (r as Vehiculo).vencimiento_matricula ?? '' },
    { key: 'activo', label: 'Activo', value: (r) => ((r as Vehiculo).activo ? 'Sí' : 'No') },
  ];
  readonly exportSecciones: ExportSection[] = [
    { key: 'tipo', label: 'Tipo', values: (r) => [this.getTipoLabel((r as Vehiculo).tipo)] },
    { key: 'estado', label: 'Estado', values: (r) => [this.vehiculoEstadoLabel(r as Vehiculo)] },
    { key: 'uso', label: 'Uso', values: (r) => [this.usoLabel((r as Vehiculo).uso)] },
    { key: 'medida', label: 'Medida de uso', values: (r) => [(r as Vehiculo).medida_uso === 'horas' ? 'Horas' : 'Km'] },
    { key: 'aseguradora', label: 'Aseguradora', values: (r) => { const a = (r as Vehiculo).aseguradora; return a ? [a] : []; } },
  ];
  /** U6 — primera foto (URL firmada) por vehículo, para el thumbnail del listado. */
  listaFotos = signal<Record<string, string>>({});
  loading = signal(true);
  saving = signal(false);
  // BS2 — el error crudo; `app-error-state` lo presenta por rol y lo reporta.
  error = signal<unknown>(null);
  saveError = signal('');

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedTipo = signal('');
  // AA17 — filtro por uso (obra | administrativo/"oficina").
  selectedUso = signal('');
  selectedEstado = signal('');
  // T2 — mostrar datos de prueba (solo admin; por defecto ocultos).
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  private datosPrueba = inject(DatosPruebaService);
  mostrarPrueba = this.datosPruebaViewSvc.ver;

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  editingId = signal<string | null>(null);

  readonly TIPOS = VEHICULO_TIPOS;
  readonly ESTADOS = VEHICULO_ESTADOS;
  readonly USOS = VEHICULO_USOS;
  readonly MEDIDAS_USO = VEHICULO_MEDIDAS_USO;
  readonly COLORES = VEHICULO_COLORES;
  readonly ASEGURADORAS = VEHICULO_ASEGURADORAS;
  readonly CAPACIDAD_UNIDADES = CAPACIDAD_UNIDADES;

  // AA19 — path de la foto de portada elegida (existente o preview de una pendiente).
  fotoPortada = signal<string | null>(null);

  // BR1 — "Km de la última echada" (solo admin, solo al editar). No es una columna
  // directa: escribe km_base_combustible vía RPC con motivo y auditoría, sin tocar
  // las echadas históricas. Precargado con vehiculo_km_ultima_echada.
  kmBaseMaxEchada = signal<number | null>(null);
  kmBaseActual = signal<number | null>(null);
  kmBaseInput = signal<number | null>(null);
  kmBaseMotivo = signal('');
  kmBaseSaving = signal(false);
  kmBaseMsg = signal('');

  form = new FormGroup({
    placa: new FormControl('', [Validators.required, Validators.maxLength(20)]),
    vin: new FormControl<string | null>(null, [Validators.maxLength(17)]),
    alias: new FormControl<string | null>(null, [Validators.maxLength(60)]), // BV2
    marca: new FormControl('', [Validators.required, Validators.maxLength(80)]),
    modelo: new FormControl('', [Validators.required, Validators.maxLength(100)]),
    anio: new FormControl<number>(new Date().getFullYear(), [
      Validators.required,
      Validators.min(1980),
      Validators.max(new Date().getFullYear() + 1),
    ]),
    tipo: new FormControl('camion', [Validators.required]),
    estado: new FormControl('activo', [Validators.required]),
    uso: new FormControl('obra', [Validators.required]),
    // AA18.3 — unidad del odómetro (km | horas).
    medida_uso: new FormControl<VehiculoMedidaUso>('km', [Validators.required]),
    // AA18.2 — color como select + "Otro" → input manual (colorOtro).
    colorSel: new FormControl<string | null>(null),
    colorOtro: new FormControl<string | null>(null, [Validators.maxLength(40)]),
    kilometraje: new FormControl<number>(0, [Validators.required, Validators.min(0)]),
    capacidad_valor: new FormControl<number | null>(null, [Validators.min(0)]),
    capacidad_unidad: new FormControl<string | null>(null),
    notas: new FormControl<string | null>(null),
    numero_matricula: new FormControl<string | null>(null, [Validators.maxLength(50)]),
    numero_seguro: new FormControl<string | null>(null, [Validators.maxLength(50)]),
    // AA18.4 — aseguradora como select con "Seguros Universal" por default + "Otro".
    aseguradoraSel: new FormControl<string | null>('Seguros Universal'),
    aseguradoraOtro: new FormControl<string | null>(null, [Validators.maxLength(80)]),
    vencimiento_matricula: new FormControl<string | null>(null),
    vencimiento_seguro: new FormControl<string | null>(null),
    km_ultimo_mantenimiento: new FormControl<number | null>(null, [Validators.min(0)]),
    intervalo_mantenimiento_km: new FormControl<number>(5000, [Validators.min(1)]),
    // AA18.3 — ciclo de mantenimiento en horas (para equipos por horómetro).
    intervalo_mantenimiento_horas: new FormControl<number | null>(null, [Validators.min(1)]),
    // S20 — rendimiento esperado (km/gal) de referencia manual.
    rendimiento_esperado_km_gal: new FormControl<number | null>(null, [Validators.min(0)]),
    // T2 — dato de prueba (solo admin lo edita).
    es_prueba: new FormControl<boolean>(false),
  }, { validators: kmUltimoMantCoherente });

  // AA18.3 — bridge reactivo (OnPush): unidad del vehículo en edición para labels.
  private medidaUsoSig = toSignal(this.form.controls.medida_uso.valueChanges, {
    initialValue: 'km' as VehiculoMedidaUso | null,
  });
  esHoras = computed(() => this.medidaUsoSig() === 'horas');
  labelLectura = computed(() => labelLecturaUso(this.medidaUsoSig() ?? 'km'));
  unidadLectura = computed(() => (this.medidaUsoSig() === 'horas' ? 'h' : 'km'));

  // AA18.2/4 — bridges para mostrar el input "Otro" del color/aseguradora.
  private colorSelSig = toSignal(this.form.controls.colorSel.valueChanges, { initialValue: null as string | null });
  colorEsOtro = computed(() => this.colorSelSig() === 'Otro');
  private aseguradoraSelSig = toSignal(this.form.controls.aseguradoraSel.valueChanges, {
    initialValue: 'Seguros Universal' as string | null,
  });
  aseguradoraEsOtro = computed(() => this.aseguradoraSelSig() === 'Otro');

  /** AA18.3 — unidad de un vehículo del listado (para mostrar km/h). */
  unidadDe = unidadUso;

  // AC14 — la placa es opcional para maquinaria pesada sin matrícula. El validador
  // required se agrega/quita según el tipo elegido; el asterisco sigue esta señal.
  private tipoSig = toSignal(this.form.controls.tipo.valueChanges, {
    initialValue: this.form.controls.tipo.value,
  });
  placaOpcional = computed(() => tipoSinPlaca(this.tipoSig()));

  constructor() {
    effect(() => {
      const opcional = this.placaOpcional();
      const ctrl = this.form.controls.placa;
      ctrl.setValidators(
        opcional
          ? [Validators.maxLength(20)]
          : [Validators.required, Validators.maxLength(20)],
      );
      ctrl.updateValueAndValidity({ emitEvent: false });
    });
  }

  // ── Computed ─────────────────────────────────────────────
  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const tipo = this.selectedTipo();
    const estado = this.selectedEstado();
    // T2 — no-admin: nunca ve datos de prueba. Admin: los oculta salvo que active el toggle.
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    return this.vehiculos().filter((v) => {
      if (v.es_prueba && !verPrueba) return false;
      if (
        q &&
        !(v.placa ?? '').toLowerCase().includes(q) &&
        !v.marca.toLowerCase().includes(q) &&
        !v.modelo.toLowerCase().includes(q)
      ) {
        return false;
      }
      if (tipo && v.tipo !== tipo) return false;
      if (estado && v.estado !== estado) return false;
      if (this.selectedUso() && (v.uso ?? 'obra') !== this.selectedUso()) return false;
      return true;
    });
  });

  /** AA17 — etiqueta de uso ("Obra" / "Oficina") para badges y reportes. */
  usoLabel(uso: string | null | undefined): string {
    return this.USOS.find((u) => u.value === (uso ?? 'obra'))?.label ?? 'Obra';
  }

  drawerTitle = computed(() => this.i18n.t(this.editingId() ? 'Editar vehículo' : 'Nuevo vehículo'));

  async ngOnInit() {
    // Q3 — drill-down desde el dashboard: filtrar por estado (?estado=activo).
    const estado = this.route.snapshot.queryParamMap.get('estado');
    if (estado) this.selectedEstado.set(estado);
    await this.loadAll();
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const vehiculos = await this.vehiculosService.getAll();
      this.vehiculos.set(vehiculos);
      this.resolverFotosLista(vehiculos);
      // AG8 — badge PP (best-effort; RLS oculta a no-elevados).
      if (this.puedeGestionar()) {
        this.vehiculosService.getVehiculosConPPActiva().then((m) => this.ppMap.set(m)).catch(() => {});
      }
    } catch (e: unknown) {
      // BS2 — el error crudo va a `app-error-state`: mensaje por rol + reporte a
      // Tecnología + detalle técnico solo para desarrollador. Se acabó el banner
      // "ejecuta el SQL en Supabase" que veía Raykler.
      this.error.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  /** Resuelve la foto de PORTADA (fallback 1ª) de cada vehículo a URL firmada. */
  private resolverFotosLista(vehiculos: Vehiculo[]) {
    // EG4 — antes se lanzaban N firmas a la vez (~430 ms c/u en dev). Ahora máx. 6 en paralelo y en el
    // orden del listado, así las primeras tarjetas (las visibles) aparecen primero.
    const conFoto = vehiculos.filter((v) => !!(v.foto_portada ?? v.fotos?.[0]));
    void conConcurrencia(conFoto, 6, async (v) => {
      const first = (v.foto_portada ?? v.fotos?.[0]) as string;
      // Y6 — la card se renderiza a ≥280 CSS px (grid minmax(280px,1fr)); a DPR 2
      // necesita ~800px. Antes pedía 320 → borroso (regresión W9). Sin upscaling
      // porque la original de cámara siempre supera 800px.
      const url = await this.vehiculosService.getFotoUrl(first, { width: 800, quality: 75 });
      if (url) this.listaFotos.update((m) => ({ ...m, [v.id]: url }));
    });
  }

  fotoDe(v: Vehiculo): string | null {
    return this.listaFotos()[v.id] ?? null;
  }

  onSearch(value: string) { this.searchQuery.set(value); }
  onTipoChange(value: string) { this.selectedTipo.set(value); }
  onEstadoChange(value: string) { this.selectedEstado.set(value); }
  onUsoChange(value: string) { this.selectedUso.set(value); }

  /** Exporta los vehículos filtrados a Excel. */
  async exportar() {
    const rows = this.filtered().map((v) => ({
      Placa: v.placa,
      VIN: v.vin ?? '',
      Tipo: this.getTipoLabel(v.tipo),
      Marca: v.marca,
      Modelo: v.modelo,
      Año: v.anio,
      Estado: this.ESTADOS.find((e) => e.value === v.estado)?.label ?? v.estado,
      Uso: this.usoLabel(v.uso),
      Medida: v.medida_uso === 'horas' ? 'Horas' : 'Km',
      Lectura: v.kilometraje,
      'Nº matrícula': v.numero_matricula ?? '',
      'Nº seguro': v.numero_seguro ?? '',
      Aseguradora: v.aseguradora ?? '',
      Activo: v.activo ? 'Sí' : 'No',
    }));
    await exportarExcel('vehiculos', rows);
  }

  openCreate() {
    this.editingId.set(null);
    this.saveError.set('');
    this.resetFotos([], null);
    this.form.reset({
      tipo: 'camion', estado: 'activo', uso: 'obra', medida_uso: 'km',
      kilometraje: 0, anio: new Date().getFullYear(), intervalo_mantenimiento_km: 5000,
      aseguradoraSel: 'Seguros Universal', es_prueba: false,
    });
    this.drawerOpen.set(true);
  }

  openEdit(vehiculo: Vehiculo) {
    this.editingId.set(vehiculo.id);
    this.saveError.set('');
    this.resetFotos(vehiculo.fotos ?? [], vehiculo.foto_portada ?? null);
    // AA18.2/4 — resolver color/aseguradora al par (select, "Otro"+input).
    const color = vehiculo.color ?? null;
    const colorEnLista = color != null && this.COLORES.includes(color);
    const aseg = vehiculo.aseguradora ?? null;
    const asegEnLista = aseg != null && this.ASEGURADORAS.includes(aseg);
    this.form.reset({
      placa: vehiculo.placa,
      vin: vehiculo.vin,
      alias: vehiculo.alias ?? null,
      marca: vehiculo.marca,
      modelo: vehiculo.modelo,
      anio: vehiculo.anio,
      tipo: vehiculo.tipo,
      estado: vehiculo.estado,
      uso: vehiculo.uso ?? 'obra',
      medida_uso: vehiculo.medida_uso ?? 'km',
      colorSel: color == null ? null : colorEnLista ? color : 'Otro',
      colorOtro: color != null && !colorEnLista ? color : null,
      kilometraje: vehiculo.kilometraje,
      capacidad_valor: vehiculo.capacidad_valor,
      capacidad_unidad: vehiculo.capacidad_unidad,
      notas: vehiculo.notas,
      numero_matricula: vehiculo.numero_matricula,
      numero_seguro: vehiculo.numero_seguro,
      aseguradoraSel: aseg == null ? null : asegEnLista ? aseg : 'Otro',
      aseguradoraOtro: aseg != null && !asegEnLista ? aseg : null,
      vencimiento_matricula: vehiculo.vencimiento_matricula,
      vencimiento_seguro: vehiculo.vencimiento_seguro,
      km_ultimo_mantenimiento: vehiculo.km_ultimo_mantenimiento,
      intervalo_mantenimiento_km: vehiculo.intervalo_mantenimiento_km ?? 5000,
      intervalo_mantenimiento_horas: vehiculo.intervalo_mantenimiento_horas,
      rendimiento_esperado_km_gal: vehiculo.rendimiento_esperado_km_gal,
      es_prueba: vehiculo.es_prueba ?? false,
    });
    // BR1 — precargar el punto de medición del salto (solo admin lo ve/edita).
    this.kmBaseMaxEchada.set(null);
    this.kmBaseActual.set(null);
    this.kmBaseInput.set(null);
    this.kmBaseMotivo.set('');
    this.kmBaseMsg.set('');
    if (this.esAdmin() && (vehiculo.medida_uso ?? 'km') !== 'horas') {
      this.vehiculosService.kmUltimaEchada(vehiculo.id).then((r) => {
        this.kmBaseMaxEchada.set(r.max_echada);
        this.kmBaseActual.set(r.km_base);
        this.kmBaseInput.set(r.efectivo);
      }).catch(() => { /* no bloquea el drawer */ });
    }
    this.drawerOpen.set(true);
  }

  /** BR1 — guarda el km base de combustible (motivo obligatorio). */
  async guardarKmBase() {
    const id = this.editingId();
    const km = this.kmBaseInput();
    const motivo = this.kmBaseMotivo().trim();
    if (!id || km == null || km < 0 || this.kmBaseSaving()) return;
    if (!motivo) { this.kmBaseMsg.set('Escribe un motivo del cambio.'); return; }
    this.kmBaseSaving.set(true);
    this.kmBaseMsg.set('');
    try {
      await this.vehiculosService.setKmBaseCombustible(id, km, motivo);
      this.kmBaseActual.set(km);
      this.kmBaseMotivo.set('');
      this.toast.success(this.i18n.t('Km base de combustible actualizado'));
      this.kmBaseMsg.set('Guardado. El salto se medirá desde este km.');
    } catch (e) {
      this.kmBaseMsg.set(e instanceof Error ? e.message : 'No se pudo guardar');
    } finally {
      this.kmBaseSaving.set(false);
    }
  }

  closeDrawer() {
    this.drawerOpen.set(false);
    this.revokePreviews();
  }

  // ── Photos ───────────────────────────────────────────────
  private resetFotos(existing: string[], portada: string | null) {
    this.revokePreviews();
    this.originalFotos = [...existing];
    this.fotoPaths.set([...existing]);
    this.fotoFiles.set([]);
    this.fotoUrls.set({});
    // AA19 — portada: la guardada si sigue en la lista, si no la primera.
    this.fotoPortada.set(portada && existing.includes(portada) ? portada : existing[0] ?? null);
    for (const path of existing) {
      this.vehiculosService.getFotoUrl(path).then((url) => {
        if (url) this.fotoUrls.update((m) => ({ ...m, [path]: url }));
      });
    }
  }

  // ── AA19 — reordenar + portada ────────────────────────────
  /** Mueve una foto EXISTENTE una posición (dir -1 = arriba, +1 = abajo). */
  moverFoto(index: number, dir: -1 | 1) {
    this.fotoPaths.update((list) => {
      const next = [...list];
      const j = index + dir;
      if (j < 0 || j >= next.length) return list;
      [next[index], next[j]] = [next[j], next[index]];
      return next;
    });
  }

  /** Marca una foto (existente por path, o pendiente por preview) como portada. */
  usarComoPortada(key: string) {
    this.fotoPortada.set(key);
  }

  esPortada(key: string): boolean {
    return this.fotoPortada() === key;
  }

  private revokePreviews() {
    for (const p of this.fotoFiles()) URL.revokeObjectURL(p.preview);
  }

  onFilesPicked(event: Event) {
    const input = event.target as HTMLInputElement;
    const picked = Array.from(input.files ?? []).filter((f) => f.type.startsWith('image/'));
    const pending = picked.map((file) => ({ file, preview: URL.createObjectURL(file) }));
    this.fotoFiles.update((list) => [...list, ...pending]);
    input.value = ''; // allow re-picking the same file
  }

  removePending(index: number) {
    this.fotoFiles.update((list) => {
      const target = list[index];
      if (target) {
        URL.revokeObjectURL(target.preview);
        if (this.fotoPortada() === target.preview) this.fotoPortada.set(this.fotoPaths()[0] ?? null);
      }
      return list.filter((_, i) => i !== index);
    });
  }

  removeExistingFoto(path: string) {
    this.fotoPaths.update((list) => list.filter((p) => p !== path));
    // AA19 — si era la portada, cae a la primera restante.
    if (this.fotoPortada() === path) this.fotoPortada.set(this.fotoPaths()[0] ?? null);
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    this.saving.set(true);
    this.saveError.set('');

    const raw = this.form.value;
    // Normalize plate (uppercase, trimmed, single spaces) so "a123bc" and
    // "A123 BC" don't become two different vehicles. V1 — VIN igual (mayúsculas,
    // sin espacios) para que el índice único case-insensitive sea consistente.
    const vin = (raw.vin ?? '').trim().toUpperCase().replace(/\s+/g, '');
    // AA18.2/4 — resolver color/aseguradora del par (select, "Otro"+input).
    const color = raw.colorSel === 'Otro' ? (raw.colorOtro?.trim() || null) : (raw.colorSel || null);
    const aseguradora = raw.aseguradoraSel === 'Otro'
      ? (raw.aseguradoraOtro?.trim() || null)
      : (raw.aseguradoraSel || null);
    // Descartar los controles auxiliares que no son columnas reales.
    const { colorSel: _c, colorOtro: _co, aseguradoraSel: _a, aseguradoraOtro: _ao, ...rest } = raw;
    const payload = {
      ...rest,
      // AC14 — placa vacía (equipo sin matrícula) → null, no ''.
      placa: (raw.placa ?? '').trim().toUpperCase().replace(/\s+/g, ' ') || null,
      vin: vin || null,
      alias: (raw.alias ?? '').trim() || null, // BV2
      color,
      aseguradora,
      // AA18.3 — para vehículos por km, no arrastrar el intervalo de horas.
      intervalo_mantenimiento_horas: raw.medida_uso === 'horas' ? raw.intervalo_mantenimiento_horas : null,
    } as VehiculoFormData;

    // X14 — al marcar un vehículo existente como prueba, avisar cuántos
    // registros relacionados se marcarán también (checklists, echadas, etc.).
    const idEdit = this.editingId();
    if (idEdit && payload.es_prueba) {
      const n = await this.datosPrueba.contarDerivados('vehiculos', idEdit, true);
      if (n > 0 && !confirm(this.i18n.t('Esto también marcará como prueba {n} registro(s) relacionado(s) (checklists, echadas, entregas, mantenimientos…). ¿Continuar?', { n }))) {
        this.saving.set(false);
        return;
      }
    }

    try {
      const id = this.editingId();
      let saved: Vehiculo;
      if (id) {
        saved = await this.vehiculosService.update(id, payload);
      } else {
        saved = await this.vehiculosService.create(payload);
      }

      // Photos: upload any newly-picked files to the (now known) vehicle id,
      // then persist the full list. A failed upload never blocks the save.
      // AA19 — mapear el preview de cada pendiente a su path subido, para poder
      // resolver la portada aunque el usuario la haya elegido antes de subir.
      const uploaded: string[] = [];
      const previewToPath: Record<string, string> = {};
      for (const pending of this.fotoFiles()) {
        try {
          const path = await this.vehiculosService.uploadFoto(saved.id, pending.file);
          uploaded.push(path);
          previewToPath[pending.preview] = path;
        } catch {
          this.toast.warning(this.i18n.t('Foto no subida'), `No se pudo subir "${pending.file.name}".`);
        }
      }

      const finalFotos = [...this.fotoPaths(), ...uploaded];
      // AA19 — portada final: si apuntaba a una pendiente, usar su path subido;
      // si sigue siendo válida, mantenerla; si no, la primera.
      const portadaSel = this.fotoPortada();
      let finalPortada: string | null = null;
      if (portadaSel && previewToPath[portadaSel]) finalPortada = previewToPath[portadaSel];
      else if (portadaSel && finalFotos.includes(portadaSel)) finalPortada = portadaSel;
      else finalPortada = finalFotos[0] ?? null;

      const changed =
        finalFotos.length !== this.originalFotos.length ||
        finalFotos.some((p, i) => p !== this.originalFotos[i]) ||
        finalPortada !== (saved.foto_portada ?? null);
      if (changed) {
        try {
          await this.vehiculosService.setFotos(saved.id, finalFotos, finalPortada);
          saved = { ...saved, fotos: finalFotos, foto_portada: finalPortada };
        } catch {
          this.toast.warning(this.i18n.t('Fotos no guardadas'), 'El vehículo se guardó, pero las fotos no.');
        }
      } else {
        saved = { ...saved, fotos: finalFotos, foto_portada: finalPortada };
      }

      if (id) {
        this.vehiculos.update((list) => list.map((v) => (v.id === id ? saved : v)));
      } else {
        this.vehiculos.update((list) => [saved, ...list]);
      }
      this.revokePreviews();
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  async toggleActivo(vehiculo: Vehiculo) {
    const next = !vehiculo.activo;
    // CD1 — confirmar el cambio de estado (desactivar/activar) para evitar toques accidentales.
    const accion = next ? 'activar' : 'desactivar';
    if (!confirm(this.i18n.t('¿Seguro que quieres {accion} el vehículo {placa}?', { accion: this.i18n.t(accion), placa: vehiculo.placa ?? '' }))) return;
    this.vehiculos.update((list) =>
      list.map((v) => (v.id === vehiculo.id ? { ...v, activo: next } : v)),
    );
    try {
      await this.vehiculosService.toggleActivo(vehiculo.id, next);
    } catch {
      this.vehiculos.update((list) =>
        list.map((v) => (v.id === vehiculo.id ? { ...v, activo: !next } : v)),
      );
    }
  }

  /** T2 — elimina definitivamente una fila de datos de prueba (solo admin). */
  async eliminarPrueba(v: Vehiculo) {
    if (!this.esAdmin() || !v.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar el dato de prueba "{placa}"? Esta acción no se puede deshacer.', { placa: v.placa ?? '' }))) return;
    try {
      const ok = await this.vehiculosService.eliminarDatoPrueba(v.id);
      if (!ok) {
        this.toast.warning(this.i18n.t('No eliminado'), 'La fila no es un dato de prueba.');
        return;
      }
      this.vehiculos.update((list) => list.filter((x) => x.id !== v.id));
      this.toast.success(this.i18n.t('Dato de prueba eliminado'), `Se eliminó "${v.placa}".`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  getTipoLabel(tipo: string): string {
    return this.TIPOS.find((t) => t.value === tipo)?.label ?? tipo;
  }

  getEstadoBadge(estado: string): string {
    if (estado === 'activo') return 'success';
    if (estado === 'mantenimiento') return 'warning';
    if (estado === 'no_disponible') return 'danger';
    if (estado === 'alquilada') return 'info';
    return 'neutral';
  }

  /** P6 — badge reconciliado: si está desactivado, manda "Desactivado". */
  vehiculoBadge(v: Vehiculo): string {
    return v.activo ? this.getEstadoBadge(v.estado) : 'neutral';
  }
  vehiculoEstadoLabel(v: Vehiculo): string {
    if (!v.activo) return 'Desactivado';
    return v.estado === 'activo'
      ? 'Activo'
      : v.estado === 'mantenimiento'
        ? 'Mantenimiento'
        : v.estado === 'no_disponible'
          ? 'No disponible'
          : v.estado === 'alquilada'
            ? 'Alquilada'
            : 'Baja';
  }

  // ── Vencimientos / mantenimiento (badges derivados) ──────
  vencMeta(fecha: string | null | undefined): { label: string; badge: string } | null {
    const est = estadoVencimiento(fecha);
    return est ? { label: VENCIMIENTO_LABEL[est], badge: VENCIMIENTO_BADGE[est] } : null;
  }
  proximoMant = proximoMantenimientoKm;
  kmFaltanMant = kmFaltanMantenimiento;

  /** Estado de mantenimiento (km u horas) para el badge de la lista. AA18.3. */
  mantMeta(v: Vehiculo): { label: string; badge: string } | null {
    const faltan = kmFaltanMantenimiento(v);
    if (faltan == null) return null;
    // Umbral de pre-cita según la unidad del vehículo (25 h por defecto para horómetro).
    const umbral = v.medida_uso === 'horas' ? 25 : this.flotaConfig.umbralPrecitaKm();
    if (faltan <= 0) return { label: this.i18n.t('Mant. vencido'), badge: 'danger' };
    if (faltan <= umbral) return { label: this.i18n.t('Agendar pre-cita'), badge: 'warning' };
    return { label: this.i18n.t('Mant. al día'), badge: 'success' };
  }

  get f() { return this.form.controls; }
}
