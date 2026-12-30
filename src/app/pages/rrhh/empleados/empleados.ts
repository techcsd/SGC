import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
} from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { IngresoChecklist } from '../ingreso/ingreso-checklist';
import { EmpleadosService } from '../../../../shared/services/empleados.service';
import { UserService } from '../../../core/services/user.service';
import {
  Empleado,
  EmpleadoDocumento,
  TIPOS_CONTRATO,
  DEPARTAMENTOS,
  TipoContrato,
  GENEROS,
  ESTADOS_CIVILES,
  TIPOS_DOCUMENTO_EMPLEADO,
  CARGOS,
  AFPS,
  ARS_LIST,
  BANCOS,
  CEDULA_PATTERN,
} from '../../../../shared/models/empleado.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { TelefonoMask } from '../../../../shared/ui/telefono-mask.directive';
import { CedulaMask } from '../../../../shared/ui/cedula-mask.directive';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ExportExcel, ExportColumn, ExportSection } from '../../../../shared/components/export-excel/export-excel';
import { formatAntiguedad, formatFechaDisplay, todayIso } from '../../../../shared/utils/fecha.util';
import { formatearTelefono } from '../../../../shared/utils/telefono.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { TecnologiaService } from '../../../../shared/services/tecnologia.service';
import { TecEquipo } from '../../../../shared/models/tecnologia.model';
import { EmpleadoAsignacionesService, EmpleadoAsignacion, AsignacionEstado } from '../../../../shared/services/empleado-asignaciones.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';

