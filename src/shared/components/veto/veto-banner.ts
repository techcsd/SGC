import { Component, ChangeDetectionStrategy, input } from '@angular/core';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { VetoCategoria, vetoCategoriaLabel } from '../../models/veto-personal.model';
import { formatFechaHumana } from '../../utils/fecha.util';

/** ED — banner de alerta con el motivo del veto (cada vez que se ve la alerta, se puede leer el porqué). */
@Component({
  selector: 'app-veto-banner',
  imports: [TranslatePipe],
  templateUrl: './veto-banner.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class VetoBanner {
  categoria = input.required<VetoCategoria>();
  motivo = input.required<string>();
  vetadoPor = input<string | null>(null);
  vetadoAt = input<string | null>(null);
  /** Título opcional (p. ej. nombre de la persona en listas). */
  titulo = input<string | null>(null);

  readonly label = vetoCategoriaLabel;
  readonly fecha = formatFechaHumana;
}
