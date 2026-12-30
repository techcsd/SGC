import {
  Component, ChangeDetectionStrategy, ElementRef, NgZone, OnDestroy, computed, effect, inject, input, linkedSignal, output, signal, untracked, viewChild, ViewEncapsulation,
} from '@angular/core';
import { Router } from '@angular/router';
import type { AgentePanel, AgenteEquipoFila } from '../../../shared/models/agente-personal.model';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { SupabaseService } from '../../core/services/supabase.service';
import { AgentePersonalService } from '../../../shared/services/agente-personal.service';
import { ToastService } from '../../../shared/services/toast.service';
import { errorMessage } from '../../../shared/utils/friendly-error.util';
import { detectarCapacidad } from '../tecnologia/oficina-3d/oficina-3d.capacidad';
import { ETIQUETA_ESTADO } from '../tecnologia/oficina-3d/oficina-3d.theme';
import type { EscenaHandle, TextosEscena } from '../tecnologia/oficina-3d/oficina-3d.escena';
import type { EstadoEscritorio } from '../tecnologia/oficina-3d/oficina-3d.reductor';
import { armarOficinaPersonal } from './oficina-personal.util';

const ESTADOS: EstadoEscritorio[] = ['reposo', 'trabajando', 'esperando', 'bloqueado', 'pausado'];

/**
 * EM2 — «Oficina 3D» de Mi agente: reutiliza la escena de la Oficina de Tecnología en modo personal (tu escritorio + los agentes con los
 * que tienes algo abierto). three.js se carga perezoso SOLO al montar este componente. Calidad automática: sin WebGL, o con menos de
 * 10 fps sostenidos, avisa al padre (`lento`) para volver a la Lista.
 */
