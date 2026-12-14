import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import QRCode from 'qrcode';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import {
  WhatsappCompaService,
  WhatsappAutorizado,
  WhatsappMensaje,
  WhatsappMensajeEstado,
  WhatsappEstadoEdge,
  WhatsappEstadoResumen,
  normalizarTelefonoWhatsapp,
} from '../../../../shared/services/whatsapp-compa.service';
import {
  WaGruposService,
  WaGrupo,
  WaGrupoModo,
  WaMensajeGrupo,
  WaMensajeBusqueda,
  WaMensajeTipo,
  WaHallazgo,
  WaHallazgoV2,
  WaHallazgoTipo,
  WaHallazgoEstado,
  WaSeguimiento,
  WaResumen,
  WaListenerEstado,
  WaEvento,
  WaUsoIaDia,
  WaConfig,
} from '../../../../shared/services/wa-grupos.service';
import { Paginador } from '../../../../shared/components/paginador/paginador';
import { EnviosAutomaticosService, EnvioAutomatico } from '../../../../shared/services/envios-automaticos.service';
import { ProyectosService } from '../../../../shared/services/proyectos.service';
import { Proyecto } from '../../../../shared/models/proyecto.model';
import { parsearChatWhatsapp, WaChatImportResultado } from '../../../../shared/utils/wa-chat-import.util';
import { resaltarFragmentoHtml } from '../../../../shared/utils/wa-fragmento.util';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { Icon } from '../../../../shared/ui/icon/icon';
import { IconName } from '../../../../shared/ui/icon/icons';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { ConfirmDialog } from '../../../../shared/components/confirm-dialog/confirm-dialog';
import { UserPicker, UserPickerSelection } from '../../../../shared/ui/user-picker/user-picker';
import { FilterSelect, FilterOption } from '../../../../shared/ui/filter-select/filter-select';
import { DateRangeFilter, RangoFecha } from '../../../../shared/ui/date-range-filter/date-range-filter';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { FileUpload } from '../../../../shared/ui/file-upload/file-upload';
import { BarChart, BarDatum } from '../../../../shared/ui/bar-chart/bar-chart';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import {
  formatFechaHoraDisplay,
  formatFechaRelativa,
  formatFechaDisplay,
  todayIso,
  daysAgoIso,
} from '../../../../shared/utils/fecha.util';

// DL6 (F6.6) — orden por uso: Hallazgos · Resúmenes · Grupos · Archivo · Actividad · Estado · Autorizados.
type Tab = 'hallazgos' | 'resumenes' | 'grupos' | 'archivo' | 'actividad' | 'estado' | 'autorizados';

/** DB2 — etiquetas/explicaciones de los 3 modos de un grupo (AT11/BS2: nunca un
 *  valor crudo sin traducir al humano que lo va a tocar). */
const MODO_LABEL: Record<WaGrupoModo, string> = { memoria: 'Memoria', consulta: 'Consulta', ignorar: 'Ignorar' };
const MODO_EXPLICACION: Record<WaGrupoModo, string> = {
  memoria: 'Se guarda el mensaje y la IA extrae hallazgos automáticamente (acuerdos, pedidos, montos…).',
  consulta: 'Además de guardar, el grupo puede preguntarle a Compa — responde SOLO con el archivo de ESE grupo.',
  ignorar: 'No se guarda nada de este grupo (defensa extra, además del filtro del listener).',
};

const HALLAZGO_TIPO_LABEL: Record<WaHallazgoTipo, string> = {
  acuerdo: 'Acuerdo',
  tarea: 'Tarea',
  pedido_material: 'Pedido de material',
  incidente: 'Incidente',
  decision: 'Decisión',
  monto: 'Monto',
  fecha_limite: 'Fecha límite',
  cambio_de_plan: 'Cambio de plan',
  pregunta_abierta: 'Pregunta abierta',
  contacto: 'Contacto',
  otro: 'Otro',
};

const HALLAZGO_ESTADO_LABEL: Record<WaHallazgoEstado, string> = {
  nuevo: 'Nuevo',
  revisado: 'Revisado',
  descartado: 'Descartado',
  convertido: 'Convertido',
};

/** DL3 — estado de seguimiento del hallazgo (recordatorios/cierre). */
const SEGUIMIENTO_LABEL: Record<WaSeguimiento, string> = {
  sin: 'Sin seguimiento',
  activo: 'Activo (recordando)',
  resuelto_probable: 'Probablemente resuelto',
  resuelto: 'Resuelto',
  vencido: 'Vencido',
  pausado: 'Pausado',
};
const SEGUIMIENTO_TONO: Record<WaSeguimiento, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  sin: 'neutral',
  activo: 'info',
  resuelto_probable: 'warning',
  resuelto: 'success',
  vencido: 'danger',
  pausado: 'neutral',
};

const LISTENER_ESTADO_LABEL: Record<WaListenerEstado['estado'], string> = {
  conectado: 'Conectado',
  esperando_qr: 'Necesita vincular',
  desconectado: 'Sin conexión',
  sesion_cerrada: 'Sesión cerrada',
  posible_baneo: 'Posible bloqueo',
};

/** Icono (AW12 — SVG, nunca emoji) por tipo de mensaje; usado como chip de
 *  "adjunto" en el Archivo (no hay preview real — ver nota en el reporte). */
const MEDIA_ICON: Record<WaMensajeTipo, IconName> = {
  texto: 'message-circle',
  imagen: 'image',
  audio: 'mic',
  video: 'play',
  documento: 'file-text',
  sticker: 'square',
  ubicacion: 'map',
  contacto: 'users',
  otro: 'paperclip',
};

/** Resumen por estado, usado solo para los no-desarrolladores (BS2): nunca el
 *  texto crudo del error, siempre una frase humana derivada del `estado`. */
const ESTADO_LABEL: Record<WhatsappMensajeEstado, string> = {
  recibido: 'Recibido',
  procesando: 'Procesando',
  respondido: 'Respondido',
  no_autorizado: 'No autorizado',
  ignorado: 'Ignorado',
  error: 'Error del sistema',
  entregado: 'Entregado',
  leido: 'Leído',
  fallido: 'No se pudo entregar',
};

const ESTADO_TONO: Record<WhatsappMensajeEstado, 'success' | 'info' | 'warning' | 'danger' | 'neutral'> = {
  recibido: 'info',
  procesando: 'info',
  respondido: 'success',
  no_autorizado: 'warning',
  ignorado: 'neutral',
  error: 'danger',
  entregado: 'success',
  leido: 'success',
  fallido: 'danger',
};

/**
 * DC7 — Tecnología › Compa en WhatsApp. Gestiona el canal WhatsApp Cloud API
 * (whitelist, bitácora de mensajes y estado de los secretos del edge
 * `whatsapp-webhook`). Backend ya construido y probado esta ronda (ver
 * sql/2026-10-29-dc2-whatsapp-cloud-api.sql, sql/2026-09-04-bj2-…,
 * supabase/functions/whatsapp-webhook) — esta pantalla es SOLO lectura/CRUD web.
 * Pantalla SOLO web (ver PARIDAD.md, Ronda DC) — sin equivalente en csd-app.
 */
