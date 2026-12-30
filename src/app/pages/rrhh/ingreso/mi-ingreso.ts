import { ChangeDetectionStrategy, Component } from '@angular/core';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { IngresoChecklist } from './ingreso-checklist';

/** EO2-h — «Tu ingreso»: cada quien ve lo suyo y marca «visto» las herramientas. Sin gate de módulo (la RPC filtra). */
@Component({
  selector: 'app-mi-ingreso',
  imports: [TranslatePipe, IngresoChecklist],
  templateUrl: './mi-ingreso.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiIngreso {}
