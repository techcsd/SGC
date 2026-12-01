import { Injectable, inject, signal, computed } from '@angular/core';
import { SupabaseService } from './supabase.service';
import { comprimirImagen } from '../../../shared/utils/comprimir-imagen.util';
import { Usuario } from '../../../shared/models/usuario.model';
import { I18nService } from '../../../shared/i18n/i18n.service';

const PROFILE_MAX_AGE_MS = 5 * 60 * 1000;

@Injectable({ providedIn: 'root' })
export class UserService {
  private supabase = inject(SupabaseService);
  private i18n = inject(I18nService);

  private _profile = signal<Usuario | null>(null);
  profile = this._profile.asReadonly();
  private loadedAt: number | null = null;

  // CO4 — permiso puntual (no por rol): el autor puede aprobar/rechazar su
  // propia requisición. Espejo de `sgc.puede_autoaprobar_requisicion()`.
  private _puedeAutoaprobarReq = signal(false);
  puedeAutoaprobarRequisicion = this._puedeAutoaprobarReq.asReadonly();

  /** Flat list of role codes the current user has, e.g. ['admin', 'logistica'] */
  roles = computed(() => this._profile()?.roles?.map((ur) => ur.rol.codigo) ?? []);

  /** All module keys the user can access, derived from their roles */
  modulos = computed(() => {
    const all = this._profile()?.roles?.flatMap((ur) => ur.rol.modulos) ?? [];
    return [...new Set(all)];
  });

  hasRole(codigo: string): boolean {
    return this.roles().includes(codigo);
  }

  /**
   * P6 — roles "elevados" de flota: pueden ver vehículos desactivados y
   * activarlos/desactivarlos (además de gestionar la flota). Debe coincidir con
   * la función SQL `sgc.es_flota_elevado()` (fuente de verdad en RLS).
   */
  esFlotaElevado = computed(() =>
    // AS5 — + logistica (Raykler/Misael): logística de transporte necesita
    // seguimiento, rutas, conductores, conduces, combustible y mantenimientos.
    ['admin', 'direccion', 'gerencia', 'jefe_flota', 'logistica'].some((r) => this.roles().includes(r)),
  );

  /**
   * ED F9 — roles elevados de inventario. Espejo de `sgc.es_inventario_elevado()` (fuente de verdad en RLS):
   * admin, dirección, gerencia, logística, guarda-almacén, coordinador de compras, y jefe de flota solo si su rol
   * incluye el módulo inventario.
   */
  esInventarioElevado = computed(() => {
    const roles = this._profile()?.roles ?? [];
    return roles.some((ur) => {
      const c = ur.rol.codigo;
      return ['admin', 'direccion', 'gerencia', 'logistica', 'guarda_almacen', 'coord_compras'].includes(c)
        || (c === 'jefe_flota' && (ur.rol.modulos ?? []).includes('inventario'));
    });
  });

  /**
   * DO-03 — ¿es referente de movimiento (puede crear rutas y asignar un apoyo
   * de transporte)? Espejo exacto de `sgc.es_referente_movimiento()` — fuente
   * única para que Solicitudes de movimiento y Apoyo de transporte no diverjan.
   */
  esReferenteMovimiento = computed(() =>
    ['admin', 'direccion', 'gerencia', 'jefe_flota', 'logistica', 'coord_compras', 'guarda_almacen']
      .some((r) => this.roles().includes(r)),
  );

  hasModulo(modulo: string): boolean {
    return this.modulos().includes(modulo);
  }

  /**
   * AY4c — ¿puede GESTIONAR proyectos (crear/editar/borrar la obra)? Tener el módulo
   * `proyectos` por un rol que NO sea `ingeniero_oficina` (oficina lo lleva SOLO para
   * VER todas las obras + costos/presupuesto — cubicaciones — y es solo-lectura sobre
   * la ficha). Espejo de `sgc.puede_gestionar_proyectos()` (la RLS lo fuerza igual).
   */
  puedeGestionarProyectos = computed(
    () =>
      this.hasRole('admin') ||
      (this._profile()?.roles ?? []).some(
        (ur) => ur.rol.codigo !== 'ingeniero_oficina' && (ur.rol.modulos ?? []).includes('proyectos'),
      ),
  );

