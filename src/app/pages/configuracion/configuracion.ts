import {
  Component,
  ChangeDetectionStrategy,
  inject,
  signal,
  computed,
  OnInit,
} from '@angular/core';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { Icon } from '../../../shared/ui/icon/icon';
import { IconName } from '../../../shared/ui/icon/icons';
import { LanguageSelector } from '../../../shared/ui/language-selector/language-selector';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { Perfil } from '../perfil/perfil';
import { TuIngresoEnlace } from '../rrhh/ingreso/tu-ingreso-enlace';
import { AjustesNotificaciones } from '../ajustes-notificaciones/ajustes-notificaciones';
import { UserService } from '../../core/services/user.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { PreferenciasService } from '../../../shared/services/preferencias.service';
import { DashboardSeccionesService } from '../../../shared/services/dashboard-secciones.service';
import { SECCIONES_DASHBOARD, SeccionDashboardId } from '../../../shared/utils/dashboard-secciones.util';
import { PrivacidadService } from '../../../shared/services/privacidad.service';
import { ThemeService, TemaPreferencia } from '../../../shared/services/theme.service';
import { ToastService } from '../../../shared/services/toast.service';
import { aplicarDensidad, aplicarTamanoLetra, guardarMovimientoReducido, leerMovimientoReducido, leerLogoAlRefrescar, guardarLogoAlRefrescar, Densidad, TamanoLetra } from '../../../shared/utils/apariencia.util';
import { MODULOS_DISPONIBLES } from '../../../shared/services/roles.service';
import { APP_VERSION } from '../../../environments/version';
import { edgeErrorMessage } from '../../../shared/utils/edge.util';
import { dispositivoLabel } from '../../../shared/utils/dispositivo-label.util';
import { formatFechaRelativa, formatFechaMedia } from '../../../shared/utils/fecha.util';

/** CS4 — fila de `sgc.mis_sesiones()`. */
export interface MiSesion {
  id: string;
  created_at: string;
  ultima_actividad: string;
  user_agent: string | null;
  ip_parcial: string | null;
  es_actual: boolean;
  cliente: string | null;
}

type Seccion =
  | 'cuenta' | 'idioma' | 'apariencia' | 'notificaciones'
  | 'inicio' | 'sesion' | 'privacidad' | 'acerca';

interface OpcionInicio { route: string; label: string; modulo?: string; }

/**
 * BS3 — módulo "Configuración" (web, general para todos, sin gate de módulo).
 * Espejo del ⚙ Perfil de la app: una sola pantalla con navegación lateral por
 * secciones. Reúne lo disperso (perfil, notificaciones, tema, idioma) + nuevo
 * (sesión/dispositivos, privacidad, acerca). Todo cableado con `t()` (BS4).
 */
