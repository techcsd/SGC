import { ChangeDetectionStrategy, Component, inject, OnInit, signal } from '@angular/core';
import { Router } from '@angular/router';
import { RrhhIngresoService } from '../../../../shared/services/rrhh-ingreso.service';
import { IngresoResumen } from '../../../../shared/models/rrhh-ingreso.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import { IngresoChecklist } from './ingreso-checklist';

/** EO2 — RRHH › «Ingresos en curso». */
@Component({
  selector: 'app-rrhh-ingresos',
  imports: [FormDrawer, Skeleton, TranslatePipe, IngresoChecklist],
  templateUrl: './ingresos.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RrhhIngresos implements OnInit {
  private ingresos = inject(RrhhIngresoService);
  private router = inject(Router);

  lista = signal<IngresoResumen[]>([]);
  cargando = signal(true);
  error = signal('');
  incluirCompletados = signal(false);
  abierto = signal<IngresoResumen | null>(null);

  readonly formatFecha = formatFechaDisplay;

  ngOnInit() {
    void this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    this.error.set('');
    try {
      this.lista.set(await this.ingresos.listar(this.incluirCompletados()));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'No se pudieron cargar los ingresos.');
    } finally {
      this.cargando.set(false);
    }
  }

  alternarCompletados(valor: boolean) {
    this.incluirCompletados.set(valor);
    void this.cargar();
  }

  cerrar() {
    this.abierto.set(null);
    void this.cargar();
  }

  completarFicha(empleadoId: string) {
    void this.router.navigate(['/rrhh/empleados'], { queryParams: { editar: empleadoId } });
  }
}
