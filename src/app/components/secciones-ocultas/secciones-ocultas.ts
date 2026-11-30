import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { DashboardSeccionesService } from '../../../shared/services/dashboard-secciones.service';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';

/** EC2 — fila «Secciones ocultas: [Mostrar Hoy en vivo] …» arriba del Dashboard. No ocupa lugar si no hay nada oculto. */
@Component({
  selector: 'app-secciones-ocultas',
  imports: [TranslatePipe],
  templateUrl: './secciones-ocultas.html',
  styleUrl: './secciones-ocultas.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeccionesOcultas {
  secciones = inject(DashboardSeccionesService);
}