  /**
   * AG12 — permisos granulares por submódulo. Mapa "modulo.submodulo" → mejor
   * nivel entre todos los roles del usuario. Fuente única en el front (espejo de
   * `sgc.nivel_submodulo`). El checkbox del módulo padre implica 'operar' en todos
   * sus submódulos (compat), de ahí que `nivelSubmodulo` consulte también modulos().
   */
  private permisosMerged = computed<Record<string, 'ver' | 'operar'>>(() => {
    const acc: Record<string, 'ver' | 'operar'> = {};
    for (const ur of this._profile()?.roles ?? []) {
      const p = ur.rol.permisos ?? {};
      for (const [k, v] of Object.entries(p)) {
        if (v === 'operar' || (v === 'ver' && acc[k] !== 'operar')) acc[k] = v;
      }
    }
    return acc;
  });

  /**
   * ED9 — submódulos RRHH SENSIBLES: el servidor los gatea con `sgc.puede_rrhh_sensible` SIN bypass de admin ni de
   * módulo padre. Espejo exacto para que el menú/ruta no muestren una pantalla que la RLS va a rechazar (42501).
   */
  static readonly RRHH_SENSIBLES = ['rrhh.contratos', 'rrhh.nomina', 'rrhh.evaluaciones', 'rrhh.disciplina', 'rrhh.beneficios'];
  private nivelRrhhSensible(key: string): 'operar' | 'ver' | null {
    const roles = ['rrhh', 'gerencia', 'direccion'];
    if (roles.some((r) => this.hasRole(r))) return 'operar';
    const p = this.permisosMerged()[key];
    return p === 'operar' || p === 'ver' ? p : null;
  }
  puedeRrhhSensible(key: string): boolean {
    return this.nivelRrhhSensible(key) !== null;
  }

  /** Nivel efectivo de un submódulo: 'operar' | 'ver' | null. */
  nivelSubmodulo(key: string): 'operar' | 'ver' | null {
    if (UserService.RRHH_SENSIBLES.includes(key)) return this.nivelRrhhSensible(key);
    if (this.hasRole('admin')) return 'operar';
    const modulo = key.split('.')[0];
    if (this.hasModulo(modulo)) return 'operar'; // compat: módulo padre = operar
    return this.permisosMerged()[key] ?? null;
  }
  /**
   * ED — nivel EXPLÍCITO (sin el atajo "módulo padre = operar"): espejo de
   * `sgc.submodulo_nivel_explicito`. El veto de personal se decide rol por rol.
   */
  nivelSubmoduloExplicito(key: string): 'operar' | 'ver' | null {
    if (this.hasRole('admin')) return 'operar';
    return this.permisosMerged()[key] ?? null;
  }
  /** ED — ¿puede vetar / levantar vetos? (admin o proyectos.vetos = operar). */
  puedeVetar = computed(() => this.nivelSubmoduloExplicito('proyectos.vetos') === 'operar');
  puedeVerSubmodulo(key: string): boolean {
    return this.nivelSubmodulo(key) !== null;
  }
  puedeOperarSubmodulo(key: string): boolean {
    return this.nivelSubmodulo(key) === 'operar';
  }

  /**
   * DA-06 — gate de las claves de equipos: a propósito SIN el atajo de
   * "módulo padre = operar" que sí tiene `nivelSubmodulo` (un rol con el
   * módulo `tecnologia` completo NO debe ver claves de equipos solo por eso —
   * es un permiso granular aparte, que nadie recibe por defecto). Espejo de
   * `sgc.puede_ver_claves_equipos()`.
   */
  puedeVerClavesEquipos = computed(() => {
    if (this.hasRole('admin')) return true;
    const nivel = this.permisosMerged()['tecnologia.claves_equipos'];
    return nivel === 'ver' || nivel === 'operar';
  });

