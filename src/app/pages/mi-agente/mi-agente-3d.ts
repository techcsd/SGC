import {
  Component, ChangeDetectionStrategy, ElementRef, NgZone, OnDestroy, computed, effect, inject, input, output, signal, untracked, viewChild,
} from '@angular/core';
import { Router } from '@angular/router';
import type { AgentePanel, AgenteEquipoFila } from '../../../shared/models/agente-personal.model';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { SupabaseService } from '../../core/services/supabase.service';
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
  template: `
    <div class="ma3d">
      <div #lienzo class="ma3d__lienzo" role="img" [attr.aria-label]="'Oficina 3D de tu agente' | t"></div>
      @if (cargando()) { <p class="ma3d__estado">{{ 'Cargando la oficina…' | t }}</p> }
      @if (seleccionado(); as s) {
        <aside class="ma3d__panel" role="region" [attr.aria-label]="s.titulo">
          <h3>{{ s.titulo }}</h3>
          <ul>@for (l of s.lineas; track $index) { <li>{{ l }}</li> }</ul>
          @if (s.ruta) { <button type="button" class="sgc-btn sgc-btn--primary sgc-btn--sm" (click)="ir(s.ruta)">{{ 'Ir al pendiente' | t }}</button> }
          <button type="button" class="sgc-btn sgc-btn--ghost sgc-btn--sm" (click)="seleccion.set(null)">{{ 'Cerrar' | t }}</button>
        </aside>
      }
    </div>
  `,
  styles: [`
    :host { display: block; }
    .ma3d { position: relative; border: 1px solid var(--border); border-radius: 14px; overflow: hidden; background: var(--surface); }
    .ma3d__lienzo { width: 100%; height: min(60vh, 520px); min-height: 320px; }
    .ma3d__estado { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; color: var(--text-2); }
    .ma3d__panel { position: absolute; right: 12px; top: 12px; width: min(300px, calc(100% - 24px)); background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 12px; display: grid; gap: 8px; box-shadow: var(--shadow-sm); animation: mv-k-panel-in 240ms var(--ease-salida, ease) both; h3 { margin: 0; font-size: 1rem; } ul { margin: 0; padding-left: 18px; font-size: 13px; } }
  `],
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiAgente3d implements OnDestroy {
  private zone = inject(NgZone);
  private router = inject(Router);
  private i18n = inject(I18nService);
  private supabase = inject(SupabaseService);

  panel = input.required<AgentePanel | null>();
  miId = input.required<string>();
  miNombre = input<string>('');
  equipo = input<AgenteEquipoFila[]>([]);
  /** El equipo no da para 3D (sin WebGL o < 10 fps): el padre vuelve a la Lista. */
  lento = output<void>();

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

  constructor() {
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
