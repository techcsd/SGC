import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DominioFuente, Fuente, FuenteDatosService } from '../../../../shared/services/fuente-datos.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { presentarError } from '../../../../shared/utils/friendly-error.util';

interface FilaDominio { id: DominioFuente; nombre: string; detalle: string }

/**
 * EC — Fuente de datos por dominio (interruptor A/B de #374). Antes solo se cambiaba con la RPC `odoo_fuente_dominio_set`.
 * Un dominio en «SGC» usa las tablas de SGC (lo de siempre); en «Odoo» el router carga la pantalla que habla directo con Odoo.
 * Volver a SGC es un clic. El servidor valida el rol (admin o Tecnología) y que haya una instancia de Odoo habilitada.
 */
@Component({
  selector: 'app-tec-odoo-fuente',
  imports: [TranslatePipe],
  templateUrl: './odoo-fuente.html',
  styleUrl: './odoo-fuente.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecOdooFuente implements OnInit {
  protected svc = inject(FuenteDatosService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  readonly dominios: FilaDominio[] = [
    { id: 'proveedores', nombre: 'Proveedores', detalle: 'Catálogo de proveedores y su ficha.' },
    { id: 'ordenes_compra', nombre: 'Órdenes de compra', detalle: 'Listado y detalle de las órdenes de compra.' },
    { id: 'solicitar_compra', nombre: 'Solicitar compra', detalle: 'Pantalla para pedir una compra.' },
  ];

  cargando = signal(true);
  /** Dominio esperando confirmación para pasar a Odoo (el regreso a SGC no pide confirmar). */
  confirmando = signal<DominioFuente | null>(null);
  trabajando = signal<DominioFuente | null>(null);

  async ngOnInit(): Promise<void> {
    await this.svc.recargar();
    this.cargando.set(false);
  }

  fuente(d: DominioFuente): Fuente { return this.svc.fuente(d); }

  pedirCambio(d: DominioFuente): void {
    if (this.fuente(d) === 'odoo') { void this.aplicar(d, 'sgc'); return; }
    this.confirmando.set(d);
  }

  cancelar(): void { this.confirmando.set(null); }

  async aplicar(d: DominioFuente, a: Fuente): Promise<void> {
    this.trabajando.set(d);
    try {
      await this.svc.cambiar(d, a);
      this.confirmando.set(null);
      this.toast.success(this.i18n.t(a === 'odoo' ? 'Ahora este dominio trabaja contra Odoo.' : 'Este dominio volvió a trabajar con SGC.'));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo cambiar la fuente'), presentarError(e, { pantalla: 'la fuente de datos', accion: 'cambiar la fuente de datos' }).mensajeUsuario);
    } finally {
      this.trabajando.set(null);
    }
  }
}
