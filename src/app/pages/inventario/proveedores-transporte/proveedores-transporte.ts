import { Component, ChangeDetectionStrategy, inject, signal, computed } from '@angular/core';

import { TransporteV3Service, ProveedorTransporte, ViajeProveedor } from '../../../../shared/services/transporte-v3.service';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { conTope } from '../../../../shared/utils/con-tope.util';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { StaggerDirective } from '../../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { FechaPipe } from '../../../../shared/i18n/fecha.pipe';

/**
 * BA / Transporte v3 — catálogo de proveedores de transporte + bandeja de
 * ratificación (Raykler/Logística) + perfil (viajes del mes, pagado/no pagado).
 */
@Component({
  selector: 'app-proveedores-transporte',
  imports: [FechaPipe, ErrorState, Skeleton, StaggerDirective, TranslatePipe],
  templateUrl: './proveedores-transporte.html',
  styleUrl: './proveedores-transporte.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ProveedoresTransporte {
  private svc = inject(TransporteV3Service);
  private user = inject(UserService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  // Mirror de sgc.es_logistica(): admin O rol logística.
  esLogistica = computed(() => this.user.hasRole('admin') || this.user.hasRole('logistica'));

  proveedores = signal<ProveedorTransporte[]>([]);
  loading = signal(true);
  /** ED8 — error crudo de la carga (incluye tope de 12 s): se muestra con «Reintentar», no como lista vacía. */
  errorCarga = signal<unknown>(null);
  tab = signal<'todos' | 'por_ratificar'>('todos');

  // Perfil desplegado
  abierto = signal<string | null>(null);
  viajes = signal<ViajeProveedor[]>([]);
  cargandoViajes = signal(false);

  // Alta rápida
  nuevoNombre = signal('');
  nuevoTel = signal('');

  filtrados = computed(() =>
    this.tab() === 'por_ratificar'
      ? this.proveedores().filter((p) => p.estado === 'sin_ratificar')
      : this.proveedores(),
  );

  async ngOnInit() {
    await this.recargar();
  }

  async recargar() {
    this.loading.set(true);
    this.errorCarga.set(null);
    try {
      this.proveedores.set(await conTope(this.svc.proveedores()));
    } catch (e) {
      this.errorCarga.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  async crear() {
    const nombre = this.nuevoNombre().trim();
    if (!nombre) { this.toast.warning(this.i18n.t('Escribe el nombre')); return; }
    try {
      await this.svc.crearProveedor({ nombre, telefono: this.nuevoTel().trim() || null });
      this.nuevoNombre.set(''); this.nuevoTel.set('');
      this.toast.success(this.i18n.t('Proveedor creado'));
      await this.recargar();
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo crear');
    }
  }

  async ratificar(p: ProveedorTransporte) {
    try {
      await this.svc.ratificarProveedor(p.id);
      this.toast.success(this.i18n.t('Proveedor ratificado'));
      await this.recargar();
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo ratificar');
    }
  }

  async abrirPerfil(p: ProveedorTransporte) {
    if (this.abierto() === p.id) { this.abierto.set(null); return; }
    this.abierto.set(p.id);
    this.cargandoViajes.set(true);
    try {
      this.viajes.set(await this.svc.viajesDeProveedor(p.id, null));
    } catch {
      this.viajes.set([]);
    } finally {
      this.cargandoViajes.set(false);
    }
  }

  async togglePago(v: ViajeProveedor) {
    const pagar = v.estado_pago !== 'pagado';
    try {
      await this.svc.marcarViajePagado(v.viaje_id, pagar);
      this.viajes.update((list) =>
        list.map((x) => (x.viaje_id === v.viaje_id ? { ...x, estado_pago: pagar ? 'pagado' : 'pendiente_pago' } : x)),
      );
      this.toast.success(pagar ? this.i18n.t('Viaje marcado como pagado') : this.i18n.t('Viaje marcado como pendiente'));
      await this.recargar();
    } catch (e) {
      this.toast.errorFrom(e, 'No se pudo actualizar el pago');
    }
  }
}
