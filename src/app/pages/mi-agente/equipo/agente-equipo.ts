import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { Router } from '@angular/router';
import { AgenteEquipoDetalle, AgenteEquipoEntrega, AgenteEquipoFila } from '../../../../shared/models/agente-personal.model';
import { AgentePersonalService } from '../../../../shared/services/agente-personal.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { Badge } from '../../../../shared/ui/badge/badge';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { errorMessage } from '../../../../shared/utils/friendly-error.util';
import { formatFechaHoraDisplay } from '../../../../shared/utils/fecha.util';

/**
 * EK1 — pestaña «Mi equipo» (solo jefes: `agente_mi_equipo()` devuelve filas). Muestra cumplimiento de entregables y
 * preguntas sin respuesta; nunca texto libre de recordatorios ni de conversaciones de nadie.
 * EN3 — tocar a una persona abre el panel con lo que tiene atrasado y lo de hoy.
 */
@Component({
  selector: 'app-agente-equipo',
  imports: [Badge, FormDrawer, StaggerDirective, TranslatePipe],
  templateUrl: './agente-equipo.html',
  styleUrl: './agente-equipo.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgenteEquipoTabla {
  private service = inject(AgentePersonalService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);
  private router = inject(Router);

  filas = input.required<AgenteEquipoFila[]>();
  /** EO1 — abrir directamente a esta persona (desde la Oficina 3D). */
  abrirUsuario = input<string | null>(null);
  abrirConsumido = output<void>();

  constructor() {
    effect(() => {
      const fila = this.filas().find((f) => f.usuario_id === this.abrirUsuario());
      if (fila) untracked(() => { void this.abrir(fila); this.abrirConsumido.emit(); });
    });
  }

  abierta = signal<AgenteEquipoFila | null>(null);
  detalle = signal<AgenteEquipoDetalle | null>(null);
  cargando = signal(false);
  errorDetalle = signal('');
  enviando = signal(false);

  readonly fechaHora = formatFechaHoraDisplay;

  async abrir(f: AgenteEquipoFila) {
    this.abierta.set(f);
    this.detalle.set(null);
    this.errorDetalle.set('');
    this.cargando.set(true);
    try {
      const d = await this.service.equipoDetalle(f.usuario_id);
      // Si mientras tanto se tocó a otra persona, esta respuesta ya no aplica.
      if (this.abierta()?.usuario_id !== f.usuario_id) return;
      this.detalle.set(d);
      if (!d) this.errorDetalle.set(this.i18n.t('No hay detalle para esta persona.'));
    } catch {
      this.errorDetalle.set(this.i18n.t('No se pudo cargar el detalle. Intenta de nuevo.'));
    } finally {
      this.cargando.set(false);
    }
  }

  cerrar() {
    this.abierta.set(null);
    this.detalle.set(null);
  }

  /** «hace 3 días» / «hace 2 h» / «vence hoy 9:00». */
  haceCuanto(e: AgenteEquipoEntrega, ahora = new Date()): string {
    if (!e.vence_at) return '';
    const horas = Math.floor((ahora.getTime() - new Date(e.vence_at).getTime()) / 3_600_000);
    if (horas < 0) return '';
    if (horas < 24) return this.i18n.t('hace {n} h', { n: horas });
    const dias = Math.floor(horas / 24);
    return dias === 1 ? this.i18n.t('hace 1 día') : this.i18n.t('hace {n} días', { n: dias });
  }

  async recordar(d: AgenteEquipoDetalle) {
    if (this.enviando() || d.recordado_hoy) return;
    this.enviando.set(true);
    try {
      const nombres = [...new Set([...d.atrasadas, ...d.hoy].map((e) => e.nombre))].join(', ');
      await this.service.recordarEquipo(d.usuario_id, this.i18n.t('Tienes pendiente: {lista}. ¿Puedes completarlo?', { lista: nombres }));
      this.detalle.set({ ...d, recordado_hoy: true });
      this.toast.success(this.i18n.t('Recordatorio enviado'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo recordar'), errorMessage(e));
    } finally {
      this.enviando.set(false);
    }
  }

  escribir(usuarioId: string) {
    void this.router.navigate(['/mensajes'], { queryParams: { dm: usuarioId } });
  }
}