  /**
   * Y11 / AC2 — acceso a las secciones RESTRINGIDAS de "Tecnología" de plataforma
   * (versiones de la app, reportes de errores, monitoreo de infraestructura).
   * Reservado a `admin`, `tecnologia`, `gerencia` y `direccion`. Debe coincidir
   * con la función SQL `sgc.es_tecnologia()` (fuente de verdad en RLS).
   */
  esTecnologia = computed(
    () =>
      this.hasRole('admin') ||
      this.hasRole('tecnologia') ||
      this.hasRole('gerencia') ||
      this.hasRole('direccion') ||
      // BX1 — el rol Developer tiene el módulo `tecnologia` (dev notes, errores,
      // versiones, importar, matriz). Espejo de la SQL `es_tecnologia()` (por módulo).
      this.hasRole('desarrollador') ||
      this.hasModulo('tecnologia'),
  );

  /**
   * BR/BX1 — desarrollador/programador: admin + rol Tecnología + Encargado de
   * Tecnología + rol Developer (`desarrollador`). Más estrecho que `esTecnologia`
   * (excluye gerencia/dirección). Dev notes, detalle técnico de errores (regla 16),
   * cinta DEV. Debe coincidir con `sgc.es_desarrollador()` / `es_rol_desarrollador()`.
   */
  esDesarrollador = computed(
    () =>
      this.hasRole('admin') ||
      this.hasRole('tecnologia') ||
      this.hasRole('encargado_tecnologia') ||
      this.hasRole('desarrollador'),
  );

  /**
   * AC2 — persona "chofer": el usuario de experiencia reducida que entra por
   * cédula + PIN (rol `chofer_transportista` o `chofer_privado`). El módulo
   * Tecnología es visible para todos EXCEPTO este perfil. Debe coincidir con
   * `sgc.es_chofer()`. Un usuario elevado (admin/tecnología) que además fuera
   * chofer SÍ ve Tecnología, de ahí el `&& !esTecnologia()` en los gates.
   */
  esChofer = computed(() => this.hasRole('chofer_transportista') || this.hasRole('chofer_privado'));

  /**
   * CG6 — distinción dentro de "chofer": el chofer de FLOTA (transportista) hace conduces,
   * rutas de entrega de la empresa, entra a incentivo/desempeño. El chofer PRIVADO (personal
   * de gerencia) usa la app para SU vehículo (combustible, inspección, mantenimiento) pero
   * NO ve conduces, despachos, rutas, incentivo ni desempeño. Ambos comparten la piel de app
   * (esChofer) pero la experiencia operativa difiere.
   */
  esChoferFlota = computed(() => this.hasRole('chofer_transportista'));
  esChoferPrivado = computed(() => this.hasRole('chofer_privado'));

  /**
   * AS7 — quién ve TODAS las requisiciones (bandeja global), no solo las propias.
   * Espejo exacto de la función SQL `sgc.puede_ver_todas_requisiciones()` (fuente
   * de verdad en la RLS de `solicitudes_material`): admin, módulo inventario, o los
   * roles de proyecto. El ingeniero de campo NO entra aquí (ve solo las suyas en
   * "Mis requisiciones"); el chofer, ninguna.
   */
  puedeVerTodasRequisiciones = computed(
    () =>
      this.hasRole('admin') ||
      this.hasModulo('inventario') ||
      ['gerente_produccion', 'gerente_proyectos', 'jefe_ingenieros'].some((r) =>
        this.roles().includes(r),
      ),
  );

