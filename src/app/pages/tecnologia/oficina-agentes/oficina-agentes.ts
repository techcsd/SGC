import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { ActivatedRoute, RouterLink } from '@angular/router';
import { DomSanitizer, SafeHtml } from '@angular/platform-browser';
import { renderMarkdownSimple } from '../../../../shared/utils/markdown-simple.util';
import {
  Agente,
  AgenteAprobacion,
  AgenteClave,
  AgenteEstado,
  AgentesService,
} from '../../../../shared/services/agentes.service';
import { IngenieroService } from '../../../../shared/services/ingeniero.service';
import { IngenieroCambios } from './ingeniero-cambios';
import { ToastService } from '../../../../shared/services/toast.service';
import { formatTimestampDisplay } from '../../../../shared/utils/fecha.util';
import { presentarError } from '../../../../shared/utils/friendly-error.util';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { Icon } from '../../../../shared/ui/icon/icon';
import { IconName } from '../../../../shared/ui/icon/icons';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { EstadoPulseDirective } from '../../../../shared/motion/estado-pulse.directive';
import { Paginador } from '../../../../shared/components/paginador/paginador';

const ESTADO_LABEL: Record<AgenteEstado, string> = {
  observando: 'Observando',
  trabajando: 'Trabajando',
  esperando_ok: 'Espera tu OK',
  error: 'Tiene un error',
  inactivo: 'Sin conexión',
};

// DH16 — solo vigía (cada 5 min) y cronista (6:30pm RD) corren por cron/schedule
// propio hoy; capataz/soporte/auditor/escriba son A DEMANDA (se disparan a mano
// o por un workflow externo), así que "Sin conexión" era engañoso: un agente a
// demanda sin eventos recientes no está roto, simplemente no lo han llamado.
const AGENTE_HORARIO: Record<AgenteClave, string | null> = {
  vigia: 'Cada 5 minutos',
  cronista: 'Diario, 6:30 p. m.',
  capataz: null,
  soporte: null,
  auditor: null,
  escriba: null,
  // EA3 — el Ingeniero arma su cola cada 15 min y barre el código martes y viernes; el Guardián revisa a demanda.
  ingeniero: 'Cada 15 minutos (+ barrido mar y vie)',
  guardian: null,
  // ED F8 — agentes de ámbito (Flota / Inventario)
  vigia_flota: 'Cada 10 minutos',
  auditor_combustible: 'Diario, 6:00 a. m.',
  vigia_almacen: 'Cada 10 minutos',
  conciliador_odoo: 'Diario, 6:30 a. m.',
  resumen_raykler: 'Diario, 7:00 a. m.',
};

/** Un vistazo rápido a qué hace cada agente, sin depender de leer su nombre. */
const ICONO_AGENTE: Record<AgenteClave, IconName> = {
  vigia: 'eye',
  capataz: 'wrench',
  soporte: 'message-circle',
  auditor: 'shield',
  escriba: 'code',
  cronista: 'file-text',
  ingeniero: 'code',
  guardian: 'shield',
  vigia_flota: 'truck',
  auditor_combustible: 'search',
  vigia_almacen: 'eye',
  conciliador_odoo: 'link',
  resumen_raykler: 'file-text',
};

/**
 * F5 (ronda DF) — "Tecnología › Agentes": oficina isométrica 2D (SVG propio,
 * sin librería) con los 6 agentes + panel de hallazgos/acciones/aprobaciones +
 * informe diario del Cronista.
 *
 * Honestidad de alcance: no tuvimos acceso visual al mockup aprobado (el board
 * DF2/DF3 vive en un artifact de claude.ai que no renderiza para herramientas
 * automáticas) — esta es una implementación simple fiel a la especificación de
 * texto, no una réplica del diseño. Compararla contra el mockup real y pedir
 * ajustes visuales es trabajo pendiente de Xaviel.
 */