@Component({
  selector: 'app-tec-whatsapp',
  imports: [
    FormsModule,
    RouterLink,
    TranslatePipe,
    Icon,
    Skeleton,
    FormDrawer,
    ConfirmDialog,
    UserPicker,
    FilterSelect,
    DateRangeFilter,
    ErrorState,
    FileUpload,
    BarChart,
    StaggerDirective,
    Paginador,
  ],
  templateUrl: './whatsapp.html',
  styleUrl: './whatsapp.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecWhatsapp implements OnInit, OnDestroy {
  private service = inject(WhatsappCompaService);
  private waService = inject(WaGruposService);
  private proyectosService = inject(ProyectosService);
  private enviosService = inject(EnviosAutomaticosService);
  private toast = inject(ToastService);
  private users = inject(UserService);
  protected i18n = inject(I18nService);
  private sanitizer = inject(DomSanitizer);

  readonly estadoLabel = ESTADO_LABEL;
  readonly estadoTono = ESTADO_TONO;
  readonly fmtFechaHora = formatFechaHoraDisplay;
  readonly fmtRelativa = formatFechaRelativa;
  readonly fmtFecha = formatFechaDisplay;
  readonly webhookUrl = this.service.webhookUrl();

  readonly modoLabel = MODO_LABEL;
  readonly modoExplicacion = MODO_EXPLICACION;

  /** DL-04 — texto/`title` de la insignia de aviso de privacidad (qué significa, quién lo publica). */
  avisoBadge(g: WaGrupo): { clase: string; texto: string; title: string } {
    if (g.modo === 'ignorar') {
      return {
        clase: 'sgc-badge--neutral',
        texto: this.i18n.t('No aplica (grupo ignorado)'),
        title: this.i18n.t('Este grupo está en modo Ignorar: no se guarda nada de lo que se escriba.'),
      };
    }
    if (g.aviso_enviado_en) {
      return {
        clase: 'sgc-badge--success',
        texto: this.i18n.t('Aviso de privacidad publicado'),
        title: this.i18n.t('Publicado el {fecha}.', { fecha: this.fmtFechaHora(g.aviso_enviado_en) }),
      };
    }
    return {
      clase: 'sgc-badge--neutral',
      texto: this.i18n.t('Aviso de privacidad sin confirmar'),
      title: this.i18n.t(
        'Compa todavía no ha confirmado que avisó al grupo de que guarda los mensajes. Lo publica el listener de WhatsApp.',
      ),
    };
  }
  readonly hallazgoTipoLabel = HALLAZGO_TIPO_LABEL;
  readonly hallazgoEstadoLabel = HALLAZGO_ESTADO_LABEL;
  readonly seguimientoLabel = SEGUIMIENTO_LABEL;
  readonly seguimientoTono = SEGUIMIENTO_TONO;
  readonly listenerEstadoLabel = LISTENER_ESTADO_LABEL;
  readonly mediaIconMap = MEDIA_ICON;
  readonly LIMITE_IMPORT_BYTES = 20 * 1024 * 1024;

  esDesarrollador = this.users.esDesarrollador;
  // DB-S10 — reactivo: hasRole() lee un signal interno, por eso se envuelve en
  // computed() en vez de capturar un booleano fijo en el momento de construir
  // el componente (el perfil puede terminar de cargar después).
  esAdmin = computed(() => this.users.hasRole('admin'));

  tab = signal<Tab>('hallazgos');

  ngOnInit() {
    void this.cargarAutorizados();
    void this.cargarMensajes();
    void this.cargarEstado();
    void this.cargarGrupos();
    void this.cargarHallazgos();
    void this.cargarResumenes();
  }

  irA(t: Tab) {
    this.tab.set(t);
  }

  // ── Autorizados ──────────────────────────────────────────────────────────
  autorizados = signal<WhatsappAutorizado[]>([]);
  cargandoAutorizados = signal(true);
  errorAutorizados = signal<unknown>(null);

  async cargarAutorizados() {
    this.cargandoAutorizados.set(true);
    this.errorAutorizados.set(null);
    try {
      this.autorizados.set(await this.service.listarAutorizados());
    } catch (e) {
      this.errorAutorizados.set(e);
    } finally {
      this.cargandoAutorizados.set(false);
    }
  }

  addOpen = signal(false);
  addUsuario = signal<UserPickerSelection | null>(null);
  addTelefono = signal('');
  addNota = signal('');
  addGuardando = signal(false);

  abrirAgregar() {
    this.addUsuario.set(null);
    this.addTelefono.set('');
    this.addNota.set('');
    this.addOpen.set(true);
  }

  async onUsuarioElegido(sel: UserPickerSelection) {
    this.addUsuario.set(sel);
    if (!sel.usuario_id) return;
    try {
      const tel = await this.service.telefonoDeUsuario(sel.usuario_id);
      if (tel) this.addTelefono.set(tel);
    } catch {
      /* el campo queda editable a mano si no se pudo prellenar */
    }
  }

  async guardarAutorizado() {
    const sel = this.addUsuario();
    const tel = normalizarTelefonoWhatsapp(this.addTelefono());
    if (!sel?.usuario_id || !tel) return;
    this.addGuardando.set(true);
    try {
      const creadoPor = this.users.profile()?.id ?? null;
      await this.service.crearAutorizado(sel.usuario_id, tel, this.addNota().trim() || null, creadoPor);
      this.toast.success(this.i18n.t('Listo'), this.i18n.t('{nombre} ya puede escribirle a Compa por WhatsApp.', { nombre: sel.nombre }));
      this.addOpen.set(false);
      await this.cargarAutorizados();
    } catch (e) {
      const codigo = (e as { code?: string })?.code;
      if (codigo === '23505') {
        this.toast.error(
          this.i18n.t('Ese número ya está autorizado'),
          this.i18n.t('Edita la fila existente en la lista en vez de crear otra.'),
        );
      } else {
        this.toast.errorFrom(e, this.i18n.t('No se pudo autorizar el número'));
      }
    } finally {
      this.addGuardando.set(false);
    }
  }

  async toggleActivo(a: WhatsappAutorizado) {
    try {
      await this.service.actualizarAutorizado(a.telefono, { activo: !a.activo });
      await this.cargarAutorizados();
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo cambiar el interruptor'));
    }
  }

  notaEditando = signal<string | null>(null);
  notaBorrador = signal('');

  editarNota(a: WhatsappAutorizado) {
    this.notaEditando.set(a.telefono);
    this.notaBorrador.set(a.nota ?? '');
  }

  cancelarNota() {
    this.notaEditando.set(null);
    this.notaBorrador.set('');
  }

  async guardarNota(a: WhatsappAutorizado) {
    try {
      await this.service.actualizarAutorizado(a.telefono, { nota: this.notaBorrador().trim() || null });
      this.notaEditando.set(null);
      await this.cargarAutorizados();
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar la nota'));
    }
  }

  confirmEliminarAbierto = signal(false);
  autorizadoAEliminar = signal<WhatsappAutorizado | null>(null);

  pedirEliminar(a: WhatsappAutorizado) {
    this.autorizadoAEliminar.set(a);
    this.confirmEliminarAbierto.set(true);
  }

  async confirmarEliminar() {
    const a = this.autorizadoAEliminar();
    this.confirmEliminarAbierto.set(false);
    if (!a) return;
    try {
      await this.service.eliminarAutorizado(a.telefono);
      this.toast.success(
        this.i18n.t('Quitado'),
        this.i18n.t('{nombre} ya no puede escribirle a Compa por WhatsApp.', { nombre: a.usuario_nombre }),
      );
      await this.cargarAutorizados();
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo quitar el acceso'));
    } finally {
      this.autorizadoAEliminar.set(null);
    }
  }

  // ── Actividad ────────────────────────────────────────────────────────────
  mensajes = signal<WhatsappMensaje[]>([]);
  cargandoMensajes = signal(true);
  errorMensajes = signal<unknown>(null);

  readonly estadoOptions: FilterOption[] = Object.entries(ESTADO_LABEL).map(([value, label]) => ({ value, label }));

  filtroTexto = signal('');
  filtroEstado = signal<string | null>(null);
  filtroDesde = signal<string | null>(null);
  filtroHasta = signal<string | null>(null);

  async cargarMensajes() {
    this.cargandoMensajes.set(true);
    this.errorMensajes.set(null);
    try {
      this.mensajes.set(
        await this.service.listarMensajes({
          estado: this.filtroEstado(),
          desde: this.filtroDesde(),
          hasta: this.filtroHasta(),
        }),
      );
    } catch (e) {
      this.errorMensajes.set(e);
    } finally {
      this.cargandoMensajes.set(false);
    }
  }

  setFiltroEstado(v: string) {
    this.filtroEstado.set(v || null);
    void this.cargarMensajes();
  }

  setRangoFecha(r: RangoFecha) {
    this.filtroDesde.set(r.desde);
    this.filtroHasta.set(r.hasta);
    void this.cargarMensajes();
  }

  /** Búsqueda por teléfono o nombre: client-side sobre la página ya cargada
   *  (igual criterio que otras bandejas de Tecnología, p. ej. Consultas de Compa). */
  mensajesVisibles = computed(() => {
    const q = this.filtroTexto().trim().toLowerCase();
    if (!q) return this.mensajes();
    return this.mensajes().filter(
      (m) => m.telefono.includes(q) || (m.usuario_nombre ?? '').toLowerCase().includes(q),
    );
  });

  expandido = signal<string | null>(null);
  conversacion = signal<WhatsappMensaje[]>([]);
  cargandoConversacion = signal(false);

  async toggleExpandir(m: WhatsappMensaje) {
    if (this.expandido() === m.id) {
      this.expandido.set(null);
      this.conversacion.set([]);
      return;
    }
    this.expandido.set(m.id);
    this.cargandoConversacion.set(true);
    try {
      this.conversacion.set(await this.service.conversacionDe(m));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo cargar la conversación'));
    } finally {
      this.cargandoConversacion.set(false);
    }
  }

  // ── Estado ───────────────────────────────────────────────────────────────
  estadoEdge = signal<WhatsappEstadoEdge | null>(null);
  estadoResumen = signal<WhatsappEstadoResumen | null>(null);
  cargandoEstado = signal(true);
  errorEstado = signal<unknown>(null);
  copiado = signal(false);

  // DB2 — heartbeat del listener externo, eventos, uso de IA y config (grupos).
  waListenerEstados = signal<WaListenerEstado[]>([]);

  // EI1/EI11 — tarjetas de estado honestas por equipo (sin retirados) y banner global.
  listenersActivos = computed(() => this.waListenerEstados().filter((l) => !l.retirado));
  listenerProblema = computed(() => this.listenersActivos().find((l) => this.listenerSalud(l) !== 'success') ?? null);
  /** EI1 — «desde hace N días/horas» en lenguaje simple. */
  desdeHace(l: WaListenerEstado): string {
    const desde = new Date(l.estado_desde ?? l.ultimo_latido_en).getTime();
    const h = Math.max(0, Math.round((Date.now() - desde) / 3600000));
    if (h < 1) return this.i18n.t('hace menos de 1 hora');
    if (h < 48) return this.i18n.t('hace {n} h', { n: h });
    return this.i18n.t('hace {n} días', { n: Math.round(h / 24) });
  }
  puedeVincular = computed(() => this.users.hasRole('admin') || this.users.esTecnologia());
  vinculacion = signal<{ host: string; qrImg: string; codigo: string | null; venceMs: number } | null>(null);
  vinculacionSeg = signal(0);
  private timerVinculacion: ReturnType<typeof setInterval> | null = null;
  private timerCuenta: ReturnType<typeof setInterval> | null = null;

  private async refrescarVinculacion() {
    // Mientras algún equipo no esté conectado se vuelve a leer su estado: la página no debe quedarse con un «desconectado»
    // viejo (p. ej. abierta durante un reinicio) y nunca mostrar el QR/código que ya llegó.
    if (this.listenersActivos().some((l) => l.estado !== 'conectado')) {
      try { this.waListenerEstados.set(await this.waService.listenerEstado()); } catch { /* se reintenta en 8 s */ }
    }
    if (!this.puedeVincular() || !this.listenersActivos().some((l) => l.estado === 'esperando_qr')) { this.vinculacion.set(null); return; }
    const v = (await this.waService.vinculacionVigente())[0];
    if (!v) { this.vinculacion.set(null); return; }
    const qrImg = v.qr ? await QRCode.toDataURL(v.qr, { width: 240, margin: 1 }).catch(() => '') : '';
    this.vinculacion.set({ host: v.host, qrImg, codigo: v.codigo, venceMs: new Date(v.vence_en).getTime() });
  }
  private iniciarVinculacion() {
    if (this.timerVinculacion) return;
    void this.refrescarVinculacion();
    this.timerVinculacion = setInterval(() => void this.refrescarVinculacion(), 8000);
    this.timerCuenta = setInterval(() => {
      const v = this.vinculacion();
      this.vinculacionSeg.set(v ? Math.max(0, Math.round((v.venceMs - Date.now()) / 1000)) : 0);
      if (v && v.venceMs <= Date.now()) this.vinculacion.set(null);
    }, 1000);
  }
  ngOnDestroy() {
    if (this.timerVinculacion) clearInterval(this.timerVinculacion);
    if (this.timerCuenta) clearInterval(this.timerCuenta);
  }
  async retirarEquipo(l: WaListenerEstado) {
    if (!confirm(this.i18n.t('¿Retirar el equipo {host}? Dejará de enviar alertas.', { host: l.host }))) return;
    try {
      await this.waService.retirarListener(l.host);
      this.waListenerEstados.update((a) => a.map((x) => (x.host === l.host ? { ...x, retirado: true } : x)));
      this.toast.success(this.i18n.t('Equipo retirado'));
    } catch {
      this.toast.error(this.i18n.t('No se pudo retirar el equipo'));
    }
  }
  waEventos = signal<WaEvento[]>([]);
  waUsoIaDiario = signal<WaUsoIaDia[]>([]);
  waConfig = signal<WaConfig | null>(null);
  // ── DL-27/F6.5 (P3) — config editable, admin-only ────────────────────────
  configEditando = signal(false);
  configBorrador = signal<{
    modo_por_defecto: WaGrupoModo; max_respuestas_grupo_hora: number;
    budget_tokens_dia: number | null; recordatorio_whatsapp: boolean; recap_minimo_mensajes: number;
  } | null>(null);
  guardandoConfig = signal(false);

  abrirEdicionConfig() {
    const c = this.waConfig();
    if (!c) return;
    this.configBorrador.set({
      modo_por_defecto: c.modo_por_defecto, max_respuestas_grupo_hora: c.max_respuestas_grupo_hora,
      budget_tokens_dia: c.budget_tokens_dia, recordatorio_whatsapp: c.recordatorio_whatsapp,
      recap_minimo_mensajes: c.recap_minimo_mensajes,
    });
    this.configEditando.set(true);
  }
  cancelarEdicionConfig() {
    this.configEditando.set(false);
    this.configBorrador.set(null);
  }
  async guardarConfig() {
    const borrador = this.configBorrador();
    if (!borrador) return;
    this.guardandoConfig.set(true);
    try {
      await this.waService.guardarConfigGlobal(borrador);
      this.waConfig.update((c) => (c ? { ...c, ...borrador } : c));
      this.toast.success(this.i18n.t('Listo'), this.i18n.t('Configuración guardada.'));
      this.configEditando.set(false);
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar la configuración'));
    } finally {
      this.guardandoConfig.set(false);
    }
  }
  /** Secretos de `wa-ingest`/`wa-extract` (memoria de grupos) — DISTINTO del
   *  `estadoEdge()` de arriba, que es el de `whatsapp-webhook` (canal 1:1). */
  waSecretos = signal<Record<string, boolean> | null>(null);
  /** DL4/DL5 — familias de envíos automáticos de este módulo (encendida/apagada + último envío). */
  readonly FAMILIAS_WA = ['wa_recordatorios', 'wa_recap_diario', 'wa_recap_semanal'] as const;
  familiasWa = signal<EnvioAutomatico[]>([]);

  async cargarEstado() {
    this.cargandoEstado.set(true);
    this.errorEstado.set(null);
    try {
      // Cada llamada es independiente (best-effort): el canal 1:1 Cloud API
      // (estadoEdge/resumenEstado, DC7) y la memoria de grupos (DB2) son dos
      // features distintas que comparten esta pantalla -- que una falle (p.
      // ej. el canal Cloud API nunca se terminó de configurar) no debe
      // tumbar/ocultar los datos del otro, que sí pueden estar funcionando.
      const [edge, resumen, listeners, eventos, usoIa, config, waSecretos, familias] = await Promise.all([
        this.service.estadoEdge().catch(() => null),
        this.service.resumenEstado().catch(() => null),
        this.waService.listenerEstado().catch(() => []),
        this.waService.eventosRecientes(20).catch(() => []),
        this.waService.usoIaDiario(daysAgoIso(13), todayIso()).catch(() => []),
        this.waService.configGlobal().catch(() => null),
        this.waService.secretosEstado().catch(() => null),
        this.enviosService.listar().catch(() => []),
      ]);
      this.estadoEdge.set(edge);
      this.estadoResumen.set(resumen);
      this.waListenerEstados.set(listeners);
      this.iniciarVinculacion();
      this.waEventos.set(eventos);
      this.waUsoIaDiario.set(usoIa);
      this.waConfig.set(config);
      this.waSecretos.set(waSecretos);
      this.familiasWa.set(familias.filter((f) => (this.FAMILIAS_WA as readonly string[]).includes(f.familia)));
    } catch (e) {
      this.errorEstado.set(e);
    } finally {
      this.cargandoEstado.set(false);
    }
  }

  secretosLista = computed(() => Object.entries(this.estadoEdge()?.secretos ?? {}));
  waSecretosLista = computed(() => Object.entries(this.waSecretos() ?? {}));

  async copiarWebhookUrl() {
    try {
      await navigator.clipboard.writeText(this.webhookUrl);
      this.copiado.set(true);
      setTimeout(() => this.copiado.set(false), 2000);
    } catch {
      this.toast.error(this.i18n.t('No se pudo copiar'), this.i18n.t('Selecciona el texto manualmente.'));
    }
  }

  /** Verde/ámbar/rojo derivado de `estado` + qué tan viejo es el último latido
   *  (mismo lenguaje visual que el resto de la pestaña Estado: nunca jerga). */
  listenerSalud(l: WaListenerEstado): 'success' | 'warning' | 'danger' {
    if (l.estado === 'esperando_qr') return 'warning';
    if (l.estado !== 'conectado') return 'danger';
    const minutos = (Date.now() - new Date(l.ultimo_latido_en).getTime()) / 60000;
    if (minutos > 15) return 'danger';
    if (minutos > 7) return 'warning';
    return 'success';
  }

  eventoTono(nivel: WaEvento['nivel']): 'info' | 'warning' | 'danger' {
    return nivel === 'critico' ? 'danger' : nivel === 'alerta' ? 'warning' : 'info';
  }

  usoIaBars = computed<BarDatum[]>(() => {
    const porFuncion = new Map<string, number>();
    for (const r of this.waUsoIaDiario()) {
      porFuncion.set(r.funcion, (porFuncion.get(r.funcion) ?? 0) + r.tokens_in + r.tokens_out);
    }
    return [...porFuncion.entries()].map(([label, value]) => ({ label, value }));
  });

  usoIaCostoTotal = computed(() => this.waUsoIaDiario().reduce((acc, r) => acc + (r.costo_estimado ?? 0), 0));
  usoIaCostoTotalFmt = computed(() => `$${this.usoIaCostoTotal().toFixed(2)}`);

  // ── Grupos (DB2) ─────────────────────────────────────────────────────────
  grupos = signal<WaGrupo[]>([]);
  cargandoGrupos = signal(true);
  errorGrupos = signal<unknown>(null);
  proyectos = signal<Proyecto[]>([]);
  /** DL5/F6.1 — fecha del último recap por grupo ("Último recap: …"). */
  ultimoRecapPorGrupo = signal<Record<string, string>>({});

  async cargarGrupos() {
    this.cargandoGrupos.set(true);
    this.errorGrupos.set(null);
    try {
      const [grupos, proyectos, ultimoRecap] = await Promise.all([
        this.waService.listarGrupos(),
        // Best-effort: el picker de proyecto es un plus, no debe tumbar la lista de grupos.
        this.proyectosService.getAll().catch(() => []),
        this.waService.ultimoRecapPorGrupo().catch(() => ({})),
      ]);
      this.grupos.set(grupos);
      this.proyectos.set(proyectos);
      this.ultimoRecapPorGrupo.set(ultimoRecap);
      const nombres = await this.waService
        .resolverNombres(grupos.flatMap((g) => g.responsables))
        .catch(() => ({}) as Record<string, string>);
      this.nombresUsuarios.update((m) => ({ ...m, ...nombres }));
    } catch (e) {
      this.errorGrupos.set(e);
    } finally {
      this.cargandoGrupos.set(false);
    }
  }

  /** Cache de id→nombre para chips de responsables/destinatarios (DL3/DL5). */
  nombresUsuarios = signal<Record<string, string>>({});
  nombreDe(id: string): string {
    return this.nombresUsuarios()[id] ?? id;
  }

  // ── Responsables + destinatarios de recap del grupo (drawer, F6.1) ───────
  responsablesOpen = signal(false);
  grupoSel = signal<WaGrupo | null>(null);
  responsablesBorrador = signal<string[]>([]);
  destinatariosBorrador = signal<{ usuario_id: string; recap_dia: boolean; recap_semana: boolean }[]>([]);
  guardandoResponsables = signal(false);

  async abrirResponsables(g: WaGrupo) {
    this.grupoSel.set(g);
    this.responsablesBorrador.set([...g.responsables]);
    this.destinatariosBorrador.set([]);
    this.responsablesOpen.set(true);
    try {
      const dest = await this.waService.destinatariosRecap(g.jid);
      this.destinatariosBorrador.set(dest);
      const nombres = await this.waService.resolverNombres([...g.responsables, ...dest.map((d) => d.usuario_id)]);
      this.nombresUsuarios.update((m) => ({ ...m, ...nombres }));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudieron cargar los destinatarios del recap'));
    }
  }

  agregarResponsable(sel: UserPickerSelection) {
    if (!sel.usuario_id || this.responsablesBorrador().includes(sel.usuario_id)) return;
    this.responsablesBorrador.update((ids) => [...ids, sel.usuario_id!]);
    this.nombresUsuarios.update((m) => ({ ...m, [sel.usuario_id!]: sel.nombre }));
  }
  quitarResponsable(id: string) {
    this.responsablesBorrador.update((ids) => ids.filter((x) => x !== id));
  }

  agregarDestinatario(sel: UserPickerSelection) {
    if (!sel.usuario_id || this.destinatariosBorrador().some((d) => d.usuario_id === sel.usuario_id)) return;
    this.destinatariosBorrador.update((ds) => [...ds, { usuario_id: sel.usuario_id!, recap_dia: true, recap_semana: true }]);
    this.nombresUsuarios.update((m) => ({ ...m, [sel.usuario_id!]: sel.nombre }));
  }
  quitarDestinatario(id: string) {
    this.destinatariosBorrador.update((ds) => ds.filter((d) => d.usuario_id !== id));
  }
  toggleDestinatarioCampo(id: string, campo: 'recap_dia' | 'recap_semana') {
    this.destinatariosBorrador.update((ds) => ds.map((d) => (d.usuario_id === id ? { ...d, [campo]: !d[campo] } : d)));
  }

  async guardarResponsables() {
    const g = this.grupoSel();
    if (!g) return;
    this.guardandoResponsables.set(true);
    try {
      await Promise.all([
        this.waService.actualizarGrupo(g.jid, { responsables: this.responsablesBorrador() }),
        this.waService.setDestinatariosRecap(g.jid, this.destinatariosBorrador()),
      ]);
      this.grupos.update((gs) => gs.map((x) => (x.jid === g.jid ? { ...x, responsables: this.responsablesBorrador() } : x)));
      this.toast.success(this.i18n.t('Listo'), this.i18n.t('Responsables y destinatarios guardados.'));
      this.responsablesOpen.set(false);
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar'));
    } finally {
      this.guardandoResponsables.set(false);
    }
  }

  // ── DL-26 — "Probar envío" (recordatorio/recap SOLO para quien lo pide) ──
  probandoRecordatorio = signal(false);
  async probarRecordatorio() {
    this.probandoRecordatorio.set(true);
    try {
      await this.waService.probarRecordatorio();
      this.toast.success(this.i18n.t('Enviado'), this.i18n.t('Revisa tu correo: te llegó un recordatorio de prueba.'));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo enviar la prueba'));
    } finally {
      this.probandoRecordatorio.set(false);
    }
  }

  probandoRecapJid = signal<string | null>(null);
  async probarRecap(g: WaGrupo) {
    this.probandoRecapJid.set(g.jid);
    try {
      await this.waService.probarRecap(g.jid, 'dia');
      this.toast.success(this.i18n.t('Enviado'), this.i18n.t('Revisa tu correo: te llegó un recap de prueba de este grupo.'));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo enviar la prueba'));
    } finally {
      this.probandoRecapJid.set(null);
    }
  }

  proyectoOptions = computed<FilterOption[]>(() => this.proyectos().map((p) => ({ value: p.id, label: p.nombre })));

  grupoOptions = computed<FilterOption[]>(() => this.grupos().map((g) => ({ value: g.jid, label: g.nombre || g.jid })));

  async cambiarModoGrupo(g: WaGrupo, modo: string) {
    const anterior = g.modo;
    const nuevo = modo as WaGrupoModo;
    this.grupos.update((gs) => gs.map((x) => (x.jid === g.jid ? { ...x, modo: nuevo } : x)));
    try {
      await this.waService.actualizarGrupo(g.jid, { modo: nuevo });
    } catch (e) {
      this.grupos.update((gs) => gs.map((x) => (x.jid === g.jid ? { ...x, modo: anterior } : x)));
      this.toast.errorFrom(e, this.i18n.t('No se pudo cambiar el modo del grupo'));
    }
  }

  async cambiarProyectoGrupo(g: WaGrupo, proyectoId: string) {
    const anterior = g.proyecto_id;
    const nuevo = proyectoId || null;
    this.grupos.update((gs) => gs.map((x) => (x.jid === g.jid ? { ...x, proyecto_id: nuevo } : x)));
    try {
      await this.waService.actualizarGrupo(g.jid, { proyecto_id: nuevo });
    } catch (e) {
      this.grupos.update((gs) => gs.map((x) => (x.jid === g.jid ? { ...x, proyecto_id: anterior } : x)));
      this.toast.errorFrom(e, this.i18n.t('No se pudo vincular el proyecto'));
    }
  }

  // ── Hallazgos (DB2/DL3) ──────────────────────────────────────────────────
  hallazgos = signal<WaHallazgoV2[]>([]);
  cargandoHallazgos = signal(true);
  errorHallazgos = signal<unknown>(null);
  hallazgosTotal = signal(0);

  filtroHallazgoGrupo = signal<string | null>(null);
  filtroHallazgoTipo = signal<string | null>(null);
  filtroHallazgoEstado = signal<string | null>('nuevo');
  filtroHallazgoSeguimiento = signal<string | null>(null);
  filtroHallazgoResponsable = signal<string | null>(null);
  filtroHallazgoDesde = signal<string | null>(null);
  filtroHallazgoHasta = signal<string | null>(null);
  filtroHallazgoPersona = signal('');
  hallazgosPagina = signal(1);
  hallazgosTamano = signal(10);

  readonly hallazgoTipoOptions: FilterOption[] = Object.entries(HALLAZGO_TIPO_LABEL).map(([value, label]) => ({ value, label }));
  readonly hallazgoEstadoOptions: FilterOption[] = Object.entries(HALLAZGO_ESTADO_LABEL).map(([value, label]) => ({ value, label }));
  readonly seguimientoOptions: FilterOption[] = Object.entries(SEGUIMIENTO_LABEL).map(([value, label]) => ({ value, label }));

  async cargarHallazgos() {
    this.cargandoHallazgos.set(true);
    this.errorHallazgos.set(null);
    try {
      const base = await this.waService.listarHallazgosV2({
        grupo_jid: this.filtroHallazgoGrupo(),
        tipo: this.filtroHallazgoTipo(),
        estado: this.filtroHallazgoEstado(),
        seguimiento: (this.filtroHallazgoSeguimiento() as WaSeguimiento) || null,
        responsable_id: this.filtroHallazgoResponsable(),
        desde: this.filtroHallazgoDesde(),
        hasta: this.filtroHallazgoHasta(),
        limite: this.hallazgosTamano(),
        offset: (this.hallazgosPagina() - 1) * this.hallazgosTamano(),
      });
      this.hallazgosTotal.set(base[0]?.total ?? 0);
      // Una sola consulta extra para traer `personas` de TODO el lote (no N+1):
      // el listado RPC no las incluye (está pensado también para Compa/MCP).
      const personasMap = base.length ? await this.waService.personasDeHallazgos(base.map((h) => h.id)) : {};
      this.hallazgos.set(base.map((h) => ({ ...h, personas: personasMap[h.id] ?? [] })));
    } catch (e) {
      this.errorHallazgos.set(e);
    } finally {
      this.cargandoHallazgos.set(false);
    }
  }

  setFiltroHallazgoGrupo(v: string) {
    this.filtroHallazgoGrupo.set(v || null);
    this.hallazgosPagina.set(1);
    void this.cargarHallazgos();
  }
  setFiltroHallazgoTipo(v: string) {
    this.filtroHallazgoTipo.set(v || null);
    this.hallazgosPagina.set(1);
    void this.cargarHallazgos();
  }
  setFiltroHallazgoEstado(v: string) {
    this.filtroHallazgoEstado.set(v || null);
    this.hallazgosPagina.set(1);
    void this.cargarHallazgos();
  }
  setFiltroHallazgoSeguimiento(v: string) {
    this.filtroHallazgoSeguimiento.set(v || null);
    this.hallazgosPagina.set(1);
    void this.cargarHallazgos();
  }
  setRangoHallazgo(r: RangoFecha) {
    this.filtroHallazgoDesde.set(r.desde);
    this.filtroHallazgoHasta.set(r.hasta);
    this.hallazgosPagina.set(1);
    void this.cargarHallazgos();
  }
  onHallazgosPageChange(p: number) {
    this.hallazgosPagina.set(p);
    void this.cargarHallazgos();
  }
  onHallazgosPageSizeChange(n: number) {
    this.hallazgosTamano.set(n);
    this.hallazgosPagina.set(1);
    void this.cargarHallazgos();
  }

  /** Filtro por persona: client-side sobre `personas` (jsonb), ya cargado en el lote. */
  hallazgosVisibles = computed(() => {
    const q = this.filtroHallazgoPersona().trim().toLowerCase();
    if (!q) return this.hallazgos();
    return this.hallazgos().filter((h) =>
      (h.personas ?? []).some((p) => (p.nombre ?? '').toLowerCase().includes(q) || (p.telefono ?? '').includes(q)),
    );
  });

  // ── DL3 — responsable editable ───────────────────────────────────────────
  responsableEditando = signal<string | null>(null);
  toggleEditarResponsable(h: WaHallazgoV2) {
    this.responsableEditando.set(this.responsableEditando() === h.id ? null : h.id);
  }

  async elegirResponsable(h: WaHallazgoV2, sel: UserPickerSelection) {
    if (!sel.usuario_id) return;
    try {
      await this.waService.asignarResponsable(h.id, sel.usuario_id);
      this.nombresUsuarios.update((m) => ({ ...m, [sel.usuario_id!]: sel.nombre }));
      this.hallazgos.update((hs) => hs.map((x) =>
        x.id === h.id ? { ...x, responsable_id: sel.usuario_id!, responsable_nombre: sel.nombre, responsable_origen: 'manual' } : x,
      ));
      this.responsableEditando.set(null);
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo asignar el responsable'));
    }
  }

  async marcarResuelto(h: WaHallazgoV2) {
    try {
      await this.waService.resolverHallazgo(h.id);
      this.hallazgos.update((hs) => hs.map((x) => (x.id === h.id ? { ...x, seguimiento: 'resuelto' as const } : x)));
      this.toast.success(this.i18n.t('Listo'), this.i18n.t('Hallazgo marcado como resuelto.'));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo marcar como resuelto'));
    }
  }

  /** Confianza como indicador, nunca como verdad absoluta (BS2) — de ahí "estimada". */
  confianzaPct(h: WaHallazgo): number | null {
    return h.confianza === null || h.confianza === undefined ? null : Math.round(h.confianza * 100);
  }
  confianzaTono(h: WaHallazgo): 'success' | 'warning' | 'danger' {
    const pct = this.confianzaPct(h) ?? 0;
    return pct >= 75 ? 'success' : pct >= 40 ? 'warning' : 'danger';
  }

  expandidoHallazgo = signal<string | null>(null);
  mensajesFuente = signal<WaMensajeGrupo[]>([]);
  cargandoMensajesFuente = signal(false);

  async toggleExpandirHallazgo(h: WaHallazgo) {
    if (this.expandidoHallazgo() === h.id) {
      this.expandidoHallazgo.set(null);
      this.mensajesFuente.set([]);
      return;
    }
    this.expandidoHallazgo.set(h.id);
    this.mensajesFuente.set([]);
    this.cargandoMensajesFuente.set(true);
    try {
      const detalle = await this.waService.detalleHallazgo(h.id);
      this.mensajesFuente.set(await this.waService.mensajesPorIds(detalle.mensaje_ids));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudieron cargar los mensajes de origen'));
    } finally {
      this.cargandoMensajesFuente.set(false);
    }
  }

  async marcarHallazgo(h: WaHallazgo, estado: WaHallazgoEstado) {
    try {
      await this.waService.actualizarHallazgo(h.id, { estado });
      this.hallazgos.update((hs) => hs.map((x) => (x.id === h.id ? { ...x, estado } : x)));
      this.toast.success(
        this.i18n.t('Listo'),
        estado === 'revisado' ? this.i18n.t('Hallazgo marcado como revisado.') : this.i18n.t('Hallazgo descartado.'),
      );
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo actualizar el hallazgo'));
    }
  }

  editandoHallazgo = signal<string | null>(null);
  resumenBorrador = signal('');
  detalleBorrador = signal('');

  editarHallazgo(h: WaHallazgo) {
    this.editandoHallazgo.set(h.id);
    this.resumenBorrador.set(h.resumen);
    this.detalleBorrador.set(h.detalle ?? '');
  }
  cancelarEdicionHallazgo() {
    this.editandoHallazgo.set(null);
  }
  async guardarEdicionHallazgo(h: WaHallazgo) {
    const resumen = this.resumenBorrador().trim();
    if (!resumen) return;
    const detalle = this.detalleBorrador().trim() || null;
    try {
      await this.waService.actualizarHallazgo(h.id, { resumen, detalle });
      this.hallazgos.update((hs) => hs.map((x) => (x.id === h.id ? { ...x, resumen, detalle } : x)));
      this.editandoHallazgo.set(null);
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar el resumen'));
    }
  }

  // ── DL-05 — Convertir hallazgo → acción real ────────────────────────────
  // 'tarea' crea de verdad en sgc.tareas (RPC wa_hallazgo_convertir). Para
  // 'requisicion'/'reunion' no hay en el repo un mecanismo de "crear X
  // prefilled from Y" por query params/router state, así que se conserva el
  // flujo manual honesto: copiar el texto armado, abrir el módulo destino, y
  // dejar que la persona confirme ella misma que ya lo creó.
  convertirOpen = signal(false);
  convertirHallazgoSel = signal<WaHallazgoV2 | null>(null);
  convertirTipo = signal<'tarea' | 'requisicion' | 'reunion'>('tarea');
  convertirAsignadoA = signal<UserPickerSelection | null>(null);
  convertirFechaLimite = signal<string | null>(null);
  convertirCopiado = signal(false);
  convertirGuardando = signal(false);
  convertirTareaCreadaId = signal<string | null>(null);

  readonly convertirDestinoLabel: Record<'tarea' | 'requisicion' | 'reunion', string> = {
    tarea: 'Tarea', requisicion: 'Requisición', reunion: 'Reunión',
  };
  readonly convertirDestinoRuta: Record<'tarea' | 'requisicion' | 'reunion', string> = {
    tarea: '/tareas', requisicion: '/inventario/requisiciones', reunion: '/reuniones',
  };

  abrirConvertir(h: WaHallazgoV2) {
    this.convertirHallazgoSel.set(h);
    this.convertirTipo.set(h.tipo === 'pedido_material' ? 'requisicion' : 'tarea');
    this.convertirAsignadoA.set(null);
    this.convertirFechaLimite.set(h.fecha_mencionada);
    this.convertirCopiado.set(false);
    this.convertirTareaCreadaId.set(null);
    this.convertirOpen.set(true);
  }

  textoParaConvertir = computed(() => {
    const h = this.convertirHallazgoSel();
    if (!h) return '';
    const partes = [h.resumen];
    if (h.detalle) partes.push(h.detalle);
    if (h.fecha_mencionada) partes.push(`Fecha mencionada: ${formatFechaDisplay(h.fecha_mencionada)}`);
    if (h.monto) partes.push(`Monto: ${h.monto}${h.moneda ? ' ' + h.moneda : ''}`);
    partes.push(`(Del grupo de WhatsApp "${h.grupo_nombre}")`);
    return partes.join('\n');
  });

  async copiarTextoConvertir() {
    try {
      await navigator.clipboard.writeText(this.textoParaConvertir());
      this.convertirCopiado.set(true);
      setTimeout(() => this.convertirCopiado.set(false), 2000);
    } catch {
      this.toast.error(this.i18n.t('No se pudo copiar'), this.i18n.t('Selecciona el texto manualmente.'));
    }
  }

  async confirmarConvertido() {
    const h = this.convertirHallazgoSel();
    if (!h) return;
    const destino = this.convertirTipo();
    this.convertirGuardando.set(true);
    try {
      if (destino === 'tarea') {
        const asignadoA = this.convertirAsignadoA()?.usuario_id ?? h.responsable_id ?? null;
        const tareaId = await this.waService.convertirHallazgo(h.id, 'tarea', asignadoA, this.convertirFechaLimite());
        this.hallazgos.update((hs) => hs.map((x) =>
          x.id === h.id ? { ...x, estado: 'convertido' as const, convertido_a: 'tarea', convertido_ref_id: tareaId, seguimiento: 'resuelto' as const } : x,
        ));
        this.convertirTareaCreadaId.set(tareaId);
        this.toast.success(this.i18n.t('Tarea creada'), this.i18n.t('El hallazgo se convirtió en una tarea real.'));
      } else {
        await this.waService.convertirHallazgo(h.id, destino);
        this.hallazgos.update((hs) => hs.map((x) => (x.id === h.id ? { ...x, estado: 'convertido' as const, convertido_a: destino } : x)));
        this.toast.success(this.i18n.t('Listo'), this.i18n.t('Hallazgo marcado como convertido (manual).'));
        this.convertirOpen.set(false);
      }
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo convertir el hallazgo'));
    } finally {
      this.convertirGuardando.set(false);
    }
  }

  // ── Resúmenes (DL5/F6.3) ─────────────────────────────────────────────────
  resumenes = signal<WaResumen[]>([]);
  resumenesTotal = signal(0);
  cargandoResumenes = signal(true);
  errorResumenes = signal<unknown>(null);
  filtroResumenPeriodo = signal<'dia' | 'semana' | null>(null);
  filtroResumenGrupo = signal<string | null>(null);
  filtroResumenDesde = signal<string | null>(null);
  filtroResumenHasta = signal<string | null>(null);
  resumenesPagina = signal(1);
  resumenesTamano = signal(10);
  readonly periodoOptions: FilterOption[] = [
    { value: 'dia', label: this.i18n.t('Diario') },
    { value: 'semana', label: this.i18n.t('Semanal') },
  ];

  async cargarResumenes() {
    this.cargandoResumenes.set(true);
    this.errorResumenes.set(null);
    try {
      const { filas, total } = await this.waService.listarResumenes({
        periodo: this.filtroResumenPeriodo(),
        grupo_jid: this.filtroResumenGrupo(),
        desde: this.filtroResumenDesde(),
        hasta: this.filtroResumenHasta(),
        limite: this.resumenesTamano(),
        offset: (this.resumenesPagina() - 1) * this.resumenesTamano(),
      });
      this.resumenes.set(filas);
      this.resumenesTotal.set(total);
    } catch (e) {
      this.errorResumenes.set(e);
    } finally {
      this.cargandoResumenes.set(false);
    }
  }

  setFiltroResumenPeriodo(v: string) {
    this.filtroResumenPeriodo.set((v as 'dia' | 'semana') || null);
    this.resumenesPagina.set(1);
    void this.cargarResumenes();
  }
  setFiltroResumenGrupo(v: string) {
    this.filtroResumenGrupo.set(v || null);
    this.resumenesPagina.set(1);
    void this.cargarResumenes();
  }
  setRangoResumen(r: RangoFecha) {
    this.filtroResumenDesde.set(r.desde);
    this.filtroResumenHasta.set(r.hasta);
    this.resumenesPagina.set(1);
    void this.cargarResumenes();
  }
  onResumenesPageChange(p: number) {
    this.resumenesPagina.set(p);
    void this.cargarResumenes();
  }
  onResumenesPageSizeChange(n: number) {
    this.resumenesTamano.set(n);
    this.resumenesPagina.set(1);
    void this.cargarResumenes();
  }

  descargandoPdfId = signal<string | null>(null);
  async descargarRecap(r: WaResumen) {
    if (!r.pdf_path) return;
    this.descargandoPdfId.set(r.id);
    try {
      const url = await this.waService.descargarPdfRecap(r.pdf_path);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo generar la descarga'));
    } finally {
      this.descargandoPdfId.set(null);
    }
  }

  // ── Archivo (DB2) ────────────────────────────────────────────────────────
  archivoConsulta = signal('');
  archivoGrupo = signal<string | null>(null);
  archivoDesde = signal<string | null>(null);
  archivoHasta = signal<string | null>(null);
  archivoResultados = signal<WaMensajeBusqueda[]>([]);
  cargandoArchivo = signal(false);
  errorArchivo = signal<unknown>(null);
  buscadoArchivo = signal(false);

  async buscarArchivo() {
    const q = this.archivoConsulta().trim();
    if (!q) {
      this.archivoResultados.set([]);
      this.buscadoArchivo.set(false);
      return;
    }
    this.cargandoArchivo.set(true);
    this.errorArchivo.set(null);
    this.buscadoArchivo.set(true);
    try {
      this.archivoResultados.set(
        await this.waService.buscarMensajes({
          consulta: q,
          grupo_jid: this.archivoGrupo(),
          desde: this.archivoDesde(),
          hasta: this.archivoHasta(),
        }),
      );
    } catch (e) {
      this.errorArchivo.set(e);
    } finally {
      this.cargandoArchivo.set(false);
    }
  }

  setArchivoGrupo(v: string) {
    this.archivoGrupo.set(v || null);
    if (this.buscadoArchivo()) void this.buscarArchivo();
  }
  setRangoArchivo(r: RangoFecha) {
    this.archivoDesde.set(r.desde);
    this.archivoHasta.set(r.hasta);
    if (this.buscadoArchivo()) void this.buscarArchivo();
  }

  fragmentoHtml(frag: string): SafeHtml {
    return this.sanitizer.bypassSecurityTrustHtml(resaltarFragmentoHtml(frag));
  }

  mediaIcon(tipo: WaMensajeTipo): IconName {
    return MEDIA_ICON[tipo] ?? 'paperclip';
  }

  expandidoArchivo = signal<string | null>(null);
  detalleArchivo = signal<WaMensajeGrupo | null>(null);
  cargandoDetalleArchivo = signal(false);

  async toggleDetalleArchivo(r: WaMensajeBusqueda) {
    if (this.expandidoArchivo() === r.id) {
      this.expandidoArchivo.set(null);
      this.detalleArchivo.set(null);
      return;
    }
    this.expandidoArchivo.set(r.id);
    this.detalleArchivo.set(null);
    this.cargandoDetalleArchivo.set(true);
    try {
      this.detalleArchivo.set(await this.waService.detalleMensaje(r.id));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo cargar el mensaje'));
    } finally {
      this.cargandoDetalleArchivo.set(false);
    }
  }

  /** URL firmada de corta duración (300s) para ver el adjunto — el front nunca
   *  accede al bucket `wa-media` directo (sin policies de cliente). */
  cargandoPreviewMedia = signal(false);
  async verVistaPreviaMedia(waMessageId: string) {
    this.cargandoPreviewMedia.set(true);
    try {
      const { url } = await this.waService.urlMedia(waMessageId);
      window.open(url, '_blank', 'noopener,noreferrer');
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo generar la vista previa'));
    } finally {
      this.cargandoPreviewMedia.set(false);
    }
  }

  // ── DB-S10 — importar historial (.txt), solo admin ──────────────────────
  importarOpen = signal(false);
  importarArchivo = signal<File | null>(null);
  importarGrupoJid = signal<string | null>(null);
  importarResultado = signal<WaChatImportResultado | null>(null);
  importarErrorMsg = signal<string | null>(null);
  importarProcesando = signal(false);
  importarGuardando = signal(false);

  abrirImportar() {
    this.importarArchivo.set(null);
    this.importarGrupoJid.set(null);
    this.importarResultado.set(null);
    this.importarErrorMsg.set(null);
    this.importarOpen.set(true);
  }

  async onArchivoImportar(files: File[]) {
    const f = files[0];
    if (!f) return;
    this.importarErrorMsg.set(null);
    if (f.size > this.LIMITE_IMPORT_BYTES) {
      this.importarErrorMsg.set(this.i18n.t('El archivo pesa más de 20 MB. Divide el export en partes más pequeñas.'));
      return;
    }
    this.importarArchivo.set(f);
    this.importarResultado.set(null);
    this.importarProcesando.set(true);
    try {
      const texto = await f.text();
      const resultado = parsearChatWhatsapp(texto);
      if (!resultado.mensajes.length) {
        this.importarErrorMsg.set(
          this.i18n.t('No se reconoció ningún mensaje en este archivo. Verifica que sea un .txt exportado de WhatsApp.'),
        );
      }
      this.importarResultado.set(resultado);
    } catch {
      this.importarErrorMsg.set(this.i18n.t('No se pudo leer el archivo.'));
    } finally {
      this.importarProcesando.set(false);
    }
  }

  quitarArchivoImportar() {
    this.importarArchivo.set(null);
    this.importarResultado.set(null);
    this.importarErrorMsg.set(null);
  }

  /** Estimado grueso (caracteres de texto / 4), NUNCA presentado como cifra
   *  exacta — solo para que quien importa tenga una idea del costo de IA antes
   *  de confirmar (wa-extract procesará este lote como cualquier mensaje nuevo). */
  estimadoTokens = computed(() => {
    const r = this.importarResultado();
    if (!r) return 0;
    const chars = r.mensajes.reduce((acc, m) => acc + (m.texto?.length ?? 0), 0);
    return Math.ceil(chars / 4);
  });

  async confirmarImportar() {
    const r = this.importarResultado();
    const grupoJid = this.importarGrupoJid();
    if (!r || !grupoJid || !r.mensajes.length) return;
    this.importarGuardando.set(true);
    try {
      const n = await this.waService.importarMensajes(grupoJid, r.mensajes);
      this.toast.success(this.i18n.t('Importado'), this.i18n.t('{n} mensajes guardados.', { n: String(n) }));
      this.importarOpen.set(false);
      if (this.buscadoArchivo()) void this.buscarArchivo();
    } catch (e) {
      // DB-S10 — `wa_importar_mensajes` ya existe (sql/2026-11-05-db2-whatsapp-
      // grupos.sql §15); este catch es el fallback honesto si falla por otro
      // motivo (permiso, red, etc). Nunca se le muestra al usuario el error
      // técnico crudo (BS2): se explica la causa real en lenguaje llano.
      this.toast.errorFrom(e, this.i18n.t('No se pudo importar el historial'));
    } finally {
      this.importarGuardando.set(false);
    }
  }
}
