import { Component, ChangeDetectionStrategy, inject, input, output, signal, computed, effect } from '@angular/core';
import { FormDrawer } from '../form-drawer/form-drawer';
import { ErrorState } from '../../ui/error-state/error-state';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { VetoPersonalService } from '../../services/veto-personal.service';
import { VETO_CATEGORIAS, VETO_MOTIVO_MIN, VetoCategoria } from '../../models/veto-personal.model';

/**
 * ED — diálogo de «Vetar» (categoría + motivo obligatorio ≥15) y «Levantar veto» (motivo obligatorio).
 * Sin CSS propio: reutiliza sgc-field / sgc-input / sgc-btn y el form-drawer.
 */
@Component({
  selector: 'app-veto-accion-drawer',
  imports: [FormDrawer, ErrorState, TranslatePipe],
  templateUrl: './veto-accion-drawer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VetoAccionDrawer {
  private service = inject(VetoPersonalService);

  open = input<boolean>(false);
  modo = input<'vetar' | 'levantar'>('vetar');
  nombre = input<string>('');
  /** Ficha de personal a vetar (modo vetar). */
  personalId = input<string | null>(null);
  /** Veto a levantar (modo levantar). */
  vetoId = input<string | null>(null);
  closed = output<void>();
  hecho = output<void>();

  readonly categorias = VETO_CATEGORIAS;
  readonly minimo = VETO_MOTIVO_MIN;
  categoria = signal<VetoCategoria>('otro');
  motivo = signal('');
  saving = signal(false);
  error = signal<unknown>(null);

  largo = computed(() => this.motivo().trim().length);
  valido = computed(() => this.largo() >= VETO_MOTIVO_MIN);

  constructor() {
    // Al abrir: formulario limpio.
    effect(() => {
      if (this.open()) {
        this.motivo.set('');
        this.categoria.set('otro');
        this.error.set(null);
      }
    });
  }

  async confirmar() {
    if (!this.valido() || this.saving()) return;
    this.saving.set(true);
    this.error.set(null);
    try {
      if (this.modo() === 'vetar') {
        const id = this.personalId();
        if (!id) return;
        await this.service.vetar(id, this.categoria(), this.motivo().trim());
      } else {
        const id = this.vetoId();
        if (!id) return;
        await this.service.levantar(id, this.motivo().trim());
      }
      this.hecho.emit();
    } catch (e) {
      this.error.set(e);
    } finally {
      this.saving.set(false);
    }
  }
}
