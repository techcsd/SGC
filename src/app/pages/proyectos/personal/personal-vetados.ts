import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ProyectosService, ObraRef } from '../../../../shared/services/proyectos.service';
import { VetoPersonalService } from '../../../../shared/services/veto-personal.service';
import { UserService } from '../../../core/services/user.service';
import { VetoListado, vetoCategoriaLabel } from '../../../../shared/models/veto-personal.model';
import { VetoAccionDrawer } from '../../../../shared/components/veto/veto-accion-drawer';
import { VetoBanner } from '../../../../shared/components/veto/veto-banner';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { formatFechaHumana } from '../../../../shared/utils/fecha.util';

/**
 * ED — Proyectos › Personal › Vetados. Lista de vetos con filtros (obra, estado), búsqueda,
 * motivo visible para quien ve personal, levantar veto (proyectos.vetos = operar) y export a Excel.
 */
@Component({
  selector: 'app-personal-vetados',
  imports: [FormsModule, RouterLink, VetoAccionDrawer, VetoBanner, Skeleton, ErrorState, TranslatePipe],
  templateUrl: './personal-vetados.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalVetados implements OnInit {
  private service = inject(VetoPersonalService);
  private proyectos = inject(ProyectosService);
  private userService = inject(UserService);
  protected i18n = inject(I18nService);

  readonly categoriaLabel = vetoCategoriaLabel;
  readonly fecha = formatFechaHumana;

  vetos = signal<VetoListado[]>([]);
  obras = signal<ObraRef[]>([]);
  estado = signal<'vigente' | 'levantado' | 'todos'>('vigente');
  obraId = signal('');
  busqueda = signal('');
  loading = signal(true);
  error = signal<unknown>(null);
  puedeVetar = computed(() => this.userService.puedeVetar());
  levantarCtx = signal<VetoListado | null>(null);

  async ngOnInit() {
    try { this.obras.set(await this.proyectos.getDirectorio('personal')); } catch { /* el filtro de obra queda vacío */ }
    await this.cargar();
  }

  async cargar() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.vetos.set(await this.service.listar(this.estado(), this.obraId() || null, this.busqueda()));
    } catch (e) {
      this.error.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  async levantado() {
    this.levantarCtx.set(null);
    await this.cargar();
  }

  async exportarExcel() {
    const { exportarExcel } = await import('../../../../shared/utils/exportar-excel.util');
    await exportarExcel('personal-vetado', this.vetos().map((v) => ({
      Nombre: v.nombre,
      Documento: v.documento ?? '',
      Categoría: this.i18n.t(vetoCategoriaLabel(v.categoria)),
      Motivo: v.motivo,
      Estado: v.estado === 'vigente' ? 'Vigente' : 'Levantado',
      'Vetado por': v.vetado_por_nombre ?? '',
      'Vetado el': v.vetado_at,
      'Obras donde está registrado': v.obras_activas.map((o) => o.proyecto_nombre).join(', '),
    })), 'Vetados');
  }
}