@Component({
  selector: 'app-mi-agente-3d',
  imports: [TranslatePipe],
  templateUrl: './mi-agente-3d.html',
  styleUrl: './mi-agente-3d.scss',
  encapsulation: ViewEncapsulation.None, // EO1 — las etiquetas de three.js se crean fuera de la plantilla
  host: { '(document:keydown.escape)': 'seleccion.set(null)' },
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiAgente3d implements OnDestroy {
  private zone = inject(NgZone);
  private router = inject(Router);
  private i18n = inject(I18nService);
  private supabase = inject(SupabaseService);
  private agentes = inject(AgentePersonalService);
  private toast = inject(ToastService);

  panel = input.required<AgentePanel | null>();
  miId = input.required<string>();
  miNombre = input<string>('');
  equipo = input<AgenteEquipoFila[]>([]);
  /** El equipo no da para 3D (sin WebGL o < 10 fps): el padre vuelve a la Lista. */
  lento = output<void>();
  /** EO1 — «Ver detalle en Mi equipo»: el padre cambia de pestaña y abre a esa persona. */
  verEquipo = output<string>();

  private lienzo = viewChild<ElementRef<HTMLElement>>('lienzo');
  cargando = signal(true);
  seleccion = signal<string | null>(null);
  private escena = signal<EscenaHandle | null>(null);
  private montando = false;
  private destruido = false;
  private fpsReportado = false;

  private oficina = computed(() => armarOficinaPersonal(this.panel(), this.miId(), this.miNombre(), this.equipo()));
  seleccionado = computed(() => {
    const id = this.seleccion();
    return id ? this.oficina().detalle[id] ?? null : null;
  });

  // ── EO1 — acciones del panel ──
  private panelEl = viewChild<ElementRef<HTMLElement>>('panelEl');
  enviando = signal(false);
  private recordados = signal<ReadonlySet<string>>(new Set());
  yaRecordado = computed(() => this.recordados().has(this.seleccionado()?.usuarioId ?? ''));
  /** Mensaje editable: se prellena al elegir un escritorio y no se pisa si el panel se refresca. */
  mensaje = linkedSignal({ source: this.seleccion, computation: () => untracked(() => this.mensajeInicial()) });

  private mensajeInicial(): string {
    const s = this.seleccionado();
    if (s?.tipo === 'pregunta') return this.i18n.t('¿Pudiste ver lo que te pregunté?');
    if (s?.tipo !== 'equipo') return '';
    if (s.atrasadas === 1) return this.i18n.t('Tienes 1 entrega atrasada. ¿Puedes completarla?');
    if (s.atrasadas > 1) return this.i18n.t('Tienes {n} entregas atrasadas. ¿Puedes ponerte al día?', { n: s.atrasadas });
    return this.i18n.t('¿Puedes ponerme al día con lo que tienes pendiente?');
  }

  private marcarRecordado(usuarioId: string): void {
    this.recordados.update((r) => new Set(r).add(usuarioId));
  }

  async recordar(usuarioId: string): Promise<void> {
    const texto = this.mensaje().trim();
    if (!texto || this.enviando() || this.recordados().has(usuarioId)) return;
    this.enviando.set(true);
    try {
      await this.agentes.recordarEquipo(usuarioId, texto);
      this.marcarRecordado(usuarioId);
      this.toast.success(this.i18n.t('Recordatorio enviado'));
    } catch (e: unknown) {
      // 22023 también cubre otras validaciones: solo el «1 al día» deshabilita el botón.
      if ((e as { code?: string })?.code === '22023' && errorMessage(e).includes('Ya se le recordó hoy')) this.marcarRecordado(usuarioId);
      else this.toast.errorFrom(e, this.i18n.t('No se pudo recordar'));
    } finally {
      this.enviando.set(false);
    }
  }

  async insistir(usuarioId: string): Promise<void> {
    const texto = this.mensaje().trim();
    if (!texto || this.enviando()) return;
    this.enviando.set(true);
    try {
      await this.agentes.solicitudCrear(usuarioId, texto);
      this.toast.success(this.i18n.t('Pregunta enviada'));
      this.seleccion.set(null);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo enviar la pregunta'));
    } finally {
      this.enviando.set(false);
    }
  }

  escribir(usuarioId: string): void {
    void this.router.navigate(['/mensajes'], { queryParams: { dm: usuarioId } });
  }

  constructor() {
    effect(() => {
      const el = this.panelEl()?.nativeElement;
      if (this.seleccion() && el) untracked(() => el.focus());
    });
    effect(() => {
      const el = this.lienzo()?.nativeElement;
      untracked(() => { if (el && !this.escena() && !this.montando) void this.montar(el); });
    });
    effect(() => {
      const e = this.escena();
      const o = this.oficina();
      if (e) untracked(() => e.actualizar({ escritorios: o.vistas, tablero: { reportes: 0, dev: 0, prod: 0 }, mesaN: 0, ticker: null }));
    });
    effect(() => {
      const e = this.escena();
      const s = this.seleccion();
      if (e) untracked(() => e.seleccionar(s));
    });
  }

  private textos(): TextosEscena {
    const t = (s: string) => this.i18n.t(s);
    const o = this.oficina();
    return {
      tableroTitulo: t('Tu oficina'), reportes: '', dev: '', prod: '', sinEventos: t('Sin novedades'), tuMesa: t('Tu mesa'),
      mesaN: () => '',
      estados: Object.fromEntries(ESTADOS.map((e) => [e, t(ETIQUETA_ESTADO[e])])) as Record<EstadoEscritorio, string>,
      nombres: Object.fromEntries(o.defs.map((d) => [d.id, d.nombre])),
      pantalla: { reposo: t('Sin tareas'), trabajando: '', esperando: t('Esperando…'), bloqueado: t('Necesito ayuda'), pausado: t('Pausado') },
      pausaTotal: t('Pausa total activa'),
    };
  }

  private async montar(el: HTMLElement): Promise<void> {
    this.montando = true;
    const cap = detectarCapacidad();
    if (!cap.webgl) { this.cargando.set(false); this.lento.emit(); return; }
    try {
      const handle = await this.zone.runOutsideAngular(async () => {
        const { crearEscena } = await import('../tecnologia/oficina-3d/oficina-3d.escena');
        return crearEscena({
          host: el, textos: this.textos(), noche: false, sombras: !cap.lento, particulas: false,
          calidad: cap.lento || cap.movil ? 'baja' : 'alta', auto: true, menosMovimiento: cap.menosMovimiento,
          escritorios: this.oficina().defs,
          onSeleccion: (id) => this.zone.run(() => this.seleccion.set(id)),
          onCalidad: () => undefined,
          onFps: (fps) => this.zone.run(() => this.alMedirFps(fps)),
          onContextoPerdido: () => this.zone.run(() => this.lento.emit()),
        });
      });
      if (this.destruido) handle.dispose(); else this.escena.set(handle);
    } catch {
      this.lento.emit();
    } finally {
      this.montando = false;
      this.cargando.set(false);
    }
  }

  /** EM2/EM-H3 — con menos de 10 fps medios, la lista; y se reporta UNA sola vez por sesión. */
  private alMedirFps(fps: number): void {
    if (this.fpsReportado) return;
    this.fpsReportado = true;
    if (fps < 30) {
      void this.supabase.client.rpc('report_app_error', {
        p_error_type: 'other', p_message: `oficina3d_fps: ${fps.toFixed(1)} fps (ámbito personal)`, p_stack: null, p_context: { url: location.pathname, ambito: 'personal' },
        p_device_brand: null, p_device_model: 'Navegador', p_os_version: navigator.userAgent.slice(0, 60), p_app_version: null, p_platform: 'web', p_source: 'web',
      }).then(() => undefined, () => undefined);
    }
    if (fps < 10) this.lento.emit();
  }

  ir(ruta: string): void {
    void this.router.navigateByUrl(ruta);
  }

  ngOnDestroy(): void {
    this.destruido = true;
    const e = this.escena();
    if (e) { this.escena.set(null); e.dispose(); }
  }
}
