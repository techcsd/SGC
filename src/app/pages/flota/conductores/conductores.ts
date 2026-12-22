import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
} from '@angular/core';
import { FlotaSubnav } from '../flota-subnav/flota-subnav';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RouterLink } from '@angular/router';
import {
  ConductoresService,
  UsuarioVinculable,
  ConductorDocumentosResumen,
  VehiculoEnUso,
} from '../../../../shared/services/conductores.service';
import { VehiculosService } from '../../../../shared/services/vehiculos.service';
import { FlotaConfigService } from '../../../../shared/services/flota-config.service';
import { DocumentosFlotaService } from '../../../../shared/services/documentos-flota.service';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import {
  Conductor,
  ConductorFormData,
  LicenciaCategoria,
  CONDUCTOR_TAGS_SUGERIDOS,
  TIPO_VEHICULO_AUTORIZADO,
} from '../../../../shared/models/conductor.model';
import { Vehiculo } from '../../../../shared/models/vehiculo.model';
import { VehiculoAsignacion } from '../../../../shared/models/vehiculo-asignacion.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ExportExcel, ExportColumn, ExportSection } from '../../../../shared/components/export-excel/export-excel';
import { TelefonoMask } from '../../../../shared/ui/telefono-mask.directive';
import { CedulaMask } from '../../../../shared/ui/cedula-mask.directive';
import { Icon } from '../../../../shared/ui/icon/icon';
import { FilterSelect } from '../../../../shared/ui/filter-select/filter-select';
import { UserPicker, UserPickerSelection, DirectorioUsuario } from '../../../../shared/ui/user-picker/user-picker';
import { FileUpload } from '../../../../shared/ui/file-upload/file-upload';
import { daysUntil, formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import { formatearTelefono } from '../../../../shared/utils/telefono.util';
import { formatearCedula } from '../../../../shared/utils/cedula.util';
import { cleanUuid } from '../../../../shared/utils/uuid.util';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

@Component({
  selector: 'app-conductores',
  imports: [FlotaSubnav, ReactiveFormsModule, FormDrawer, RouterLink, TelefonoMask, CedulaMask, Skeleton, ExportExcel, Icon, FilterSelect, UserPicker, FileUpload, StaggerDirective, TranslatePipe],
  templateUrl: './conductores.html',
  styleUrl: './conductores.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Conductores implements OnInit {
  private conductoresService = inject(ConductoresService);
  private vehiculosService = inject(VehiculosService);
  private flotaConfig = inject(FlotaConfigService);
  private documentosService = inject(DocumentosFlotaService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private datosPrueba = inject(DatosPruebaService);

  // T2 — solo admin ve/gestiona datos de prueba (enforcement server-side vía RLS).
  esAdmin = computed(() => this.userService.hasRole('admin'));
  // T2 — mostrar datos de prueba (solo admin; por defecto ocultos).
  /** W7 — visibilidad GLOBAL de datos de prueba (compartida con el shell). */
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  mostrarPrueba = this.datosPruebaViewSvc.ver;

  // ── Data state ──────────────────────────────────────────
  conductores = signal<Conductor[]>([]);
  vehiculos = signal<Vehiculo[]>([]);
  usuarios = signal<UsuarioVinculable[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedActivo = signal<'all' | 'active' | 'inactive'>('all');
  soloIncompletos = signal(false); // C7 — filtrar por documentos incompletos
  // BP6 — opciones del filtro de estado (chip + popover, filter-select).
  readonly estadoOpt = [
    { value: 'active', label: 'Activos' },
    { value: 'inactive', label: 'Inactivos' },
  ];

  // C7 — mapa conductor_id → resumen de documentos destacados.
  private docsResumen = signal<Map<string, ConductorDocumentosResumen>>(new Map());

  // AY8 — mapa usuario_id → vehículo EN USO ahora (sesión activa AK20).
  private enUsoPorUsuario = signal<Map<string, VehiculoEnUso>>(new Map());

  /** AY8 — etiqueta del vehículo que el conductor tiene EN USO ahora, o 'Libre'. */
  vehiculoEnUso(c: Conductor): string {
    if (!c.usuario_id) return 'Libre / —';
    const v = this.enUsoPorUsuario().get(c.usuario_id);
    return v ? `${v.placa} — ${v.marca} ${v.modelo}` : 'Libre / —';
  }

  // ── Pagination ───────────────────────────────────────────
  currentPage = signal(1);
  readonly PAGE_SIZE = 20;

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  editingId = signal<string | null>(null);

  readonly TIPOS_AUTORIZADOS = TIPO_VEHICULO_AUTORIZADO;
  readonly TAGS_SUGERIDOS = CONDUCTOR_TAGS_SUGERIDOS;

  // C1 — catálogo de categorías de licencia RD (cargado de BD).
  categorias = signal<LicenciaCategoria[]>([]);

  // C3 — tags del conductor (chips) editados fuera del FormGroup.
  tags = signal<string[]>([]);
  tagInput = signal('');

  // C4 — documentos opcionales elegidos en el alta (se suben tras crear).
  docsAlta = signal<{ cedula: File | null; licencia: File[] }>({ cedula: null, licencia: [] });

  // CG10 — vistas de los dos slots de documento como File[] para <app-file-upload>.
  cedulaFiles = computed(() => { const f = this.docsAlta().cedula; return f ? [f] : []; });
  licenciaFiles = computed(() => this.docsAlta().licencia);

  // CG11 — campos autocompletados desde el perfil del usuario vinculado (muestra chip
  // "del perfil"; se quita al editar el campo a mano). Editables en todo momento.
  camposDelPerfil = signal<Set<'nombre' | 'cedula' | 'telefono'>>(new Set());

  // P5 — acceso del conductor (cédula + PIN). Gated a admin o módulo flota.
  puedeGestionarAcceso = computed(
    () => this.userService.hasRole('admin') || this.userService.hasModulo('flota'),
  );
  accesoConductor = signal<Conductor | null>(null);
  accesoPin = signal('');
  accesoSaving = signal(false);
  accesoError = signal('');
  accesoOk = signal('');

  /**
   * P5 — ¿este conductor usa acceso por cédula+PIN? Sí si no tiene usuario, o si
   * su usuario es una cuenta sintética de conductor. Los vinculados a un correo
   * real (p. ej. el jefe de flota) inician sesión con su correo → sin PIN.
   */
  usaAccesoPin(c: Conductor): boolean {
    if (!c.usuario_id) return true;
    const email = c.usuario?.email ?? '';
    return email.endsWith('@conductores.constructorasd.local');
  }

  openAcceso(c: Conductor) {
    this.accesoConductor.set(c);
    this.accesoPin.set('');
    this.accesoError.set('');
    this.accesoOk.set('');
  }

  closeAcceso() {
    this.accesoConductor.set(null);
  }

  async guardarAcceso() {
    const c = this.accesoConductor();
    if (!c || this.accesoSaving()) return;
    const pin = this.accesoPin().trim();
    if (!/^\d{6}$/.test(pin)) {
      this.accesoError.set('El PIN debe tener exactamente 6 dígitos.');
      return;
    }
    this.accesoSaving.set(true);
    this.accesoError.set('');
    this.accesoOk.set('');
    try {
      const res = await this.conductoresService.generarAccesoConductor(c.id, pin);
      // R2 — Reflejar el enlace sin recargar. Además del usuario_id hay que poblar
      // `usuario.email` sintético para que usaAccesoPin() siga devolviendo true y el
      // botón pase de "Generar acceso" a "Restablecer PIN" al instante (antes el
      // email quedaba '' y el botón desaparecía hasta recargar).
      if (res.usuarioId) {
        const usuarioSintetico = {
          nombre: c.nombre,
          email: `c-${c.cedula}@conductores.constructorasd.local`,
        };
        this.conductores.update((list) =>
          list.map((x) =>
            x.id === c.id ? { ...x, usuario_id: res.usuarioId, usuario: usuarioSintetico } : x,
          ),
        );
        this.accesoConductor.update((x) =>
          x ? { ...x, usuario_id: res.usuarioId, usuario: usuarioSintetico } : x,
        );
      }
      this.accesoOk.set(
        res.rotated
          ? `PIN restablecido. El conductor entra con su cédula (${c.cedula}) y el nuevo PIN.`
          : `Acceso generado. El conductor entra con su cédula (${c.cedula}) y el PIN.`,
      );
      this.accesoPin.set('');
    } catch (e: unknown) {
      this.accesoError.set(e instanceof Error ? e.message : 'No se pudo generar el acceso.');
    } finally {
      this.accesoSaving.set(false);
    }
  }

  // C1 — mapa codigo->label para el listado (Cat. 02 — Vehículos livianos).
  categoriaLabel(codigo: string | null | undefined): string {
    if (!codigo) return '—';
    const c = this.categorias().find((x) => x.codigo === codigo);
    return c ? `${c.codigo} — ${c.nombre}` : codigo;
  }

  // ── Export a Excel (con seccionado por licencia / estado / tipo / tag) ────
  readonly exportCols: ExportColumn[] = [
    { key: 'nombre', label: 'Nombre', value: (r) => (r as Conductor).nombre },
    { key: 'cedula', label: 'Cédula', value: (r) => (r as Conductor).cedula },
    { key: 'telefono', label: 'Teléfono', value: (r) => (r as Conductor).telefono ?? '' },
    { key: 'lic_cat', label: 'Categoría de licencia', value: (r) => this.categoriaLabel((r as Conductor).licencia_tipo) },
    { key: 'lic_num', label: 'N° de licencia', value: (r) => (r as Conductor).licencia_numero ?? '' },
    { key: 'lic_venc', label: 'Vencimiento licencia', value: (r) => (r as Conductor).licencia_vencimiento ?? '' },
    { key: 'estado', label: 'Estado', value: (r) => ((r as Conductor).activo ? 'Activo' : 'Inactivo') },
    { key: 'tipo_veh', label: 'Vehículo autorizado', value: (r) => (r as Conductor).tipo_vehiculo_autorizado ?? '' },
    { key: 'vehiculo', label: 'Vehículo en uso', value: (r) => this.vehiculoEnUso(r as Conductor) },
    { key: 'acceso', label: 'Acceso (usuario)', value: (r) => (r as Conductor).usuario?.nombre ?? 'Sin acceso' },
    { key: 'tags', label: 'Tags / rol', value: (r) => ((r as Conductor).tags ?? []).join(', ') },
    { key: 'nota', label: 'Nota', value: (r) => (r as Conductor).nota ?? '', default: false },
  ];
  readonly exportSecciones: ExportSection[] = [
    { key: 'estado', label: 'Estado', values: (r) => [(r as Conductor).activo ? 'Activo' : 'Inactivo'] },
    { key: 'lic', label: 'Categoría de licencia', values: (r) => [this.categoriaLabel((r as Conductor).licencia_tipo)] },
    { key: 'tipo', label: 'Vehículo autorizado', values: (r) => { const t = (r as Conductor).tipo_vehiculo_autorizado; return t ? [t] : []; } },
    { key: 'acceso', label: 'Acceso', values: (r) => [(r as Conductor).usuario_id ? 'Con acceso' : 'Sin acceso'] },
    { key: 'tags', label: 'Tags / rol', values: (r) => (r as Conductor).tags ?? [] },
  ];

  form = new FormGroup({
    cedula: new FormControl('', [Validators.required, Validators.pattern(/^\d{3}-?\d{7}-?\d$/)]),
    nombre: new FormControl('', [Validators.required]),
    telefono: new FormControl<string | null>(null, [Validators.maxLength(20)]),
    licencia_tipo: new FormControl<string>('02', [Validators.required]),
    licencia_numero: new FormControl<string | null>(null, [Validators.maxLength(30)]),
    licencia_vencimiento: new FormControl<string | null>(null),
    tipo_vehiculo_autorizado: new FormControl<string>('Ambos', [Validators.required]),
    vehiculo_id: new FormControl<string | null>(null),
    usuario_id: new FormControl<string | null>(null),
    nota: new FormControl<string | null>(null, [Validators.maxLength(500)]),
    activo: new FormControl<boolean>(true),
  });

  // ── Computed ─────────────────────────────────────────────
  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const activo = this.selectedActivo();
    const soloIncompletos = this.soloIncompletos();
    // T2 — no-admin nunca ve datos de prueba (RLS); admin los oculta salvo toggle.
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    return this.conductores().filter((c) => {
      if (c.es_prueba && !verPrueba) return false;
      if (q && !c.nombre.toLowerCase().includes(q) && !c.cedula.toLowerCase().includes(q)) {
        return false;
      }
      if (activo === 'active' && !c.activo) return false;
      if (activo === 'inactive' && c.activo) return false;
      if (soloIncompletos && !this.docsIncompletos(c.id)) return false;
      return true;
    });
  });

  /**
   * C7 — si al conductor le falta algún documento destacado (cédula o licencia).
   * Sin resumen global (vista no disponible) no marca nada, para no dar falsos avisos.
   */
  docsIncompletos(conductorId: string): boolean {
    const map = this.docsResumen();
    if (map.size === 0) return false;
    const r = map.get(conductorId);
    if (!r) return true; // sin fila = sin documentos
    return !r.tiene_cedula || !r.tiene_licencia;
  }

  paginated = computed(() => {
    const start = (this.currentPage() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  totalPages = computed(() => Math.ceil(this.filtered().length / this.PAGE_SIZE));

  drawerTitle = computed(() =>
    this.editingId() ? 'Editar conductor' : 'Nuevo conductor',
  );

  // U1 — pool compartido: los vehículos son seleccionables por todos; NO se
  // excluyen los "ya asignados". Solo se listan los que pueden operar.
  availableVehiculos = computed(() =>
    this.datosPruebaViewSvc.visibles(this.vehiculos()).filter((v) => v.activo && v.estado !== 'baja' && v.estado !== 'alquilada'),
  );

  // U2 — asignaciones activas del usuario vinculado (fuente de verdad:
  // vehiculo_asignaciones). El form las MUESTRA para no ofrecer "asignar" como
  // si el usuario no tuviera vehículo.
  asignacionesUsuario = signal<VehiculoAsignacion[]>([]);

  /**
   * CG9 — opciones del <app-user-picker>: los usuarios vinculables (con cédula/correo)
   * marcando como `yaVinculado` los que OTRA ficha de conductor ya ocupa (excluye la
   * que se está editando), para no asignar el mismo usuario a dos conductores.
   */
  pickerUsuarios = computed<DirectorioUsuario[]>(() => {
    const editId = this.editingId();
    const tomados = new Set<string>();
    for (const c of this.conductores()) {
      if (c.usuario_id && c.id !== editId) tomados.add(c.usuario_id);
    }
    return this.usuarios().map((u) => ({
      id: u.id,
      nombre: u.nombre,
      cedula: u.cedula,
      email: u.email,
      yaVinculado: tomados.has(u.id),
      motivoVinculo: tomados.has(u.id) ? 'Ya vinculado a otra ficha' : undefined,
    }));
  });

  async ngOnInit() {
    await this.loadAll();
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [conductores, vehiculos, usuarios, categorias, docsResumen, enUso] = await Promise.all([
        this.conductoresService.getAll(),
        this.vehiculosService.getAll(),
        this.conductoresService.getUsuariosVinculables(),
        this.conductoresService.getCategoriasLicencia(),
        this.conductoresService.getDocumentosResumen(),
        this.conductoresService.getVehiculosEnUso(),
      ]);
      this.conductores.set(conductores);
      this.vehiculos.set(vehiculos);
      this.usuarios.set(usuarios);
      this.categorias.set(categorias);
      this.docsResumen.set(new Map(docsResumen.map((r) => [r.conductor_id, r])));
      this.enUsoPorUsuario.set(new Map(enUso.map((v) => [v.usuario_id, v])));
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
  }

  onActivoChange(value: string) {
    this.selectedActivo.set(value as 'all' | 'active' | 'inactive');
    this.currentPage.set(1);
  }

  toggleIncompletos() {
    this.soloIncompletos.update((v) => !v);
    this.currentPage.set(1);
  }

  clearFilters() {
    this.searchQuery.set('');
    this.selectedActivo.set('all');
    this.soloIncompletos.set(false);
    this.currentPage.set(1);
  }

  // ── Pagination ───────────────────────────────────────────
  goToPage(page: number) {
    if (page >= 1 && page <= this.totalPages()) {
      this.currentPage.set(page);
    }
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

  // ── Drawer ───────────────────────────────────────────────
  openCreate() {
    this.editingId.set(null);
    this.saveError.set('');
    this.asignacionesUsuario.set([]);
    this.tags.set([]);
    this.tagInput.set('');
    this.docsAlta.set({ cedula: null, licencia: [] });
    this.camposDelPerfil.set(new Set());
    // C1 — default '02' (vehículos livianos), la categoría RD más común.
    this.form.reset({ activo: true, licencia_tipo: '02', tipo_vehiculo_autorizado: 'Ambos' });
    this.drawerOpen.set(true);
  }

  openEdit(c: Conductor) {
    this.editingId.set(c.id);
    this.saveError.set('');
    this.tags.set([...(c.tags ?? [])]);
    this.tagInput.set('');
    this.docsAlta.set({ cedula: null, licencia: [] });
    // CG11 — en edición, los valores guardados NO se marcan "del perfil".
    this.camposDelPerfil.set(new Set());
    this.form.reset({
      cedula: c.cedula,
      nombre: c.nombre,
      telefono: c.telefono,
      licencia_tipo: c.licencia_tipo,
      licencia_numero: c.licencia_numero,
      licencia_vencimiento: c.licencia_vencimiento,
      tipo_vehiculo_autorizado: c.tipo_vehiculo_autorizado ?? 'Ambos',
      vehiculo_id: c.vehiculo_id,
      usuario_id: c.usuario_id,
      nota: c.nota,
      activo: c.activo,
    });
    void this.cargarAsignacionesUsuario(c.usuario_id ?? null);
    this.drawerOpen.set(true);
  }

  // ── C3 — tags (chips) ─────────────────────────────────────
  addTag(raw: string) {
    const t = raw.trim();
    if (!t) return;
    // Homologación: primera mayúscula; sin duplicados (case-insensitive).
    const norm = t.charAt(0).toUpperCase() + t.slice(1);
    if (!this.tags().some((x) => x.toLowerCase() === norm.toLowerCase())) {
      this.tags.update((list) => [...list, norm]);
    }
    this.tagInput.set('');
  }

  removeTag(tag: string) {
    this.tags.update((list) => list.filter((t) => t !== tag));
  }

  onTagKeydown(event: KeyboardEvent) {
    if (event.key === 'Enter' || event.key === ',') {
      event.preventDefault();
      this.addTag(this.tagInput());
    }
  }

  /**
   * CG9/CG11 — el <app-user-picker> emite el usuario elegido (o limpiado). Al vincular,
   * autollena nombre/cédula/teléfono desde la ficha del usuario (B4/U3) marcándolos
   * "del perfil" (editables). Si ya había datos escritos a mano que se pisarían, pide
   * confirmación antes de reemplazarlos. U2 — carga sus asignaciones activas.
   */
  onPickerSelect(sel: UserPickerSelection) {
    const id = this.cleanUuid(sel.usuario_id);
    this.form.controls.usuario_id.setValue(id);
    if (!id) {
      // Desvinculado: los chips "del perfil" dejan de aplicar (los valores quedan editables).
      this.camposDelPerfil.set(new Set());
      void this.cargarAsignacionesUsuario(null);
      return;
    }
    const u = this.usuarios().find((x) => x.id === id);
    if (u) this.aplicarPerfil(u);
    void this.cargarAsignacionesUsuario(id);
  }

  /** CG11 — vuelca los datos del perfil del usuario al form (con confirmación si pisa texto). */
  private aplicarPerfil(u: UsuarioVinculable) {
    const c = this.form.controls;
    const del = this.camposDelPerfil();
    const cedulaFmt = u.cedula ? formatearCedula(u.cedula) : '';
    const telFmt = u.telefono ? formatearTelefono(u.telefono) : '';

    // Detecta campos con texto escrito a mano (no "del perfil") que un volcado pisaría.
    const pisaria =
      (!!u.nombre && !!c.nombre.value?.trim() && !del.has('nombre') && c.nombre.value!.trim() !== u.nombre) ||
      (!!cedulaFmt && !!c.cedula.value?.trim() && !del.has('cedula') && c.cedula.value!.trim() !== cedulaFmt) ||
      (!!telFmt && !!c.telefono.value?.trim() && !del.has('telefono') && c.telefono.value!.trim() !== telFmt);

    if (
      pisaria &&
      !confirm(this.i18n.t('Ya escribiste datos en el formulario. ¿Reemplazarlos con los del perfil del usuario seleccionado?'))
    ) {
      // El usuario prefiere conservar lo escrito: solo rellena los campos vacíos.
      const nuevos = new Set(del);
      if (u.nombre && !c.nombre.value?.trim()) { c.nombre.setValue(u.nombre); nuevos.add('nombre'); }
      if (cedulaFmt && !c.cedula.value?.trim()) { c.cedula.setValue(cedulaFmt); nuevos.add('cedula'); }
      if (telFmt && !c.telefono.value?.trim()) { c.telefono.setValue(telFmt); nuevos.add('telefono'); }
      this.camposDelPerfil.set(nuevos);
      return;
    }

    // Volcado completo: rellena lo que el perfil tenga y marca esos campos "del perfil".
    const nuevos = new Set<'nombre' | 'cedula' | 'telefono'>();
    if (u.nombre) { c.nombre.setValue(u.nombre); nuevos.add('nombre'); }
    if (cedulaFmt) { c.cedula.setValue(cedulaFmt); nuevos.add('cedula'); }
    if (telFmt) { c.telefono.setValue(telFmt); nuevos.add('telefono'); }
    this.camposDelPerfil.set(nuevos);
  }

  /** CG11 — al editar un campo a mano, deja de considerarse "del perfil". */
  marcarManual(campo: 'nombre' | 'cedula' | 'telefono') {
    if (!this.camposDelPerfil().has(campo)) return;
    this.camposDelPerfil.update((s) => {
      const n = new Set(s);
      n.delete(campo);
      return n;
    });
  }

  private async cargarAsignacionesUsuario(usuarioId: string | null) {
    if (!usuarioId) {
      this.asignacionesUsuario.set([]);
      return;
    }
    try {
      this.asignacionesUsuario.set(await this.vehiculosService.getAsignacionesActivasByUsuario(usuarioId));
    } catch {
      this.asignacionesUsuario.set([]);
    }
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    this.saving.set(true);
    this.saveError.set('');

    // C2 — sanea los uuid opcionales: un <select> nativo con [value]="null"
    // entrega el string "null", que rompe el cast a uuid en Postgres.
    // C3 — nota + tags (tags viven fuera del FormGroup).
    // AD3 — si el usuario escribió un tag pero NO pulsó Enter/coma antes de
    // guardar, ese texto quedaba en `tagInput` y se perdía ("el Tag/rol no se
    // guarda"). Aquí lo confirmamos primero para que sí se persista.
    if (this.tagInput().trim()) this.addTag(this.tagInput());
    const raw = this.form.value;
    const tags = this.tags();
    const payload = {
      ...raw,
      usuario_id: this.cleanUuid(raw.usuario_id),
      vehiculo_id: this.cleanUuid(raw.vehiculo_id),
      nota: raw.nota?.trim() || null,
      tags: tags.length > 0 ? tags : null,
    } as ConductorFormData;

    try {
      const id = this.editingId();
      const nuevaCedula = (payload.cedula ?? '').trim();

      // AA2 — validación amable de cédula duplicada ANTES de escribir (mensaje claro
      // en vez del error crudo `conductores_cedula_key`). El servicio igual mapea el
      // 23505 como red de seguridad ante carreras.
      if (nuevaCedula && (await this.conductoresService.cedulaEnUso(nuevaCedula, id))) {
        this.saveError.set('Ya existe otro conductor con esa cédula. Revísala antes de guardar.');
        this.saving.set(false);
        return;
      }

      if (id) {
        // AA2 — cédula original (para saber si cambió y resincronizar el acceso PIN).
        const original = this.conductores().find((c) => c.id === id);
        const cedulaCambio =
          !!original && this.soloDigitos(original.cedula) !== this.soloDigitos(nuevaCedula);

        const updated = await this.conductoresService.update(id, payload);
        this.conductores.update((list) => list.map((c) => (c.id === id ? updated : c)));
        await this.subirDocsAlta(id); // C4 — también en edición, si se eligieron

        // AA2 — si cambió la cédula y el conductor tiene acceso, resincroniza su
        // email sintético (c-{cedula}@…). El edge no-opea si entra con correo real.
        if (cedulaCambio && original?.usuario_id) {
          try {
            const r = await this.conductoresService.syncAccesoCedula(id);
            if (r.synced) {
              this.toast.success(this.i18n.t('Acceso actualizado'), 'La cédula cambió y el acceso por PIN se resincronizó.');
            }
          } catch (syncErr: unknown) {
            // El conductor SÍ se guardó; solo avisamos que el acceso PIN quedó pendiente.
            this.toast.error(
              this.i18n.t('Acceso por PIN sin resincronizar'),
              syncErr instanceof Error
                ? `El conductor se guardó, pero su acceso por PIN quedó pendiente: ${syncErr.message}`
                : 'El conductor se guardó, pero su acceso por PIN quedó pendiente.',
            );
          }
        }
      } else {
        const created = await this.conductoresService.create(payload);
        this.conductores.update((list) => [...list, created].sort((a, b) => a.nombre.localeCompare(b.nombre)));
        await this.subirDocsAlta(created.id); // C4 — subir cédula/licencia opcionales
      }
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  /** AA2 — cédula reducida a dígitos, para comparar variantes con/sin guiones. */
  private soloDigitos(cedula: string | null | undefined): string {
    return (cedula ?? '').replace(/\D/g, '');
  }

  // ── C4/CG10 — documentos opcionales en el alta (arrastrar/pegar/adjuntar) ──
  onCedulaAdd(files: File[]) {
    if (files[0]) this.docsAlta.update((d) => ({ ...d, cedula: files[0] }));
  }
  onCedulaRemove() {
    this.docsAlta.update((d) => ({ ...d, cedula: null }));
  }
  onLicenciaAdd(files: File[]) {
    this.docsAlta.update((d) => ({ ...d, licencia: [...d.licencia, ...files].slice(0, 2) }));
  }
  onLicenciaRemove(index: number) {
    this.docsAlta.update((d) => ({ ...d, licencia: d.licencia.filter((_, i) => i !== index) }));
  }

  /**
   * C4 — sube cédula/licencia elegidas en el drawer tras crear/editar el
   * conductor. No bloquea el guardado: un fallo avisa por toast y sigue.
   */
  private async subirDocsAlta(conductorId: string) {
    const docs = this.docsAlta();
    const usuarioId = this.userService.profile()?.id ?? null;
    const jobs: Promise<unknown>[] = [];
    if (docs.cedula) {
      jobs.push(this.documentosService.upload('conductor', conductorId, 'cedula', docs.cedula, docs.cedula.name, usuarioId));
    }
    for (const f of docs.licencia) {
      jobs.push(this.documentosService.upload('conductor', conductorId, 'licencia', f, f.name, usuarioId));
    }
    if (jobs.length === 0) return;
    const results = await Promise.allSettled(jobs);
    const fallidos = results.filter((r) => r.status === 'rejected').length;
    if (fallidos > 0) {
      this.toast.warning(this.i18n.t('Documentos'), `${fallidos} documento(s) no se pudieron subir. Puedes reintentarlo desde el perfil.`);
    }
    this.docsAlta.set({ cedula: null, licencia: [] });
  }

  // ── Actions ──────────────────────────────────────────────
  async toggleActivo(c: Conductor) {
    const next = !c.activo;
    this.conductores.update((list) =>
      list.map((item) => (item.id === c.id ? { ...item, activo: next } : item)),
    );
    try {
      await this.conductoresService.toggleActivo(c.id, next);
    } catch {
      this.conductores.update((list) =>
        list.map((item) => (item.id === c.id ? { ...item, activo: !next } : item)),
      );
    }
  }

  // ── T2 — datos de prueba (solo admin) ────────────────────
  /** Marca/desmarca el conductor como dato de prueba. */
  async marcarPrueba(c: Conductor, valor: boolean) {
    if (!this.esAdmin()) return;
    // X14 — avisar cuántos registros relacionados se marcarán/revertirán.
    const n = await this.datosPrueba.contarDerivados('conductores', c.id, valor);
    if (n > 0) {
      const accion = this.i18n.t(valor ? 'marcará' : 'quitará de prueba');
      if (!confirm(this.i18n.t('Esto también {accion} {n} registro(s) relacionado(s) (multas, rutas, checklists, echadas). ¿Continuar?', { accion, n }))) {
        return;
      }
    }
    try {
      await this.datosPrueba.marcar('conductores', c.id, valor);
      this.conductores.update((list) =>
        list.map((x) => (x.id === c.id ? { ...x, es_prueba: valor } : x)),
      );
      this.toast.success(
        this.i18n.t(valor ? 'Marcado como prueba' : 'Quitado de prueba'),
        `"${c.nombre}" ${valor ? 'ahora es un dato de prueba' : 'ya no es un dato de prueba'}.`,
      );
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  /** Elimina definitivamente un conductor de prueba (solo admin). */
  async eliminarPrueba(c: Conductor) {
    if (!this.esAdmin() || !c.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar el dato de prueba "{nombre}"? Esta acción no se puede deshacer.', { nombre: c.nombre }))) return;
    try {
      await this.datosPrueba.eliminar('conductores', c.id);
      this.conductores.update((list) => list.filter((x) => x.id !== c.id));
      this.toast.success(this.i18n.t('Dato de prueba eliminado'), `Se eliminó "${c.nombre}".`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  // ── Helpers ──────────────────────────────────────────────
  // C2 — normaliza uuid de <select> ("null"/""/undefined → null). Ver uuid.util.
  private cleanUuid = cleanUuid;

  // U9 — fecha legible; U5 — teléfono formateado en el listado.
  formatFecha = formatFechaDisplay;
  formatTelefono = formatearTelefono;

  /** AP7 — etiqueta legible de la plataforma del dispositivo (automático). */
  dispositivoLabel(plataforma: string | null | undefined): string {
    switch (plataforma) {
      case 'android': return 'Android';
      case 'ios': return 'iPhone';
      case 'ios-pwa': return 'iPhone (PWA)';
      case 'web': return 'Web';
      default: return plataforma ?? '—';
    }
  }

  isLicenciaExpiringSoon(vencimiento: string | null): boolean {
    if (!vencimiento) return false;
    return daysUntil(vencimiento) <= this.flotaConfig.umbralLicenciaDias();
  }

  isLicenciaExpired(vencimiento: string | null): boolean {
    if (!vencimiento) return false;
    return daysUntil(vencimiento) < 0;
  }

  getLicenciaClass(vencimiento: string | null): string {
    if (this.isLicenciaExpired(vencimiento)) return 'conductores__licencia-date conductores__licencia-date--expired';
    if (this.isLicenciaExpiringSoon(vencimiento)) return 'conductores__licencia-date conductores__licencia-date--warning';
    return 'conductores__licencia-date';
  }

  get f() {
    return this.form.controls;
  }
}