  /**
   * Quién puede ver el cuadre de materiales + señales antifraude (límites por
   * fase, consumo). Regla dura: los roles de obra/campo NUNCA lo ven. Se limita a
   * roles financieros/dirección aunque tengan el módulo `proyectos`.
   */
  verCuadre = computed(() => {
    const m = this.modulos();
    return m.includes('compras') || m.includes('direccion') || m.includes('admin');
  });

  /** Public avatar URL for the current user, or null if none uploaded. */
  avatarUrl = computed(() => {
    const path = this._profile()?.avatar_path;
    if (!path) return null;
    return this.supabase.client.storage.from('sgc-avatars').getPublicUrl(path).data.publicUrl;
  });

  async loadProfile(userId: string): Promise<void> {
    const { data, error } = await this.supabase.client
      .from('usuarios')
      .select('*, roles:usuarios_roles!usuario_id(rol:roles(codigo, nombre, modulos, permisos))')
      .eq('id', userId)
      .single();

    if (error) {
      console.error('UserService.loadProfile error:', error.message);
      this._profile.set(null);
      return;
    }

    this._profile.set(data as Usuario);
    this.loadedAt = Date.now();
    // BS4 — el idioma del servidor (usuarios.idioma) sigue al usuario entre
    // dispositivos y a la app: adoptarlo sin re-escribir el servidor.
    void this.i18n.adoptFromServer((data as { idioma?: string | null }).idioma);

    // CO4 — best-effort; si el RPC no existe aún (entorno viejo) no rompe el login.
    this.supabase.client.rpc('puede_autoaprobar_requisicion').then(
      ({ data: auto }) => this._puedeAutoaprobarReq.set(!!auto),
      () => this._puedeAutoaprobarReq.set(false),
    );
  }

  /** Reloads the profile if missing or older than PROFILE_MAX_AGE_MS, so a role/activo change made elsewhere takes effect without forcing a manual logout. */
  async ensureFreshProfile(userId: string): Promise<void> {
    const stale = this.loadedAt === null || Date.now() - this.loadedAt > PROFILE_MAX_AGE_MS;
    if (!this._profile() || stale) {
      await this.loadProfile(userId);
    }
  }

  /**
   * DL-33 — al volver a la pestaña (focus/visibilitychange) con el perfil más
   * viejo que `minMs`, recarga roles/módulos sin esperar los 5 min de
   * `ensureFreshProfile` (eso sigue gateando el guard de navegación). Así un
   * cambio de rol hecho en Administración se nota sin cerrar sesión.
   */
  async refreshIfStale(minMs = 60_000): Promise<void> {
    const userId = this._profile()?.id;
    if (!userId) return;
    const stale = this.loadedAt === null || Date.now() - this.loadedAt > minMs;
    if (stale) await this.loadProfile(userId);
  }

  clearProfile(): void {
    this._profile.set(null);
    this.loadedAt = null;
    this._puedeAutoaprobarReq.set(false);
  }

  /** Uploads a new avatar for the current user and refreshes the profile.
   *  Name/email are NOT touched here — those stay admin-managed. */
  async uploadAvatar(file: File): Promise<void> {
    file = await comprimirImagen(file, 'avatar');
    const userId = this._profile()?.id;
    if (!userId) throw new Error('Sesión inválida.');

    const ext = (file.name.split('.').pop() || 'png').toLowerCase();
    // Random filename → never collides, so a plain insert (no upsert) is correct.
    // Upsert would take the INSERT-ON-CONFLICT path, which the storage RLS
    // rejects ("new row violates row-level security policy").
    const path = `${userId}/${crypto.randomUUID()}.${ext}`;
    const { error: upErr } = await this.supabase.client.storage
      .from('sgc-avatars')
      .upload(path, file);
    if (upErr) throw new Error(upErr.message);

    const { error: rpcErr } = await this.supabase.client.rpc('actualizar_mi_avatar', { p_path: path });
    if (rpcErr) throw new Error(rpcErr.message);

    await this.loadProfile(userId);
  }
}