@Component({
  selector: 'app-configuracion',
  imports: [RouterLink, Icon, LanguageSelector, TranslatePipe, Perfil, AjustesNotificaciones, TuIngresoEnlace],
  templateUrl: './configuracion.html',
  styleUrl: './configuracion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Configuracion implements OnInit {
  private route = inject(ActivatedRoute);
  private users = inject(UserService);
  private supabase = inject(SupabaseService);
  private prefsService = inject(PreferenciasService);
  dashSecciones = inject(DashboardSeccionesService);
  readonly seccionesDashboard = SECCIONES_DASHBOARD;
  private privacidad = inject(PrivacidadService);
  private theme = inject(ThemeService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  seccion = signal<Seccion>('cuenta');
  prefs = this.prefsService.prefs;
  temaPref = this.theme.preferencia;
  esChofer = this.users.esChofer;
  esTecnologia = this.users.esTecnologia;
  appVersion = APP_VERSION;

  cerrandoSesiones = signal(false);

  // CS4 — lista real de sesiones (antes solo existía el botón de cerrar-en-otros).
  sesiones = signal<MiSesion[]>([]);
  cargandoSesiones = signal(false);
  errorSesiones = signal('');
  cerrandoSesionId = signal<string | null>(null);
  private sesionesCargadas = false;
  dispositivoLabel = dispositivoLabel;
  formatRelativa = formatFechaRelativa;
  formatMedia = formatFechaMedia;

  // CI10 — consentimiento de IA. CI4 — solicitud de eliminación de cuenta.
  consentIA = signal<boolean>(false);
  guardandoConsent = signal(false);
  confirmandoEliminacion = signal(false);
  solicitandoEliminacion = signal(false);
  eliminacionEnviada = signal(false);
  motivoEliminacion = signal('');

  /** Secciones de la navegación lateral. Privacidad disponible para todos (CI). */
  secciones = computed<{ id: Seccion; label: string; icon: IconName }[]>(() => {
    const base: { id: Seccion; label: string; icon: IconName }[] = [
      { id: 'cuenta', label: 'Cuenta', icon: 'user' },
      { id: 'idioma', label: 'Idioma', icon: 'globe' },
      { id: 'apariencia', label: 'Apariencia', icon: 'sun' },
      { id: 'notificaciones', label: 'Notificaciones', icon: 'bell' },
      { id: 'inicio', label: 'Inicio', icon: 'home' },
      { id: 'sesion', label: 'Sesión y dispositivos', icon: 'log-out' },
      { id: 'privacidad', label: 'Privacidad', icon: 'map-pin' },
    ];
    base.push({ id: 'acerca', label: 'Acerca de', icon: 'info' });
    return base;
  });

  temas: { value: TemaPreferencia; label: string; icon: IconName }[] = [
    { value: 'claro', label: 'Claro', icon: 'sun' },
    { value: 'oscuro', label: 'Oscuro', icon: 'moon' },
    { value: 'sistema', label: 'Automático (sistema)', icon: 'monitor' },
  ];
  densidades: { value: Densidad; label: string }[] = [
    { value: 'compacta', label: 'Compacta' },
    { value: 'normal', label: 'Normal' },
    { value: 'comoda', label: 'Cómoda' },
  ];
  tamanos: { value: TamanoLetra; label: string }[] = [
    { value: 'pequena', label: 'Pequeña' },
    { value: 'normal', label: 'Normal' },
    { value: 'grande', label: 'Grande' },
  ];

  /** Opciones de "módulo de inicio": Panel + los módulos que el usuario tiene. */
  opcionesInicio = computed<OpcionInicio[]>(() => {
    const labelDe = (k: string) => MODULOS_DISPONIBLES.find((m) => m.key === k)?.label ?? k;
    const candidatos: OpcionInicio[] = [
      { route: '/dashboard', label: 'Panel principal' },
      { route: '/inventario/articulos', label: labelDe('inventario'), modulo: 'inventario' },
      { route: '/compras', label: labelDe('compras'), modulo: 'compras' },
      { route: '/flota/vehiculos', label: labelDe('flota'), modulo: 'flota' },
      { route: '/proyectos', label: labelDe('proyectos'), modulo: 'proyectos' },
      { route: '/rrhh', label: labelDe('rrhh'), modulo: 'rrhh' },
      { route: '/bitacora', label: labelDe('bitacora'), modulo: 'bitacora' },
      { route: '/documentos', label: labelDe('documentos'), modulo: 'documentos' },
      { route: '/direccion', label: labelDe('direccion'), modulo: 'direccion' },
      { route: '/solicitudes-movimiento', label: labelDe('ingenieria'), modulo: 'ingenieria' },
      { route: '/tareas', label: labelDe('tareas'), modulo: 'tareas' },
    ];
    return candidatos.filter((o) => !o.modulo || this.users.hasModulo(o.modulo));
  });

  async ngOnInit() {
    // Sección inicial por fragmento (#cuenta, #idioma, …) desde los deep-links.
    const frag = this.route.snapshot.fragment as Seccion | null;
    if (frag && this.secciones().some((s) => s.id === frag)) {
      this.seccion.set(frag);
      if (frag === 'sesion') void this.cargarSesiones();
    }
    try {
      await this.prefsService.cargar();
    } catch {
      /* best-effort: la UI usa defaults */
    }
    // CI10 — estado del consentimiento de IA.
    try {
      this.consentIA.set(await this.privacidad.miConsentimiento('ia'));
    } catch {
      /* best-effort */
    }
  }

  /** CI10 — otorga/revoca el consentimiento de IA. */
  async toggleConsentIA(otorgar: boolean) {
    this.guardandoConsent.set(true);
    try {
      await this.privacidad.setConsentimiento('ia', otorgar);
      this.consentIA.set(otorgar);
      this.toast.success(this.i18n.t('Guardado'), otorgar ? 'Activaste las funciones de IA.' : 'Desactivaste las funciones de IA.');
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    } finally {
      this.guardandoConsent.set(false);
    }
  }

  /** CI4 — envía la solicitud de eliminación de cuenta. */
  async solicitarEliminacion() {
    this.solicitandoEliminacion.set(true);
    try {
      await this.privacidad.solicitarEliminacion(this.motivoEliminacion().trim());
      this.eliminacionEnviada.set(true);
      this.confirmandoEliminacion.set(false);
      this.toast.success(this.i18n.t('Solicitud enviada'), this.i18n.t('La procesaremos en un máximo de 30 días.'));
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo enviar la solicitud');
    } finally {
      this.solicitandoEliminacion.set(false);
    }
  }

  ir(id: Seccion) {
    this.seccion.set(id);
    if (id === 'sesion' && !this.sesionesCargadas) void this.cargarSesiones();
  }

  /** CS4 — carga perezosa (solo al entrar a la sección) de las sesiones reales. */
  async cargarSesiones() {
    this.cargandoSesiones.set(true);
    this.errorSesiones.set('');
    try {
      const { data, error } = await this.supabase.client.schema('sgc').rpc('mis_sesiones');
      if (error) throw new Error(await edgeErrorMessage(error));
      this.sesiones.set((data as MiSesion[]) ?? []);
      this.sesionesCargadas = true;
    } catch (e) {
      this.errorSesiones.set(e instanceof Error ? e.message : 'No se pudieron cargar tus sesiones.');
    } finally {
      this.cargandoSesiones.set(false);
    }
  }

  /** CS4 — cierra UNA sesión (no la actual; el servidor también lo bloquea). */
  async cerrarUnaSesion(s: MiSesion) {
    if (s.es_actual || this.cerrandoSesionId()) return;
    if (!confirm(this.i18n.t('¿Cerrar la sesión en "{dispositivo}"?', { dispositivo: this.dispositivoLabel(s.user_agent) }))) return;
    this.cerrandoSesionId.set(s.id);
    try {
      const { error } = await this.supabase.client.schema('sgc').rpc('cerrar_mi_sesion', { p_id: s.id });
      if (error) throw new Error(await edgeErrorMessage(error));
      this.sesiones.update((list) => list.filter((x) => x.id !== s.id));
      this.toast.success(this.i18n.t('Sesión cerrada'));
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo cerrar esa sesión');
    } finally {
      this.cerrandoSesionId.set(null);
    }
  }

  async setTema(pref: TemaPreferencia) {
    await this.theme.aplicarPreferencia(pref);
  }

  async setDensidad(d: Densidad) {
    aplicarDensidad(d);
    try {
      await this.prefsService.set('densidad', d);
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    }
  }

  async setTamano(t: TamanoLetra) {
    aplicarTamanoLetra(t);
    try {
      await this.prefsService.set('tamano_letra', t);
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    }
  }

  // CJ1 — preferencia de movimiento (por dispositivo; localStorage).
  movimientoReducido = signal(leerMovimientoReducido());
  setMovimientoReducido(reducido: boolean) {
    guardarMovimientoReducido(reducido);
    this.movimientoReducido.set(reducido);
  }

  // CN — "Mostrar el logo al refrescar" (por dispositivo; localStorage; por defecto sí).
  logoAlRefrescar = signal(leerLogoAlRefrescar());
  setLogoAlRefrescar(mostrar: boolean) {
    guardarLogoAlRefrescar(mostrar);
    this.logoAlRefrescar.set(mostrar);
  }

  // DG — Compa flotante (burbuja → ventana, server-side: sigue a la persona entre dispositivos).
  async setCompaFlotante(activo: boolean) {
    try {
      await this.prefsService.set('compa_flotante', String(activo));
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    }
  }

  /** EC5 — animación junto al título de cada pantalla (server-side: sigue a la persona entre dispositivos). */
  async setAnimacionesCabecera(activo: boolean) {
    try {
      await this.prefsService.set('animaciones_cabecera', String(activo));
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    }
  }

  /** EC2 — mostrar/ocultar una sección del Dashboard (mismo estado que el botón «Ocultar» de cada sección). */
  setSeccionDashboard(id: SeccionDashboardId, visible: boolean) {
    void (visible ? this.dashSecciones.mostrar(id) : this.dashSecciones.ocultar(id));
  }

  async setCompaFlotanteRecordarPosicion(activo: boolean) {
    try {
      await this.prefsService.set('compa_flotante_recordar_posicion', String(activo));
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    }
  }

  async setModuloInicio(route: string) {
    try {
      await this.prefsService.set('modulo_inicio', route);
      this.toast.success(this.i18n.t('Guardado'), this.i18n.t('Al iniciar sesión abrirás aquí.'));
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo guardar');
    }
  }

  /** BS3 — cierra la sesión en TODOS los otros dispositivos (edge auth-signout-others). */
  async cerrarOtrasSesiones() {
    this.cerrandoSesiones.set(true);
    try {
      const { error } = await this.supabase.client.functions.invoke('auth-signout-others', {
        body: {},
      });
      if (error) throw new Error(await edgeErrorMessage(error));
      this.toast.success(this.i18n.t('Listo'), this.i18n.t('Cerramos tu sesión en los demás dispositivos.'));
      this.sesiones.update((list) => list.filter((x) => x.es_actual)); // CS4 — refleja el cierre sin refetch
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo cerrar la sesión en otros dispositivos');
    } finally {
      this.cerrandoSesiones.set(false);
    }
  }
}
