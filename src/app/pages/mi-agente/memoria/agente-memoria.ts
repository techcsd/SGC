import { ChangeDetectionStrategy, Component, OnInit, inject, input, signal } from '@angular/core';
import { AgentePersonalService } from '../../../../shared/services/agente-personal.service';
import { AgenteMemoria } from '../../../../shared/models/agente-personal.model';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { Icon } from '../../../../shared/ui/icon/icon';

/**
 * EK1 — «Lo que recuerda de ti»: lista y borrado de `assistant_memory` (la RLS deja a cada quien solo la suya; el borrado
 * además filtra por usuario_id). AT11: lo que el asistente guarda de la persona se puede ver y borrar.
 */
@Component({
  selector: 'app-agente-memoria',
  imports: [TranslatePipe, Icon],
  templateUrl: './agente-memoria.html',
  styleUrl: './agente-memoria.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgenteMemoriaLista implements OnInit {
  private service = inject(AgentePersonalService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  miId = input.required<string>();
  items = signal<AgenteMemoria[]>([]);
  cargando = signal(true);
  fallo = signal(false);
  borrando = signal<string | null>(null);

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    this.fallo.set(false);
    try {
      this.items.set(await this.service.memoria(this.miId()));
    } catch {
      // Estado honesto sin jerga técnica; el detalle ya queda en el reporte de errores de la pantalla principal.
      this.fallo.set(true);
    } finally {
      this.cargando.set(false);
    }
  }

  async borrar(m: AgenteMemoria) {
    if (this.borrando()) return;
    this.borrando.set(m.id);
    try {
      await this.service.memoriaBorrar(m.id, this.miId());
      this.items.update((l) => l.filter((x) => x.id !== m.id));
      this.toast.success(this.i18n.t('Se borró de la memoria'));
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo borrar'));
    } finally {
      this.borrando.set(null);
    }
  }
}
