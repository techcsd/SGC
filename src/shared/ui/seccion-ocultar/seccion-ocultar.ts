import { ChangeDetectionStrategy, Component, inject, input } from '@angular/core';
import { DashboardSeccionesService } from '../../services/dashboard-secciones.service';
import { SeccionDashboardId } from '../../utils/dashboard-secciones.util';
import { TranslatePipe } from '../../i18n/translate.pipe';

/** EC2 — botón «Ocultar» de una sección del Dashboard (ojo tachado + texto). La sección reaparece desde «Secciones ocultas». */
@Component({
  selector: 'app-seccion-ocultar',
  imports: [TranslatePipe],
  templateUrl: './seccion-ocultar.html',
  styleUrl: './seccion-ocultar.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class SeccionOcultar {
  private secciones = inject(DashboardSeccionesService);
  seccion = input.required<SeccionDashboardId>();
  /** Nombre de la sección para lectores de pantalla («Ocultar Pulso de obras»). */
  titulo = input<string>('');

  ocultar() {
    void this.secciones.ocultar(this.seccion());
  }
}
