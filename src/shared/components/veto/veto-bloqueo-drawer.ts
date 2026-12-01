import { Component, ChangeDetectionStrategy, input, output } from '@angular/core';
import { FormDrawer } from '../form-drawer/form-drawer';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { VetoCategoria, vetoCategoriaLabel } from '../../models/veto-personal.model';

/** ED — «Persona vetada — no se puede registrar»: motivo y a quién contactar. */
@Component({
  selector: 'app-veto-bloqueo-drawer',
  imports: [FormDrawer, TranslatePipe],
  templateUrl: './veto-bloqueo-drawer.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VetoBloqueoDrawer {
  open = input<boolean>(false);
  nombre = input<string>('');
  categoria = input<VetoCategoria | null>(null);
  motivo = input<string | null>(null);
  closed = output<void>();
  readonly label = vetoCategoriaLabel;
}
