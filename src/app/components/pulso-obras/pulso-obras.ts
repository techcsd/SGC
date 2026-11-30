import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { SupabaseService } from '../../core/services/supabase.service';
import { UserService } from '../../core/services/user.service';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { DashboardSeccionesService } from '../../../shared/services/dashboard-secciones.service';
import { SeccionOcultar } from '../../../shared/ui/seccion-ocultar/seccion-ocultar';

interface ObraPulso {
  obra: string;
  reporto_hoy: boolean;
  dias_sin_reportar: number | null;
  estado: string;
}

/**
 * DF5-B — «Pulso de obras» (PROMPT 128, F6b): un anillo por obra que late en
 * naranja mientras falta el parte del día y se cierra en verde al llegar.
 * Reusa `sgc.bitacoras_cobertura_resumen()` (BJ1b) vía el envoltorio
 * `sgc.pulso_obras_hoy()` — no duplica el cálculo de cobertura.
 */
@Component({
  selector: 'app-pulso-obras',
  templateUrl: './pulso-obras.html',
  styleUrl: './pulso-obras.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [TranslatePipe, SeccionOcultar],
})
export class PulsoObrasComponent {
  private supabase = inject(SupabaseService);
  private user = inject(UserService);
  secciones = inject(DashboardSeccionesService);
  private pedido = false;

  puedeVer = computed(() =>
    this.user.hasRole('admin') || this.user.hasModulo('proyectos') || this.user.hasModulo('direccion')
    || this.user.hasModulo('bitacora'));

  obras = signal<ObraPulso[]>([]);
  cargando = signal(true);
  error = signal('');

  constructor() {
    // EC2 — oculta, la sección no pide nada; al mostrarla se carga (una sola vez).
    effect(() => {
      const quiere = this.puedeVer() && this.secciones.esVisible('pulso_obras');
      untracked(() => { if (quiere && !this.pedido) { this.pedido = true; void this.cargar(); } });
    });
  }

  private async cargar() {
    try {
      const { data, error } = await this.supabase.client.rpc('pulso_obras_hoy');
      if (error) throw new Error(error.message);
      this.obras.set((data ?? []) as ObraPulso[]);
    } catch {
      this.error.set('No se pudo cargar el pulso de obras.');
    } finally {
      this.cargando.set(false);
    }
  }
}