@Component({
  selector: 'app-oficina-agentes',
  imports: [TranslatePipe, Icon, ErrorState, EstadoPulseDirective, DecimalPipe, Paginador, IngenieroCambios, RouterLink],
  templateUrl: './oficina-agentes.html',
  styleUrl: './oficina-agentes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class OficinaAgentes implements OnInit, OnDestroy {
  private service = inject(AgentesService);
  private ingeniero = inject(IngenieroService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);
  private sanitizer = inject(DomSanitizer);

  /** DH17 — render real del informe (antes `<pre>` con el markdown crudo). */
  informeHtml = computed<SafeHtml | null>(() => {
    const md = this.informeHoy()?.contenido_md;
    return md ? this.sanitizer.bypassSecurityTrustHtml(renderMarkdownSimple(md)) : null;
  });

  readonly estadoLabel = ESTADO_LABEL;
  readonly iconoAgente = (clave: AgenteClave): IconName => ICONO_AGENTE[clave] ?? 'circle';
  readonly formatTs = formatTimestampDisplay;

  /** EA3 — pestañas: la oficina de siempre o «Cambios del Ingeniero». */
  private route = inject(ActivatedRoute);
  pestana = signal<'oficina' | 'ingeniero'>('oficina');
  loading = signal(true);
  error = signal<unknown>(null);
  decidiendo = signal<string | null>(null);
  ejecutando = signal<AgenteClave | null>(null);
  notaAjuste = signal<Record<string, string>>({});
  enviandoInforme = signal(false);

  agentes = this.service.agentes;
  eventosPorAgente = this.service.eventosPorAgente;
  hallazgosHoy = this.service.hallazgosHoy;
  accionesHoy = this.service.accionesHoy;
  aprobacionesPendientes = this.service.aprobacionesPendientes;
  informeHoy = this.service.informeHoy;
  costoIaHoy = this.service.costoIaHoy;

  /** F6 — porcentaje del tope diario de IA ya consumido (0-100, tope mínimo 1 para evitar /0). */
  costoIaPct = computed(() => {
    const c = this.costoIaHoy();
    if (!c || c.topeDiario <= 0) return 0;
    return Math.min(100, Math.round((c.costoHoy / c.topeDiario) * 100));
  });

  /** >30 min sin evento = "sin conexión" visual, aunque la tabla diga otra cosa. */
  estadoVisual = (agenteId: string): AgenteEstado => {
    const ev = this.eventosPorAgente()[agenteId];
    if (!ev) return 'inactivo';
    const minutos = (Date.parse(ev.creado_en) - Date.now()) / -60000;
    if (minutos > 30) return 'inactivo';
    return ev.estado;
  };

  resumenAgente = (agenteId: string): string | null => this.eventosPorAgente()[agenteId]?.resumen ?? null;

  /** DH16 — horario real (o null si es a demanda); para "Última / próxima ejecución". */
  horarioAgente = (clave: AgenteClave): string | null => AGENTE_HORARIO[clave] ?? null;

  /** DH16 — etiqueta honesta: "A demanda" en vez de "Sin conexión" para quien no tiene cron. */
  estadoLabelMostrar = (agente: Agente): string => {
    const estado = this.estadoVisual(agente.id);
    if (estado === 'inactivo' && !this.horarioAgente(agente.clave)) return 'A demanda';
    return this.estadoLabel[estado];
  };

  /** EA3 — contador junto al estado: tareas en curso del Ingeniero / en revisión del Guardián. */
  contadorAgente = (clave: AgenteClave): string | null => {
    if (clave === 'ingeniero') return `${this.ingeniero.activas()} ${this.i18n.t('tareas en curso')}`;
    if (clave === 'guardian') return `${this.ingeniero.enRevision()} ${this.i18n.t('en revisión')}`;
    return null;
  };

  esperandoOk = (agente: Agente): AgenteAprobacion | undefined =>
    agente.nivel_max === 3
      ? this.aprobacionesPendientes().find((a) => a.agente_id === agente.id)
      : undefined;

  totalHoy = computed(
    () => this.hallazgosHoy().length + this.accionesHoy().length + this.aprobacionesPendientes().length,
  );

  // DH21 — paginación de los 3 paneles (antes mostraban todas las filas juntas).
  pagHallazgos = signal(1);
  tamHallazgos = signal(10);
  pagAcciones = signal(1);
  tamAcciones = signal(10);
  pagAprobaciones = signal(1);
  tamAprobaciones = signal(10);
  hallazgosPagina = computed(() => this.hallazgosHoy().slice((this.pagHallazgos() - 1) * this.tamHallazgos(), this.pagHallazgos() * this.tamHallazgos()));
  accionesPagina = computed(() => this.accionesHoy().slice((this.pagAcciones() - 1) * this.tamAcciones(), this.pagAcciones() * this.tamAcciones()));
  aprobacionesPagina = computed(() => this.aprobacionesPendientes().slice((this.pagAprobaciones() - 1) * this.tamAprobaciones(), this.pagAprobaciones() * this.tamAprobaciones()));

  async ngOnInit(): Promise<void> {
    // EH4 — atajo «Darle una tarea al Ingeniero» abre directo la pestaña del Ingeniero
    if (this.route.snapshot.queryParamMap.get('pestana') === 'ingeniero') this.pestana.set('ingeniero');
    await this.cargar();
    // EA3 — alimenta los contadores de la oficina; si falla (p. ej. migración aún no aplicada) la oficina sigue igual.
    void this.ingeniero.cargar().catch(() => undefined);
    void this.service.cargarUltimasCorridas();
    this.service.escuchar(() => void this.service.cargar());
  }

  ngOnDestroy(): void {
    this.service.detener();
  }

  async cargar(): Promise<void> {
    this.loading.set(true);
    this.error.set(null);
    try {
      await this.service.cargar();
    } catch (e) {
      this.error.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  /** EH5 — «Última corrida en el servidor: hace X min». Null si el agente no tiene job o aún no corrió. */
  ultimaCorrida = (clave: AgenteClave): string | null => {
    const c = this.service.corridaDe(clave);
    if (!c?.ultima_ok) return null;
    const min = Math.max(0, Math.round((Date.now() - new Date(c.ultima_ok).getTime()) / 60000));
    const cuando = min < 1 ? this.i18n.t('hace un momento')
      : min < 60 ? this.i18n.t('hace {n} min', { n: min })
      : min < 1440 ? this.i18n.t('hace {n} h', { n: Math.round(min / 60) })
      : this.i18n.t('hace {n} d', { n: Math.round(min / 1440) });
    return `${this.i18n.t('Última corrida en el servidor')}: ${cuando}`;
  };

  /** EH1 — agentes que corren solos y no se pueden lanzar a mano. */
  correSoloEnServidor = (clave: AgenteClave): boolean => !this.service.puedeEjecutarse(clave) && !!this.service.corridaDe(clave);

  /** DH16 — solo tiene sentido en agentes a demanda (sin horario fijo). */
  puedeEjecutarAhora = (clave: AgenteClave): boolean => !this.horarioAgente(clave) && this.service.puedeEjecutarse(clave);

  async ejecutarAhora(agente: Agente): Promise<void> {
    if (this.ejecutando()) return;
    this.ejecutando.set(agente.clave);
    try {
      await this.service.ejecutarAhora(agente.clave);
      this.toast.success(this.i18n.t('Ejecutado'), `${agente.nombre} corrió y registró lo que encontró.`);
      await this.service.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo ejecutar'), presentarError(e, { pantalla: 'Agentes', accion: 'ejecutar el agente' }).mensajeUsuario);
    } finally {
      this.ejecutando.set(null);
    }
  }

  async deshacer(accionId: string): Promise<void> {
    try {
      await this.service.deshacerAccion(accionId);
      this.toast.success(this.i18n.t('Deshecho'), 'La acción quedó marcada como deshecha.');
      await this.service.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo deshacer'), presentarError(e, { pantalla: 'la acción', accion: 'deshacer la acción' }).mensajeUsuario);
    }
  }

  async decidir(aprobacionId: string, decision: 'aprobada' | 'ajuste' | 'descartada'): Promise<void> {
    this.decidiendo.set(aprobacionId);
    try {
      const nota = decision === 'ajuste' ? this.notaAjuste()[aprobacionId] : undefined;
      await this.service.decidirAprobacion(aprobacionId, decision, nota);
      if (decision === 'aprobada') {
        this.toast.success(
          this.i18n.t('Aprobada para dev'),
          'Esto NO mezcla a dev automáticamente — todavía te falta hacer el merge del PR en GitHub.',
        );
      } else {
        this.toast.info(decision === 'ajuste' ? 'Ajuste pedido' : 'Descartada');
      }
      await this.service.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo decidir'), presentarError(e, { pantalla: 'la aprobación', accion: 'decidir la aprobación' }).mensajeUsuario);
    } finally {
      this.decidiendo.set(null);
    }
  }

  setNota(aprobacionId: string, valor: string): void {
    this.notaAjuste.update((m) => ({ ...m, [aprobacionId]: valor }));
  }

  async enviarInforme(): Promise<void> {
    const informe = this.informeHoy();
    if (!informe) return;
    this.enviandoInforme.set(true);
    try {
      await this.service.enviarInformeDiario(informe.id);
      this.toast.success(this.i18n.t('Informe enviado'), 'Dirección recibió el resumen del día.');
      await this.service.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo enviar'), presentarError(e, { pantalla: 'el informe', accion: 'enviar el informe' }).mensajeUsuario);
    } finally {
      this.enviandoInforme.set(false);
    }
  }
}
