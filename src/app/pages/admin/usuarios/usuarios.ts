import { motivoSinCalendario } from '../../../../shared/utils/calendario-conexion.util';
import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
} from '@angular/core';
import { Router, RouterLink, ActivatedRoute } from '@angular/router';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { AdminService, UsuarioAdmin } from '../../../../shared/services/admin.service';
import { SolicitudesMaterialService, MaterialACargo } from '../../../../shared/services/solicitudes-material.service';
import { SupabaseService } from '../../../core/services/supabase.service';
import { UserService } from '../../../core/services/user.service';
import { AuthService } from '../../../core/services/auth.service';
import { Rol } from '../../../../shared/models/usuario.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { formatFechaMedia, formatFechaRelativa } from '../../../../shared/utils/fecha.util';
import { identidadLabel, esEmailSintetico } from '../../../../shared/utils/identidad.util';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { Paginator } from '../../../../shared/ui/paginator/paginator';
import { ExportExcel, ExportColumn, ExportSection } from '../../../../shared/components/export-excel/export-excel';
import { Icon } from '../../../../shared/ui/icon/icon';
import { CedulaMask } from '../../../../shared/ui/cedula-mask.directive';
import { FilterSelect, FilterOption } from '../../../../shared/ui/filter-select/filter-select';
import { VerFotoDirective } from '../../../../shared/ui/lightbox/ver-foto.directive';

import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
type SortKey = 'nombre' | 'web' | 'app';

@Component({
  selector: 'app-admin-usuarios',
  imports: [ReactiveFormsModule, RouterLink, FormDrawer, Skeleton, Paginator, ExportExcel, Icon, CedulaMask, FilterSelect, VerFotoDirective, TranslatePipe],
  templateUrl: './usuarios.html',
  styleUrl: './usuarios.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  // DH12 — el menú kebab se posiciona una vez con getBoundingClientRect(); si la
  // ventana cambia de tamaño con el menú abierto, queda flotando en el lugar
  // viejo. Más simple y seguro que reposicionarlo: cerrarlo.
  host: { '(window:resize)': 'closeMenu()' },
})
export class AdminUsuarios implements OnInit {
  private adminService = inject(AdminService);
  private solicitudesService = inject(SolicitudesMaterialService);
  private userService = inject(UserService);
  private supabase = inject(SupabaseService);
  private auth = inject(AuthService);
  private router = inject(Router);
  private route = inject(ActivatedRoute);
  protected i18n = inject(I18nService);

  // AZ10 — "Entrar como" (impersonación de soporte).
  entrandoComoId = signal<string | null>(null);

  /** ¿El usuario objetivo es admin? (no se puede impersonar a otro admin). */
  esUsuarioAdmin(u: UsuarioAdmin): boolean {
    return (u.roles ?? []).some((r) => r.rol?.codigo === 'admin');
  }

  async entrarComo(u: UsuarioAdmin) {
    this.closeMenu();
    if (this.isSelf(u) || this.esUsuarioAdmin(u) || this.entrandoComoId()) return;
    if (!confirm(this.i18n.t('¿Entrar como "{nombre}"? Verás el sistema como este usuario. Todo queda registrado en la auditoría; sal con el banner superior.', { nombre: u.nombre }))) return;
    this.entrandoComoId.set(u.id);
    try {
      const { error } = await this.auth.entrarComoUsuario(u.id);
      if (error) { this.accionError.set(error); this.entrandoComoId.set(null); return; }
      window.location.assign('/'); // recarga completa para cargar el perfil del objetivo
    } catch (e: unknown) {
      this.accionError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo entrar como el usuario.'));
      this.entrandoComoId.set(null);
    }
  }

  formatFecha = formatFechaMedia; // U9
  formatRelativa = formatFechaRelativa; // W12
  // BH4 — nunca mostrar el email sintético: cédula o "usuario de prueba" en su lugar.
  identidad = identidadLabel;

  // BI5 — ¿este usuario entra por cédula (email sintético, sin buzón real)? Si sí, el
  // botón "Restablecer contraseña" (que manda un correo que no existe) se reemplaza por
  // "Fijar PIN". La info para no ofrecer la acción imposible ya está en pantalla (regla 4).
  esSintetico(u: UsuarioAdmin): boolean {
    return esEmailSintetico((u as { email?: string | null }).email ?? null);
  }

  // ── W10 — detalle de usuario (drawer) ────────────────────
  detailUser = signal<UsuarioAdmin | null>(null);
  detailOpen = signal(false);

  // ── W12 — orden por columnas (incl. última actividad) ────
  sortKey = signal<SortKey>('nombre');
  sortDir = signal<'asc' | 'desc'>('asc');

