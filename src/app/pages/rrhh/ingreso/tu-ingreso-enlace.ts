import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RrhhIngresoService } from '../../../../shared/services/rrhh-ingreso.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';

/** EO2-h — entrada a «Tu ingreso» desde Configuración › Cuenta; solo si la persona tiene uno abierto. */
@Component({
  selector: 'app-tu-ingreso-enlace',
  imports: [RouterLink, TranslatePipe],
  templateUrl: './tu-ingreso-enlace.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TuIngresoEnlace implements OnInit {
  private ingresos = inject(RrhhIngresoService);
  hay = signal(false);

  async ngOnInit() {
    try {
      this.hay.set((await this.ingresos.detalle(null)).existe);
    } catch {
      // complementario: sin el enlace, la cuenta sigue igual
    }
  }
}
