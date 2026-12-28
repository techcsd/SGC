import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TarjetaInforme as Datos } from '../../../../shared/models/mensaje.model';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { parsearMarkdown } from '../../../../shared/utils/mensaje-markdown.util';

/** EM13 — informe del agente: números grandes, lo que necesita atención con «Ir» y el detalle plegado. */
@Component({
  selector: 'app-tarjeta-informe',
  imports: [TranslatePipe],
  templateUrl: './tarjeta-informe.html',
  styleUrl: './tarjeta-informe.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TarjetaInforme {
  private router = inject(Router);

  tarjeta = input.required<Datos>();
  detalle = input('');
  abierto = signal(false);
  bloques = computed(() => (this.abierto() ? parsearMarkdown(this.detalle()) : []));

  ir(ruta: string) {
    // Solo rutas internas de la app.
    if (ruta.startsWith('/') && !ruta.startsWith('//')) void this.router.navigateByUrl(ruta);
  }
}
