import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { AgentePersonalService } from '../../../shared/services/agente-personal.service';
import { AgenteContadores } from '../../../shared/models/agente-personal.model';
import { Icon } from '../../../shared/ui/icon/icon';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';

/**
 * EK1 — tarjeta de Inicio «Mi agente»: lo que tu agente tiene pendiente, con enlace a /mi-agente. Sin gate de módulo
 * (todo usuario autenticado). Si la carga falla o la persona aún no tiene agente, no pinta nada (no es un error de la
 * pantalla de Inicio).
 */
@Component({
  selector: 'app-mi-agente-resumen',
  imports: [RouterLink, Icon, TranslatePipe],
  templateUrl: './mi-agente-resumen.html',
  styleUrl: './mi-agente-resumen.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiAgenteResumen implements OnInit {
  private service = inject(AgentePersonalService);

  contadores = signal<AgenteContadores | null>(null);
  pausado = signal(false);

  /** Frase corta con lo más urgente (atrasadas > preguntas > por entregar > recordatorios). */
  mensaje = computed(() => {
    const c = this.contadores();
    if (!c) return '';
    if (c.atrasadas > 0) return c.atrasadas === 1 ? 'Tienes 1 entrega atrasada.' : 'Tienes {n} entregas atrasadas.';
    if (c.preguntas > 0) return c.preguntas === 1 ? 'Alguien te hizo 1 pregunta.' : 'Alguien te hizo {n} preguntas.';
    if (c.por_entregar > 0) return c.por_entregar === 1 ? 'Te toca entregar 1 cosa.' : 'Te toca entregar {n} cosas.';
    if (c.recordatorios > 0) return c.recordatorios === 1 ? 'Tienes 1 recordatorio.' : 'Tienes {n} recordatorios.';
    return 'Todo al día.';
  });

  cantidad = computed(() => {
    const c = this.contadores();
    if (!c) return 0;
    return c.atrasadas || c.preguntas || c.por_entregar || c.recordatorios || 0;
  });

  alerta = computed(() => (this.contadores()?.atrasadas ?? 0) > 0);

  async ngOnInit() {
    try {
      const p = await this.service.panel();
      if (p?.agente) {
        this.contadores.set(p.contadores);
        this.pausado.set(p.agente.pausado);
      }
    } catch {
      /* sin tarjeta: la pantalla de Inicio no debe mostrar errores por esto */
    }
  }
}
