import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { AgenteEquipoFila } from '../../../../shared/models/agente-personal.model';
import { Badge } from '../../../../shared/ui/badge/badge';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';

/**
 * EK1 — pestaña «Mi equipo» (solo jefes: `agente_mi_equipo()` devuelve filas). Muestra cumplimiento de entregables y
 * preguntas sin respuesta; nunca texto libre de recordatorios ni de conversaciones de nadie.
 */
@Component({
  selector: 'app-agente-equipo',
  imports: [Badge, StaggerDirective, TranslatePipe],
  templateUrl: './agente-equipo.html',
  styleUrl: './agente-equipo.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgenteEquipoTabla {
  filas = input.required<AgenteEquipoFila[]>();
}