import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
@Component({
  selector: 'app-empleados',
  imports: [Skeleton, ReactiveFormsModule, FormDrawer, DecimalPipe, TelefonoMask, CedulaMask, ExportExcel, StaggerDirective, TranslatePipe, RouterLink, IngresoChecklist],
  templateUrl: './empleados.html',
  styleUrl: './empleados.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Empleados implements OnInit {
  private empleadosService = inject(EmpleadosService);
  private userService = inject(UserService);
  private tecnologiaService = inject(TecnologiaService);
  private asignacionesService = inject(EmpleadoAsignacionesService);
  private datosPruebaViewSvc = inject(DatosPruebaViewService);
  private datosPrueba = inject(DatosPruebaService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private route = inject(ActivatedRoute);

  // EO2 — pestañas de la ficha: datos / ingreso.
  detailTab = signal<'datos' | 'ingreso'>('datos');
  puedeVerIngreso = computed(() => this.userService.puedeVerSubmodulo('rrhh.ingreso'));

  // Z5(d) — datos de prueba (marcar/badge/toggle/eliminar), solo admin.
  esAdmin = computed(() => this.userService.hasRole('admin'));
  mostrarPrueba = this.datosPruebaViewSvc.ver;

  // ── Data state ──────────────────────────────────────────
  empleados = signal<Empleado[]>([]);

  // ── Export a Excel (con seccionado por estado / departamento / contrato / cargo) ──
  readonly exportCols: ExportColumn[] = [
    { key: 'nombre', label: 'Nombre', value: (r) => `${(r as Empleado).nombre} ${(r as Empleado).apellido}`.trim() },
    { key: 'cedula', label: 'Cédula', value: (r) => (r as Empleado).cedula },
    { key: 'cargo', label: 'Cargo', value: (r) => (r as Empleado).cargo },
    { key: 'departamento', label: 'Departamento', value: (r) => (r as Empleado).departamento ?? '' },
    { key: 'contrato', label: 'Tipo de contrato', value: (r) => this.getTipoContratoLabel((r as Empleado).tipo_contrato) },
    { key: 'ingreso', label: 'Fecha de ingreso', value: (r) => (r as Empleado).fecha_ingreso ?? '' },
    { key: 'estado', label: 'Estado', value: (r) => ((r as Empleado).activo ? 'Activo' : 'Inactivo') },
    { key: 'telefono', label: 'Teléfono', value: (r) => (r as Empleado).telefono ?? '' },
    { key: 'email', label: 'Email', value: (r) => (r as Empleado).email ?? '' },
    { key: 'genero', label: 'Género', value: (r) => { const g = (r as Empleado).genero; return g ? this.generoLabel(g) : ''; } },
    { key: 'jefe', label: 'Supervisor', value: (r) => this.jefeNombre(r as Empleado) },
    { key: 'salario', label: 'Salario', value: (r) => (r as Empleado).salario ?? '', default: false },
  ];
  readonly exportSecciones: ExportSection[] = [
    { key: 'estado', label: 'Estado', values: (r) => [(r as Empleado).activo ? 'Activo' : 'Inactivo'] },
    { key: 'depto', label: 'Departamento', values: (r) => { const d = (r as Empleado).departamento; return d ? [d] : []; } },
    { key: 'contrato', label: 'Tipo de contrato', values: (r) => [this.getTipoContratoLabel((r as Empleado).tipo_contrato)] },
    { key: 'cargo', label: 'Cargo', values: (r) => { const c = (r as Empleado).cargo; return c ? [c] : []; } },
  ];
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedDepartamento = signal('');
  selectedTipoContrato = signal('');
  selectedActivo = signal<'all' | 'active' | 'inactive'>('all');

  // ── Pagination ───────────────────────────────────────────
  currentPage = signal(1);
  readonly PAGE_SIZE = 20;

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  editingId = signal<string | null>(null);

  // ── Detail drawer (solo lectura) ─────────────────────────
  detailOpen = signal(false);
  detailEmpleado = signal<Empleado | null>(null);
  // QA-072 — equipos TI asignados al empleado (solo lectura)
  equiposTI = signal<TecEquipo[]>([]);
  equiposTILoading = signal(false);

  // ── AF33 — asignaciones de la empresa (equipos/uniformes/cascos…) ──
  asignaciones = signal<EmpleadoAsignacion[]>([]);
  asigLoading = signal(false);
  asigFotos = signal<Record<string, string>>({});
  puedeGestionarRrhh = computed(() => this.esAdmin() || this.userService.hasModulo('rrhh'));

  // Drawer "Asignar item"
  asigDrawer = signal(false);
  asigGuardando = signal(false);
  asigFotoFile = signal<File | null>(null);
  asigForm = new FormGroup({
    item_nombre: new FormControl('', [Validators.required, Validators.maxLength(120)]),
    categoria: new FormControl<string>('equipo'),
    notas: new FormControl<string>(''),
  });
  readonly ASIG_CATEGORIAS = ['equipo', 'uniforme', 'casco', 'herramienta', 'EPP', 'otro'];
  readonly ASIG_ESTADOS: { value: AsignacionEstado; label: string; badge: string }[] = [
    { value: 'asignado', label: 'Asignado', badge: 'success' },
    { value: 'devuelto', label: 'Devuelto', badge: 'neutral' },
    { value: 'perdido', label: 'Perdido', badge: 'danger' },
    { value: 'dañado', label: 'Dañado', badge: 'warning' },
  ];
  estadoAsigMeta(estado: AsignacionEstado) {
    return this.ASIG_ESTADOS.find((e) => e.value === estado) ?? { value: estado, label: estado, badge: 'neutral' };
  }
  asigFotoUrl(path: string | null): string | null {
    return path ? (this.asigFotos()[path] ?? null) : null;
  }

  readonly formatFecha = formatFechaDisplay;
  readonly formatTelefono = formatearTelefono;

  readonly TIPOS_CONTRATO = TIPOS_CONTRATO;
  readonly DEPARTAMENTOS = DEPARTAMENTOS;
  readonly GENEROS = GENEROS;
  readonly ESTADOS_CIVILES = ESTADOS_CIVILES;
  readonly TIPOS_DOCUMENTO = TIPOS_DOCUMENTO_EMPLEADO;
  readonly CARGOS = CARGOS;
  readonly AFPS = AFPS;
  readonly ARS_LIST = ARS_LIST;
  readonly BANCOS = BANCOS;
  readonly today = todayIso();

  // ── Employee documents (edit mode) ───────────────────────
  documentos = signal<EmpleadoDocumento[]>([]);
  documentosLoading = signal(false);
  uploadingDoc = signal(false);
  docTipo = new FormControl<string>('contrato');

  form = new FormGroup({
    cedula: new FormControl('', [Validators.required, Validators.pattern(CEDULA_PATTERN)]),
    nombre: new FormControl('', [Validators.required, Validators.maxLength(100)]),
    apellido: new FormControl('', [Validators.required, Validators.maxLength(100)]),
    cargo: new FormControl('', [Validators.required, Validators.maxLength(100)]),
    departamento: new FormControl<string | null>(null),
    tipo_contrato: new FormControl<TipoContrato>('indefinido', [Validators.required]),
    fecha_ingreso: new FormControl('', [Validators.required]),
    salario: new FormControl<number | null>(null, [Validators.required, Validators.min(1)]),
    telefono: new FormControl<string | null>(null),
    email: new FormControl<string | null>(null, [Validators.email]),
    direccion: new FormControl<string | null>(null),
    activo: new FormControl<boolean>(true),
    // ── Datos personales ──
    fecha_nacimiento: new FormControl<string | null>(null),
    genero: new FormControl<string | null>(null),
    estado_civil: new FormControl<string | null>(null),
    contacto_emergencia_nombre: new FormControl<string | null>(null),
    contacto_emergencia_telefono: new FormControl<string | null>(null),
    // ── Organización / RRHH ──
    jefe_id: new FormControl<string | null>(null),
    dias_vacaciones_anuales: new FormControl<number>(14, [Validators.min(0), Validators.max(60)]),
    fecha_egreso: new FormControl<string | null>(null),
    motivo_egreso: new FormControl<string | null>(null),
    // ── Seguridad social / nómina ──
    numero_tss: new FormControl<string | null>(null),
    afp: new FormControl<string | null>(null),
    ars: new FormControl<string | null>(null),
    banco: new FormControl<string | null>(null),
    cuenta_banco: new FormControl<string | null>(null),
    es_prueba: new FormControl<boolean>(false),
  });

  // Possible supervisors: any active (non-test) employee other than the one being edited.
  jefeOptions = computed(() =>
    this.datosPruebaViewSvc.visibles(this.empleados()).filter((e) => e.activo && e.id !== this.editingId()),
  );

  // ── Computed ─────────────────────────────────────────────
  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const dept = this.selectedDepartamento();
    const tipo = this.selectedTipoContrato();
    const status = this.selectedActivo();
    const verPrueba = this.esAdmin() && this.mostrarPrueba();

    return this.empleados().filter((e) => {
      if (e.es_prueba && !verPrueba) return false;
      if (q) {
        const full = `${e.nombre} ${e.apellido} ${e.cedula} ${e.cargo}`.toLowerCase();
        if (!full.includes(q)) return false;
      }
      if (dept && e.departamento !== dept) return false;
      if (tipo && e.tipo_contrato !== tipo) return false;
      if (status === 'active' && !e.activo) return false;
      if (status === 'inactive' && e.activo) return false;
      return true;
    });
  });

  paginated = computed(() => {
    const start = (this.currentPage() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  totalPages = computed(() => Math.ceil(this.filtered().length / this.PAGE_SIZE));

  drawerTitle = computed(() =>
    this.editingId() ? 'Editar empleado' : 'Nuevo empleado',
  );

  // ── Summary cards ─────────────────────────────────────────
  // AE1 — las tarjetas NUNCA cuentan datos de prueba (salvo que el admin active el toggle).
  totalActivos = computed(() => this.datosPruebaViewSvc.visibles(this.empleados()).filter((e) => e.activo).length);
  totalPorContrato = computed(
    () => this.datosPruebaViewSvc.visibles(this.empleados()).filter((e) => e.tipo_contrato === 'temporal' || e.tipo_contrato === 'obra').length,
  );

  async ngOnInit() {
    await this.loadAll();
    // EO2 — «Completar» desde Ingresos en curso llega con ?editar=<empleado>.
    const editar = this.route.snapshot.queryParamMap.get('editar');
    const emp = editar ? this.empleados().find((e) => e.id === editar) : undefined;
    if (emp) this.openEdit(emp);
  }

  /** EO2 — «Completar» desde el checklist: pasa de la ficha al formulario. */
  completarFicha() {
    const emp = this.detailEmpleado();
    if (!emp) return;
    this.closeDetail();
    this.openEdit(emp);
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const data = await this.empleadosService.getAll();
      this.empleados.set(data);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar los empleados.');
    } finally {
      this.loading.set(false);
    }
  }

  // ── Filters ──────────────────────────────────────────────
  onSearch(value: string) {
    this.searchQuery.set(value);
    this.currentPage.set(1);
  }

  onDepartamentoChange(value: string) {
    this.selectedDepartamento.set(value);
    this.currentPage.set(1);
  }

  onTipoContratoChange(value: string) {
    this.selectedTipoContrato.set(value);
    this.currentPage.set(1);
  }

  onActivoChange(value: string) {
    this.selectedActivo.set(value as 'all' | 'active' | 'inactive');
    this.currentPage.set(1);
  }

  clearFilters() {
    this.searchQuery.set('');
    this.selectedDepartamento.set('');
    this.selectedTipoContrato.set('');
    this.selectedActivo.set('all');
    this.currentPage.set(1);
  }

  hasFilters = computed(
    () => !!this.searchQuery() || !!this.selectedDepartamento() || !!this.selectedTipoContrato() || this.selectedActivo() !== 'all',
  );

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
    this.documentos.set([]);
    this.form.reset({ activo: true, tipo_contrato: 'indefinido', dias_vacaciones_anuales: 14, es_prueba: false });
    this.drawerOpen.set(true);
  }

  openEdit(emp: Empleado) {
    this.editingId.set(emp.id);
    this.saveError.set('');
    this.form.reset({
      cedula: emp.cedula,
      nombre: emp.nombre,
      apellido: emp.apellido,
      cargo: emp.cargo,
      departamento: emp.departamento,
      tipo_contrato: emp.tipo_contrato,
      fecha_ingreso: emp.fecha_ingreso,
      salario: emp.salario,
      telefono: emp.telefono,
      email: emp.email,
      direccion: emp.direccion,
      activo: emp.activo,
      fecha_nacimiento: emp.fecha_nacimiento,
      genero: emp.genero,
      estado_civil: emp.estado_civil,
      contacto_emergencia_nombre: emp.contacto_emergencia_nombre,
      contacto_emergencia_telefono: emp.contacto_emergencia_telefono,
      jefe_id: emp.jefe_id,
      dias_vacaciones_anuales: emp.dias_vacaciones_anuales,
      fecha_egreso: emp.fecha_egreso,
      motivo_egreso: emp.motivo_egreso,
      numero_tss: emp.numero_tss,
      afp: emp.afp,
      ars: emp.ars,
      banco: emp.banco,
      cuenta_banco: emp.cuenta_banco,
      es_prueba: emp.es_prueba ?? false,
    });
    this.drawerOpen.set(true);
    void this.loadDocumentos(emp.id);
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  // ── Detail drawer (solo lectura) ─────────────────────────
  openDetail(emp: Empleado) {
    this.detailEmpleado.set(emp);
    this.detailTab.set('datos');
    this.detailOpen.set(true);
    void this.loadEquiposTI(emp.id);
    void this.loadAsignaciones(emp.id);
  }

  // ── AF33 — asignaciones de la empresa al empleado ──
  private async loadAsignaciones(empleadoId: string) {
    this.asigLoading.set(true);
    this.asignaciones.set([]);
    this.asigFotos.set({});
    try {
      const list = await this.asignacionesService.getByEmpleado(empleadoId);
      this.asignaciones.set(list);
      for (const a of list) {
        if (a.foto_path) {
          this.asignacionesService.getFotoUrl(a.foto_path).then((u) => {
            if (u) this.asigFotos.update((m) => ({ ...m, [a.foto_path!]: u }));
          });
        }
      }
    } catch {
      // complementario, no bloquea la ficha
    } finally {
      this.asigLoading.set(false);
    }
  }

  openAsignar() {
    this.asigForm.reset({ item_nombre: '', categoria: 'equipo', notas: '' });
    this.asigFotoFile.set(null);
    this.asigDrawer.set(true);
  }
  closeAsignar() { this.asigDrawer.set(false); }
  onAsigFoto(e: Event) {
    this.asigFotoFile.set((e.target as HTMLInputElement).files?.[0] ?? null);
  }

  async guardarAsignacion() {
    const emp = this.detailEmpleado();
    if (!emp || this.asigGuardando()) return;
    if (this.asigForm.invalid) { this.asigForm.markAllAsTouched(); return; }
    this.asigGuardando.set(true);
    try {
      let fotoPath: string | null = null;
      const file = this.asigFotoFile();
      if (file) fotoPath = await this.asignacionesService.subirFoto(emp.id, file);
      const v = this.asigForm.getRawValue();
      await this.asignacionesService.asignar({
        empleado_id: emp.id,
        item_nombre: v.item_nombre!.trim(),
        categoria: v.categoria || null,
        foto_path: fotoPath,
        notas: v.notas?.trim() || null,
      });
      await this.loadAsignaciones(emp.id);
      this.asigDrawer.set(false);
      this.toast.success(this.i18n.t('Item asignado'), `Se asignó "${v.item_nombre}" a ${emp.nombre}.`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo asignar el item.');
    } finally {
      this.asigGuardando.set(false);
    }
  }

  async cambiarEstadoAsig(a: EmpleadoAsignacion, estado: AsignacionEstado) {
    const emp = this.detailEmpleado();
    if (!emp || a.estado === estado) return;
    const label = this.i18n.t(this.estadoAsigMeta(estado).label).toLowerCase();
    if (!confirm(this.i18n.t('¿Marcar "{item}" como {label}?', { item: a.item_nombre, label }))) return;
    try {
      await this.asignacionesService.cambiarEstado(a.id, estado);
      await this.loadAsignaciones(emp.id);
      this.toast.success(this.i18n.t('Actualizado'), `"${a.item_nombre}" → ${label}.`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : 'No se pudo actualizar.');
    }
  }

  // QA-072 — carga los equipos TI activos asignados al empleado.
  private async loadEquiposTI(empleadoId: string) {
    this.equiposTILoading.set(true);
    this.equiposTI.set([]);
    try {
      this.equiposTI.set(await this.tecnologiaService.getEquiposByEmpleado(empleadoId));
    } catch {
      // no bloqueante: el inventario TI es información complementaria
    } finally {
      this.equiposTILoading.set(false);
    }
  }

  closeDetail() {
    this.detailOpen.set(false);
  }

  detailTitle = computed(() => {
    const e = this.detailEmpleado();
    return e ? `${e.nombre} ${e.apellido}` : 'Detalle del empleado';
  });

  // Supervisor resolved client-side from the loaded list (no jefe embed in the SELECT).
  jefeNombre(emp: Empleado): string {
    if (!emp.jefe_id) return '—';
    const jefe = this.empleados().find((e) => e.id === emp.jefe_id);
    return jefe ? `${jefe.nombre} ${jefe.apellido}` : '—';
  }

  generoLabel(genero: string | null): string {
    if (!genero) return '—';
    return GENEROS.find((g) => g.value === genero)?.label ?? genero;
  }

  estadoCivilLabel(estadoCivil: string | null): string {
    if (!estadoCivil) return '—';
    return ESTADOS_CIVILES.find((ec) => ec.value === estadoCivil)?.label ?? estadoCivil;
  }

  // ── Employee documents ───────────────────────────────────
  private async loadDocumentos(empleadoId: string) {
    this.documentosLoading.set(true);
    this.documentos.set([]);
    try {
      this.documentos.set(await this.empleadosService.getDocumentos(empleadoId));
    } finally {
      this.documentosLoading.set(false);
    }
  }

  async onDocSelected(event: Event) {
    const empleadoId = this.editingId();
    const input = event.target as HTMLInputElement;
    const files = input.files;
    if (!empleadoId || !files || files.length === 0) return;

    this.uploadingDoc.set(true);
    try {
      const tipo = this.docTipo.value || 'otro';
      for (const file of Array.from(files)) {
        const doc = await this.empleadosService.subirDocumento(empleadoId, tipo, file, this.userService.profile()?.id ?? null);
        this.documentos.update((list) => [doc, ...list]);
      }
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al subir el documento.');
    } finally {
      this.uploadingDoc.set(false);
      input.value = '';
    }
  }

  async descargarDoc(doc: EmpleadoDocumento) {
    const url = await this.empleadosService.getDocumentoUrl(doc.archivo_path);
    window.open(url, '_blank');
  }

  async eliminarDoc(doc: EmpleadoDocumento) {
    await this.empleadosService.eliminarDocumento(doc.id, doc.archivo_path);
    this.documentos.update((list) => list.filter((d) => d.id !== doc.id));
  }

  docTipoLabel(tipo: string): string {
    return this.TIPOS_DOCUMENTO.find((t) => t.value === tipo)?.label ?? tipo;
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    this.saving.set(true);

    // Z5(d) — al marcar como prueba en edición, avisar de derivados afectados.
    const idEdit = this.editingId();
    if (idEdit && this.form.value.es_prueba) {
      const n = await this.datosPrueba.contarDerivados('empleados', idEdit, true);
      if (n > 0 && !confirm(this.i18n.t('Esto también marcará como prueba {n} registro(s) relacionado(s). ¿Continuar?', { n }))) {
        this.saving.set(false);
        return;
      }
    }

    this.saveError.set('');

    const raw = this.form.value;
    const payload: Partial<Empleado> = {
      cedula: raw.cedula!,
      nombre: raw.nombre!,
      apellido: raw.apellido!,
      cargo: raw.cargo!,
      departamento: raw.departamento || null,
      tipo_contrato: raw.tipo_contrato!,
      fecha_ingreso: raw.fecha_ingreso!,
      salario: raw.salario ?? 0,
      telefono: raw.telefono || null,
      email: raw.email || null,
      direccion: raw.direccion || null,
      activo: raw.activo ?? true,
      fecha_nacimiento: raw.fecha_nacimiento || null,
      genero: (raw.genero as Empleado['genero']) || null,
      estado_civil: (raw.estado_civil as Empleado['estado_civil']) || null,
      contacto_emergencia_nombre: raw.contacto_emergencia_nombre || null,
      contacto_emergencia_telefono: raw.contacto_emergencia_telefono || null,
      jefe_id: raw.jefe_id || null,
      dias_vacaciones_anuales: raw.dias_vacaciones_anuales ?? 14,
      fecha_egreso: raw.fecha_egreso || null,
      motivo_egreso: raw.motivo_egreso || null,
      numero_tss: raw.numero_tss || null,
      afp: raw.afp || null,
      ars: raw.ars || null,
      banco: raw.banco || null,
      cuenta_banco: raw.cuenta_banco || null,
      es_prueba: raw.es_prueba ?? false,
    };

    try {
      const id = this.editingId();
      if (id) {
        const updated = await this.empleadosService.update(id, payload);
        this.empleados.update((list) => list.map((e) => (e.id === id ? updated : e)));
      } else {
        const created = await this.empleadosService.create(payload);
        this.empleados.update((list) => [created, ...list]);
      }
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al guardar.');
    } finally {
      this.saving.set(false);
    }
  }

  async toggleActivo(emp: Empleado) {
    const next = !emp.activo;
    this.empleados.update((list) =>
      list.map((e) => (e.id === emp.id ? { ...e, activo: next } : e)),
    );
    try {
      await this.empleadosService.toggleActivo(emp.id, next);
    } catch {
      this.empleados.update((list) =>
        list.map((e) => (e.id === emp.id ? { ...e, activo: !next } : e)),
      );
    }
  }

  /** Z5(d) — elimina definitivamente un empleado marcado como dato de prueba (solo admin). */
  async eliminarPrueba(emp: Empleado) {
    if (!this.esAdmin() || !emp.es_prueba) return;
    if (!confirm(this.i18n.t('¿Eliminar el dato de prueba "{nombre}"? Esta acción no se puede deshacer.', { nombre: `${emp.nombre} ${emp.apellido}` }))) return;
    try {
      await this.datosPrueba.eliminar('empleados', emp.id);
      this.empleados.update((list) => list.filter((x) => x.id !== emp.id));
      this.toast.success(this.i18n.t('Dato de prueba eliminado'), `Se eliminó "${emp.nombre} ${emp.apellido}".`);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error al eliminar'), e instanceof Error ? e.message : 'Intenta de nuevo.');
    }
  }

  /** Exporta los empleados filtrados a Excel con todos los campos visibles. */
  async exportar() {
    const rows = this.filtered().map((e) => ({
      Cédula: e.cedula,
      Nombre: e.nombre,
      Apellido: e.apellido,
      Cargo: e.cargo,
      Departamento: e.departamento ?? '',
      'Tipo de contrato': this.getTipoContratoLabel(e.tipo_contrato),
      'Fecha de ingreso': e.fecha_ingreso,
      Antigüedad: formatAntiguedad(e.fecha_ingreso),
      Salario: e.salario,
      Teléfono: e.telefono ? formatearTelefono(e.telefono) : '',
      Correo: e.email ?? '',
      Dirección: e.direccion ?? '',
      Supervisor: this.jefeNombre(e),
      'Fecha nacimiento': e.fecha_nacimiento ?? '',
      Género: this.generoLabel(e.genero),
      'Estado civil': this.estadoCivilLabel(e.estado_civil),
      'Contacto emergencia': e.contacto_emergencia_nombre ?? '',
      'Tel. emergencia': e.contacto_emergencia_telefono ? formatearTelefono(e.contacto_emergencia_telefono) : '',
      'Días vacaciones/año': e.dias_vacaciones_anuales,
      'No. TSS': e.numero_tss ?? '',
      AFP: e.afp ?? '',
      ARS: e.ars ?? '',
      Banco: e.banco ?? '',
      'No. cuenta': e.cuenta_banco ?? '',
      Estado: e.activo ? 'Activo' : 'Inactivo',
      'Fecha de salida': e.fecha_egreso ?? '',
      'Motivo de salida': e.motivo_egreso ?? '',
    }));
    await exportarExcel('empleados', rows);
  }

  // ── Helpers ──────────────────────────────────────────────
  getAntiguedad(fecha: string): string {
    return formatAntiguedad(fecha);
  }

  getTipoContratoBadge(tipo: TipoContrato): string {
    switch (tipo) {
      case 'indefinido': return 'success';
      case 'temporal': return 'warning';
      case 'obra': return 'info';
    }
  }

  getTipoContratoLabel(tipo: TipoContrato): string {
    return TIPOS_CONTRATO.find((t) => t.value === tipo)?.label ?? tipo;
  }

  get f() {
    return this.form.controls;
  }
}