  // ── Data ─────────────────────────────────────────────────
  usuarios = signal<UsuarioAdmin[]>([]);
  roles = signal<Rol[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');
  /** DL-36 — errores de ACCIONES (entrar como, eliminar, marca de prueba), separado
   *  de `error` (solo carga): antes compartían la misma señal y un clic fallido
   *  escondía la tabla entera + el filtro de búsqueda (`usuarios.html:72` dependía
   *  de `error()`). */
  accionError = signal('');

  // ── Filters ──────────────────────────────────────────────
  searchQuery = signal('');
  selectedStatus = signal<'all' | 'active' | 'inactive'>('all');
  // EM9 — «Calendario: no conectado». null = no se pudo leer (el filtro no se muestra).
  calendarioEstados = signal<Map<string, string> | null>(null);
  soloSinCalendario = signal(false);
  onCalendarioChange(v: string) {
    this.soloSinCalendario.set(v === 'sin');
    this.page.set(1);
  }
  motivoCalendario(u: UsuarioAdmin): string | null {
    return motivoSinCalendario((u as { email?: string | null }).email, this.calendarioEstados()?.get(u.id));
  }
  // CK9 — filtro por rol (multi): valores = códigos de rol; '__sin_rol__' = usuarios sin rol.
  selectedRoles = signal<string[]>([]);
  readonly SIN_ROL = '__sin_rol__';

  // ── Pagination ───────────────────────────────────────────
  page = signal(1);
  readonly PAGE_SIZE = 20;

  // ── Drawer ───────────────────────────────────────────────
  drawerOpen = signal(false);
  editingUser = signal<UsuarioAdmin | null>(null);
  selectedRolIds = signal<number[]>([]);

  form = new FormGroup({
    nombre: new FormControl('', [Validators.required, Validators.maxLength(150)]),
    activo: new FormControl<boolean>(true),
  });

  // ── Create drawer ────────────────────────────────────────
  createDrawerOpen = signal(false);
  creating = signal(false);
  createError = signal('');
  // AZ7/BH4 — un solo lugar para crear: invitación por correo, usuario de prueba
  // (sin correo), o acceso por cédula + PIN (personal de campo sin correo).
  createTipo = signal<'invitacion' | 'prueba' | 'cedula'>('invitacion');
  createRolIds = signal<number[]>([]);
  createResult = signal<{ email: string; password: string } | null>(null);
  // BH4 — form del alta por cédula.
  cedulaForm = new FormGroup({
    nombre: new FormControl('', [Validators.required, Validators.maxLength(150)]),
    cedula: new FormControl('', [Validators.required, Validators.pattern(/^[0-9-]{6,}$/)]),
    // BR8 — el acceso por cédula+PIN admite también al encargado de patio (El flaco).
    tipo: new FormControl<'capataz' | 'conductor' | 'encargado' | 'chofer_privado'>('capataz', [Validators.required]),
    pin: new FormControl('', [Validators.required, Validators.pattern(/^\d{6}$/)]),
  });
  // AZ7 — marcar/desmarcar como prueba
  marcandoId = signal<string | null>(null);

  createForm = new FormGroup({
    email: new FormControl('', [Validators.required, Validators.email]),
    fullName: new FormControl('', [Validators.required, Validators.maxLength(150)]),
    roleId: new FormControl<number | null>(null),
  });

  toggleCreateRol(id: number, checked: boolean) {
    this.createRolIds.update((ids) => (checked ? [...new Set([...ids, id])] : ids.filter((x) => x !== id)));
  }

  // ── Password reset ───────────────────────────────────────
  resettingId = signal<string | null>(null);
  resetMessage = signal<{ userId: string; text: string } | null>(null);

  // ── BI5 — Fijar PIN (usuarios que entran por cédula) ─────
  pinDrawerOpen = signal(false);
  pinUser = signal<UsuarioAdmin | null>(null);
  pinSaving = signal(false);
  pinError = signal('');
  pinResult = signal<string | null>(null); // el PIN fijado, se muestra una sola vez
  pinCopied = signal(false);
  pinForm = new FormGroup({
    pin: new FormControl('', [Validators.required, Validators.pattern(/^\d{6}$/)]),
  });

  /** Abre el diálogo de fijar PIN con un PIN generado por defecto (editable). */
  abrirFijarPin(u: UsuarioAdmin) {
    this.closeMenu();
    this.pinUser.set(u);
    this.pinError.set('');
    this.pinResult.set(null);
    this.pinCopied.set(false);
    this.pinForm.reset({ pin: this.generarPin() });
    this.pinDrawerOpen.set(true);
  }

  cerrarFijarPin() {
    this.pinDrawerOpen.set(false);
    this.pinUser.set(null);
  }

  /** Genera un PIN de 6 dígitos NO trivial (Xaviel: sistema genera o admin teclea). */
  generarPin(): string {
    for (let i = 0; i < 50; i++) {
      const arr = new Uint32Array(6);
      crypto.getRandomValues(arr);
      const pin = Array.from(arr, (n) => (n % 10).toString()).join('');
      if (!this.esPinTrivial(pin)) return pin;
    }
    return '481973';
  }

  regenerarPin() {
    this.pinForm.setValue({ pin: this.generarPin() });
    this.pinError.set('');
  }

  /** Espejo cliente de la validación del servidor (BI5). */
  esPinTrivial(pin: string): boolean {
    if (!/^\d{6}$/.test(pin)) return true;
    if (/^(\d)\1{5}$/.test(pin)) return true;
    const comunes = new Set(['123456', '654321', '123123', '121212', '112233', '102030', '147258']);
    if (comunes.has(pin)) return true;
    let asc = true, desc = true;
    for (let i = 1; i < 6; i++) {
      const d = pin.charCodeAt(i) - pin.charCodeAt(i - 1);
      if (d !== 1) asc = false;
      if (d !== -1) desc = false;
    }
    return asc || desc;
  }

  async guardarPin() {
    const u = this.pinUser();
    if (!u) return;
    this.pinForm.markAllAsTouched();
    if (this.pinForm.invalid) return;
    const pin = this.pinForm.value.pin!;
    if (this.esPinTrivial(pin)) {
      this.pinError.set(this.i18n.t('Ese PIN es demasiado fácil de adivinar (repetido o secuencia). Elige otro o genera uno.'));
      return;
    }
    this.pinSaving.set(true);
    this.pinError.set('');
    try {
      await this.adminService.fijarPinUsuario(u.id, pin);
      this.pinResult.set(pin); // se muestra una sola vez
    } catch (e: unknown) {
      this.pinError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo fijar el PIN.'));
    } finally {
      this.pinSaving.set(false);
    }
  }

  async copiarPin() {
    const pin = this.pinResult();
    if (!pin) return;
    try {
      await navigator.clipboard.writeText(pin);
      this.pinCopied.set(true);
    } catch { /* clipboard no disponible */ }
  }

  // ── CC3 — Establecer contraseña (cuentas sin buzón: qa_/sintéticas/prueba) ──
  pwDrawerOpen = signal(false);
  pwUser = signal<UsuarioAdmin | null>(null);
  pwSaving = signal(false);
  pwError = signal('');
  pwResult = signal<string | null>(null); // contraseña generada, se muestra una sola vez
  pwCopied = signal(false);
  pwNote = signal('');
  pwForm = new FormGroup({
    password: new FormControl('', [Validators.required, Validators.minLength(10)]),
  });

  /** BI5/CC3 — ¿la cuenta NO recibe correo? (para deshabilitar "Restablecer contraseña"). */
  correoNoRecibe(u: UsuarioAdmin): boolean {
    return this.esSintetico(u) || (u.email?.toLowerCase().startsWith('qa_') ?? false) || !!u.es_prueba;
  }

  abrirEstablecerPassword(u: UsuarioAdmin) {
    this.closeMenu();
    this.pwUser.set(u);
    this.pwError.set('');
    this.pwResult.set(null);
    this.pwNote.set('');
    this.pwCopied.set(false);
    this.pwForm.reset({ password: '' });
    this.pwDrawerOpen.set(true);
  }

  cerrarEstablecerPassword() {
    this.pwDrawerOpen.set(false);
    this.pwUser.set(null);
  }

  /** Espejo cliente de la fuerza mínima del servidor: ≥10 caracteres con un número. */
  private passwordFuerte(pw: string): boolean {
    return typeof pw === 'string' && pw.length >= 10 && /[0-9]/.test(pw);
  }

  /** El admin teclea una contraseña. */
  async guardarPassword() {
    const u = this.pwUser();
    if (!u) return;
    this.pwForm.markAllAsTouched();
    const pw = this.pwForm.value.password ?? '';
    if (!this.passwordFuerte(pw)) {
      this.pwError.set(this.i18n.t('La contraseña debe tener al menos 10 caracteres e incluir un número.'));
      return;
    }
    this.pwSaving.set(true);
    this.pwError.set('');
    try {
      const res = await this.adminService.setPassword(u.id, { password: pw });
      this.pwNote.set(res.debeCambiar ? this.i18n.t('La cuenta deberá cambiarla al entrar.') : this.i18n.t('Contraseña actualizada.'));
      this.pwResult.set(null); // no se muestra la que tecleó el admin
      this.pwForm.reset({ password: '' });
    } catch (e: unknown) {
      this.pwError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo establecer la contraseña.'));
    } finally {
      this.pwSaving.set(false);
    }
  }

  /** El sistema genera la contraseña y la muestra una sola vez. */
  async generarPassword() {
    const u = this.pwUser();
    if (!u) return;
    this.pwSaving.set(true);
    this.pwError.set('');
    try {
      const res = await this.adminService.setPassword(u.id, { generate: true });
      this.pwResult.set(res.password ?? null);
      this.pwNote.set(res.debeCambiar ? this.i18n.t('La cuenta deberá cambiarla al entrar.') : this.i18n.t('Contraseña actualizada.'));
      this.pwCopied.set(false);
    } catch (e: unknown) {
      this.pwError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo generar la contraseña.'));
    } finally {
      this.pwSaving.set(false);
    }
  }

  async copiarPassword() {
    const pw = this.pwResult();
    if (!pw) return;
    try {
      await navigator.clipboard.writeText(pw);
      this.pwCopied.set(true);
    } catch { /* clipboard no disponible */ }
  }

  // ── Delete ───────────────────────────────────────────────
  deletingId = signal<string | null>(null);

  // ── P1 — menú de acciones "⋯" por fila (responsive) ──────
  // El menú es un popover position:fixed anclado a la posición del botón para no
  // recortarse dentro del contenedor con overflow del table-wrap.
  openMenuId = signal<string | null>(null);
  menuUser = signal<UsuarioAdmin | null>(null);
  menuPos = signal<{ top: number; right: number } | null>(null);

  openMenu(usuario: UsuarioAdmin, ev: MouseEvent) {
    if (this.openMenuId() === usuario.id) {
      this.closeMenu();
      return;
    }
    const rect = (ev.currentTarget as HTMLElement).getBoundingClientRect();
    this.menuPos.set({ top: rect.bottom + 4, right: Math.max(8, window.innerWidth - rect.right) });
    this.menuUser.set(usuario);
    this.openMenuId.set(usuario.id);
  }

  closeMenu() {
    this.openMenuId.set(null);
    this.menuUser.set(null);
    this.menuPos.set(null);
  }

  // ── Export a Excel (con seccionado por estado / rol) ─────
  private rolesDe(u: UsuarioAdmin): string[] {
    return (u.roles ?? []).map((ur) => ur.rol.nombre);
  }
  readonly exportCols: ExportColumn[] = [
    { key: 'nombre', label: 'Nombre', value: (r) => (r as UsuarioAdmin).nombre },
    { key: 'email', label: 'Email', value: (r) => (r as UsuarioAdmin).email },
    { key: 'estado', label: 'Estado', value: (r) => ((r as UsuarioAdmin).activo ? 'Activo' : 'Inactivo') },
    { key: 'roles', label: 'Roles', value: (r) => this.rolesDe(r as UsuarioAdmin).join(', ') },
    { key: 'acceso_conductor', label: 'Acceso conductor', value: (r) => ((r as UsuarioAdmin).conductores?.length ? 'Sí' : 'No') },
    { key: 'ult_web', label: 'Última actividad web', value: (r) => { const d = (r as UsuarioAdmin).ultima_actividad_web; return d ? formatFechaMedia(d) : ''; } },
    { key: 'ult_app', label: 'Última actividad app', value: (r) => { const d = (r as UsuarioAdmin).ultima_actividad_app; return d ? formatFechaMedia(d) : ''; } },
  ];
  readonly exportSecciones: ExportSection[] = [
    { key: 'estado', label: 'Estado', values: (r) => [(r as UsuarioAdmin).activo ? 'Activo' : 'Inactivo'] },
    { key: 'rol', label: 'Rol', values: (r) => this.rolesDe(r as UsuarioAdmin) },
  ];

  /** P1 — tooltip con los roles no mostrados (a partir del 3.º) en el chip "+N". */
  rolesRestantesTitle(usuario: UsuarioAdmin): string {
    return usuario.roles
      .slice(2)
      .map((ur) => ur.rol.nombre)
      .join(', ');
  }

  // ── Computed ─────────────────────────────────────────────
  /** CK9 — códigos de rol de un usuario. */
  private codigosDe(u: UsuarioAdmin): string[] {
    return (u.roles ?? []).map((ur) => ur.rol.codigo).filter(Boolean) as string[];
  }

  /** CK9 — opciones del filtro Rol: catálogo con conteo + "Sin rol". */
  rolOptions = computed<FilterOption[]>(() => {
    const conteo = new Map<string, number>();
    let sinRol = 0;
    for (const u of this.usuarios()) {
      const cods = this.codigosDe(u);
      if (!cods.length) sinRol++;
      for (const c of cods) conteo.set(c, (conteo.get(c) ?? 0) + 1);
    }
    const opts: FilterOption[] = this.roles()
      .filter((r) => (conteo.get(r.codigo) ?? 0) > 0)
      .map((r) => ({ value: r.codigo, label: `${r.nombre} (${conteo.get(r.codigo) ?? 0})` }))
      .sort((a, b) => a.label.localeCompare(b.label));
    if (sinRol > 0) opts.push({ value: this.SIN_ROL, label: `Sin rol (${sinRol})` });
    return opts;
  });

  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const status = this.selectedStatus();
    const roles = this.selectedRoles();
    const list = this.usuarios().filter((u) => {
      if (q && !u.nombre.toLowerCase().includes(q) && !(u.email ?? '').toLowerCase().includes(q) && !(u.cedula ?? '').includes(q)) {
        return false;
      }
      if (status === 'active' && !u.activo) return false;
      if (status === 'inactive' && u.activo) return false;
      if (this.soloSinCalendario() && !this.motivoCalendario(u)) return false;
      // CK9 — al menos uno de los roles elegidos (o "Sin rol").
      if (roles.length) {
        const cods = this.codigosDe(u);
        const quiereSinRol = roles.includes(this.SIN_ROL) && cods.length === 0;
        const match = cods.some((c) => roles.includes(c));
        if (!quiereSinRol && !match) return false;
      }
      return true;
    });
    // W12 — orden por columna (nombre / última actividad web / app).
    const key = this.sortKey();
    const dir = this.sortDir() === 'asc' ? 1 : -1;
    const val = (u: UsuarioAdmin): string | number => {
      if (key === 'nombre') return u.nombre.toLowerCase();
      const d = key === 'web' ? u.ultima_actividad_web : u.ultima_actividad_app;
      return d ? new Date(d).getTime() : 0; // sin actividad al final en asc
    };
    return [...list].sort((a, b) => {
      const va = val(a);
      const vb = val(b);
      if (va < vb) return -1 * dir;
      if (va > vb) return 1 * dir;
      return 0;
    });
  });

  setSort(key: SortKey) {
    if (this.sortKey() === key) {
      this.sortDir.update((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      this.sortKey.set(key);
      // La actividad más útil primero: fechas descendente por defecto.
      this.sortDir.set(key === 'nombre' ? 'asc' : 'desc');
    }
    this.page.set(1);
  }

  // ── W10 — detalle de usuario ─────────────────────────────
  // BV8 — materiales a cargo (si el usuario es responsable de obras con material recibido).
  cargoUsuario = signal<MaterialACargo[]>([]);
  cargandoCargo = signal(false);

  openDetail(usuario: UsuarioAdmin) {
    this.detailUser.set(usuario);
    this.detailOpen.set(true);
    this.cargoUsuario.set([]);
    this.cargandoCargo.set(true);
    this.solicitudesService.materialesACargo(usuario.id)
      .then((r) => this.cargoUsuario.set(r))
      .catch(() => { /* sin cargo o sin permiso: se omite */ })
      .finally(() => this.cargandoCargo.set(false));
  }
  closeDetail() {
    this.detailOpen.set(false);
    this.cargoUsuario.set([]);
  }

  /** Avatar público del usuario (bucket sgc-avatars) o null. */
  avatarUrlDe(usuario: UsuarioAdmin | null): string | null {
    if (!usuario?.avatar_path) return null;
    return this.supabase.client.storage.from('sgc-avatars').getPublicUrl(usuario.avatar_path).data
      .publicUrl;
  }

  /** Perfil de conductor vinculado (el primero si hay), o null. */
  conductorDe(usuario: UsuarioAdmin | null): { id: string; nombre: string } | null {
    return usuario?.conductores?.[0] ?? null;
  }

  irAConductor(id: string) {
    this.closeDetail();
    void this.router.navigate(['/flota/conductores', id]);
  }

  // ── CG8 — Hacer conductor (crear/vincular ficha de conductor desde el usuario) ──
  conductorDrawerOpen = signal(false);
  conductorUser = signal<UsuarioAdmin | null>(null);
  conductorSaving = signal(false);
  conductorError = signal('');

  abrirHacerConductor(usuario: UsuarioAdmin) {
    this.closeMenu();
    this.conductorUser.set(usuario);
    this.conductorError.set('');
    this.conductorDrawerOpen.set(true);
  }

  cerrarHacerConductor() {
    this.conductorDrawerOpen.set(false);
    this.conductorUser.set(null);
  }

  /** Crea (o reutiliza) la ficha de conductor, refresca la lista y navega al perfil. */
  async hacerConductor(rol: 'chofer_transportista' | 'chofer_privado') {
    const u = this.conductorUser();
    if (!u || this.conductorSaving()) return;
    this.conductorSaving.set(true);
    this.conductorError.set('');
    try {
      const res = await this.adminService.hacerConductor(u.id, rol);
      this.usuarios.set(await this.adminService.getAllUsuarios());
      this.conductorDrawerOpen.set(false);
      this.conductorUser.set(null);
      void this.router.navigate(['/flota/conductores', res.conductor_id]);
    } catch (e: unknown) {
      this.conductorError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo convertir en conductor.'));
    } finally {
      this.conductorSaving.set(false);
    }
  }

  /** AN4 — abre la página de Roles enfocada en los accesos efectivos de este usuario. */
  verAccesos(usuario: UsuarioAdmin) {
    this.closeDetail();
    void this.router.navigate(['/admin/roles'], { queryParams: { usuario: usuario.id } });
  }

  /** Texto relativo de actividad, con guion si nunca. */
  actividad(fecha: string | null | undefined): string {
    return fecha ? this.formatRelativa(fecha) : '—';
  }

  paginated = computed(() => {
    const start = (this.page() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  drawerTitle = computed(() => {
    const u = this.editingUser();
    return u ? this.i18n.t('Editar: {nombre}', { nombre: u.nombre }) : this.i18n.t('Editar usuario');
  });

  async ngOnInit() {
    // CK9 — restaurar el filtro de rol desde la URL (?rol=a,b) al entrar.
    const rol = this.route.snapshot.queryParamMap.get('rol');
    if (rol) this.selectedRoles.set(rol.split(',').map((s) => s.trim()).filter(Boolean));
    await this.loadAll();
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [usuarios, roles] = await Promise.all([
        this.adminService.getAllUsuarios(),
        this.adminService.getAllRoles(),
      ]);
      this.usuarios.set(usuarios);
      this.roles.set(roles);
      this.adminService.getCalendarioEstados().then(
        (m) => this.calendarioEstados.set(m),
        () => this.calendarioEstados.set(null),
      );
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('Error al cargar datos.'));
    } finally {
      this.loading.set(false);
    }
  }

  onSearch(value: string) {
    this.searchQuery.set(value);
    this.page.set(1);
  }

  onStatusChange(value: string) {
    this.selectedStatus.set(value as 'all' | 'active' | 'inactive');
    this.page.set(1);
  }

  /** CK9 — cambia el filtro de roles, reinicia el paginado y lo refleja en la URL. */
  onRolesChange(valores: string[]) {
    this.selectedRoles.set(valores);
    this.page.set(1);
    void this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { rol: valores.length ? valores.join(',') : null },
      queryParamsHandling: 'merge',
    });
  }

  /** CK9 — atajo: clic en un chip de rol de la tabla filtra por ese rol. */
  filtrarPorRol(codigo: string | null | undefined, ev?: Event) {
    ev?.stopPropagation();
    if (!codigo) return;
    this.onRolesChange([codigo]);
  }

  /** CK7 — tipo de chofer según el rol (privado vs flota), para el chip "Ya es conductor · {tipo}". */
  tipoConductorLabel(u: UsuarioAdmin): string {
    const cods = this.codigosDe(u);
    if (cods.includes('chofer_privado')) return this.i18n.t('privado');
    if (cods.includes('chofer_transportista')) return this.i18n.t('flota');
    return this.i18n.t('conductor');
  }

  // CO4 — permiso puntual "puede aprobar sus propias requisiciones" (independiente de roles).
  autoaprobarReq = signal(false);
  autoaprobarReqSaving = signal(false);

  openEdit(usuario: UsuarioAdmin) {
    this.editingUser.set(usuario);
    this.saveError.set('');
    this.form.reset({ nombre: usuario.nombre, activo: usuario.activo });
    this.selectedRolIds.set(usuario.roles?.map((ur) => ur.rol.id) ?? []);
    this.autoaprobarReq.set(false);
    this.supabase.client
      .from('usuario_permisos_extra')
      .select('activo')
      .eq('usuario_id', usuario.id)
      .eq('permiso', 'requisicion_autoaprobar')
      .maybeSingle()
      .then(({ data }) => this.autoaprobarReq.set(!!data?.activo));
    this.drawerOpen.set(true);
  }

  async toggleAutoaprobarReq() {
    const usuario = this.editingUser();
    if (!usuario || this.autoaprobarReqSaving()) return;
    this.autoaprobarReqSaving.set(true);
    const nuevo = !this.autoaprobarReq();
    try {
      const rpc = nuevo ? 'otorgar_permiso_extra' : 'revocar_permiso_extra';
      const params: Record<string, unknown> = { p_usuario_id: usuario.id, p_permiso: 'requisicion_autoaprobar' };
      if (nuevo) params['p_motivo'] = 'Otorgado desde Admin › Usuarios';
      const { error } = await this.supabase.client.rpc(rpc, params);
      if (error) throw new Error(error.message);
      this.autoaprobarReq.set(nuevo);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo cambiar el permiso.'));
    } finally {
      this.autoaprobarReqSaving.set(false);
    }
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  openCreate() {
    this.createError.set('');
    this.createTipo.set('invitacion');
    this.createRolIds.set([]);
    this.createResult.set(null);
    this.createForm.reset({ email: '', fullName: '', roleId: null });
    this.cedulaForm.reset({ nombre: '', cedula: '', tipo: 'capataz', pin: '' });
    this.createDrawerOpen.set(true);
  }

  closeCreateDrawer() {
    this.createDrawerOpen.set(false);
  }

  async onCreateSave() {
    if (this.creating()) return;

    // BH4 — acceso por cédula + PIN (personal de campo sin correo).
    if (this.createTipo() === 'cedula') {
      this.cedulaForm.markAllAsTouched();
      if (this.cedulaForm.invalid) return;
      this.creating.set(true);
      this.createError.set('');
      try {
        const v = this.cedulaForm.value;
        const res = await this.adminService.crearUsuarioCedula({
          tipo: v.tipo!, nombre: v.nombre!.trim(), cedula: v.cedula!.trim(), pin: v.pin!,
        });
        // El PIN es el password; se muestra una vez para entregárselo a la persona.
        this.createResult.set({ email: res.email, password: v.pin! });
        this.usuarios.set(await this.adminService.getAllUsuarios());
      } catch (e: unknown) {
        this.createError.set(e instanceof Error ? e.message : this.i18n.t('Error al crear el acceso por cédula.'));
      } finally {
        this.creating.set(false);
      }
      return;
    }

    // AZ7 — usuario de prueba (sin correo): reusa el flujo de "Usuarios de prueba".
    if (this.createTipo() === 'prueba') {
      const nombre = this.createForm.value.fullName?.trim();
      if (!nombre) { this.createForm.controls.fullName.markAsTouched(); return; }
      this.creating.set(true);
      this.createError.set('');
      try {
        const cred = await this.adminService.crearUsuarioTest(nombre, this.createRolIds());
        this.createResult.set({ email: cred.email, password: cred.password });
        this.usuarios.set(await this.adminService.getAllUsuarios());
      } catch (e: unknown) {
        this.createError.set(e instanceof Error ? e.message : this.i18n.t('Error al crear el usuario de prueba.'));
      } finally {
        this.creating.set(false);
      }
      return;
    }

    // Invitación por correo (flujo existente).
    this.createForm.markAllAsTouched();
    if (this.createForm.invalid) return;
    this.creating.set(true);
    this.createError.set('');
    try {
      await this.adminService.createUsuario({
        email: this.createForm.value.email!.trim(),
        fullName: this.createForm.value.fullName!.trim(),
        roleId: this.createForm.value.roleId ?? null,
      });
      const updated = await this.adminService.getAllUsuarios();
      this.usuarios.set(updated);
      this.createDrawerOpen.set(false);
    } catch (e: unknown) {
      this.createError.set(e instanceof Error ? e.message : this.i18n.t('Error al crear el usuario.'));
    } finally {
      this.creating.set(false);
    }
  }

  /** AZ7 — marca/desmarca un usuario como de prueba (con aviso de consecuencias). */
  async togglePrueba(usuario: UsuarioAdmin) {
    this.closeMenu();
    if (this.isSelf(usuario)) return;
    const marcar = !usuario.es_prueba;
    const msg = marcar
      ? this.i18n.t('¿Marcar a "{nombre}" como usuario de PRUEBA? Quedará fuera de KPIs, correos e incentivos, y oculto de los listados salvo el toggle de datos de prueba.', { nombre: usuario.nombre })
      : this.i18n.t('¿Quitar la marca de prueba a "{nombre}"? Volverá a contar como usuario real (KPIs, correos, incentivos).', { nombre: usuario.nombre });
    if (!confirm(msg)) return;
    this.marcandoId.set(usuario.id);
    try {
      await this.adminService.marcarUsuarioPrueba(usuario.id, marcar);
      this.usuarios.update((list) => list.map((u) => (u.id === usuario.id ? { ...u, es_prueba: marcar } : u)));
    } catch (e: unknown) {
      this.accionError.set(e instanceof Error ? e.message : this.i18n.t('No se pudo cambiar la marca de prueba.'));
    } finally {
      this.marcandoId.set(null);
    }
  }

  async resetPassword(usuario: UsuarioAdmin) {
    this.resettingId.set(usuario.id);
    this.resetMessage.set(null);
    try {
      const result = await this.adminService.resetPassword(usuario.id);
      this.resetMessage.set({
        userId: usuario.id,
        text: result.sent
          ? this.i18n.t('Correo de restablecimiento enviado.')
          : this.i18n.t('No se pudo enviar el correo. Enlace: {link}', { link: result.actionLink ?? '' }),
      });
    } catch (e: unknown) {
      this.resetMessage.set({
        userId: usuario.id,
        text: e instanceof Error ? e.message : this.i18n.t('Error al restablecer la contraseña.'),
      });
    } finally {
      this.resettingId.set(null);
    }
  }

  /** Resends the invitation link to a user who hasn't accepted yet. */
  async resendInvite(usuario: UsuarioAdmin) {
    this.resettingId.set(usuario.id);
    this.resetMessage.set(null);
    try {
      const result = await this.adminService.resendInvite(usuario.id);
      this.resetMessage.set({
        userId: usuario.id,
        text: result.sent
          ? this.i18n.t('Invitación reenviada por correo (válida 24 h).')
          : this.i18n.t('No se pudo enviar el correo. Enlace: {link}', { link: result.actionLink ?? '' }),
      });
    } catch (e: unknown) {
      this.resetMessage.set({
        userId: usuario.id,
        text: e instanceof Error ? e.message : this.i18n.t('Error al reenviar la invitación.'),
      });
    } finally {
      this.resettingId.set(null);
    }
  }

  /** Only actually removes the user if they have zero associated records anywhere — Postgres enforces this. */
  async deleteUsuario(usuario: UsuarioAdmin) {
    if (this.isSelf(usuario)) return;
    if (!confirm(this.i18n.t('¿Eliminar permanentemente a "{nombre}"? Esta acción no se puede deshacer.', { nombre: usuario.nombre }))) return;

    this.deletingId.set(usuario.id);
    this.accionError.set('');
    try {
      await this.adminService.deleteUsuario(usuario.id);
      this.usuarios.update((list) => list.filter((u) => u.id !== usuario.id));
    } catch (e: unknown) {
      this.accionError.set(e instanceof Error ? e.message : this.i18n.t('Error al eliminar el usuario.'));
    } finally {
      this.deletingId.set(null);
    }
  }

  get cf() {
    return this.createForm.controls;
  }

  isRolSelected(rolId: number): boolean {
    return this.selectedRolIds().includes(rolId);
  }

  toggleRol(rolId: number) {
    this.selectedRolIds.update((ids) =>
      ids.includes(rolId) ? ids.filter((id) => id !== rolId) : [...ids, rolId],
    );
  }

  isSelf(usuario: UsuarioAdmin): boolean {
    return usuario.id === this.userService.profile()?.id;
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    const usuario = this.editingUser();
    if (!usuario) return;

    if (this.isSelf(usuario)) {
      const keepsAdmin = this.roles()
        .filter((r) => this.selectedRolIds().includes(r.id))
        .some((r) => r.codigo === 'admin');
      if (!this.form.value.activo || !keepsAdmin) {
        this.saveError.set(this.i18n.t('No puedes desactivar tu propia cuenta ni quitarte el rol de administrador a ti mismo.'));
        return;
      }
    }

    this.saving.set(true);
    this.saveError.set('');

    try {
      const currentUserId = this.userService.profile()?.id ?? '';
      await this.adminService.updateUsuario(usuario.id, this.form.value.nombre!);
      if (this.form.value.activo !== usuario.activo) {
        // Routed through toggleActivo (not a direct field update) so a
        // deactivation here also bans the user at the Auth layer, same as
        // the row-level toggle.
        await this.adminService.toggleActivo(usuario.id, this.form.value.activo!);
      }
      await this.adminService.assignRoles(usuario.id, this.selectedRolIds(), currentUserId);

      // Reload to get updated roles
      const updated = await this.adminService.getAllUsuarios();
      this.usuarios.set(updated);
      this.drawerOpen.set(false);
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : this.i18n.t('Error al guardar.'));
    } finally {
      this.saving.set(false);
    }
  }

  async toggleActivo(usuario: UsuarioAdmin) {
    if (this.isSelf(usuario)) return;

    const next = !usuario.activo;
    this.usuarios.update((list) =>
      list.map((u) => (u.id === usuario.id ? { ...u, activo: next } : u)),
    );
    try {
      await this.adminService.toggleActivo(usuario.id, next);
    } catch {
      this.usuarios.update((list) =>
        list.map((u) => (u.id === usuario.id ? { ...u, activo: !next } : u)),
      );
    }
  }

  getUserRolesLabel(usuario: UsuarioAdmin): string {
    return usuario.roles?.map((ur) => ur.rol.nombre).join(', ') || '—';
  }

  get f() {
    return this.form.controls;
  }
}
