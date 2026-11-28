import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { BodegaOdooFila, BodegaUbicacionFila, ObraUbicacionFila, CuentaAnaliticaFila, OdooHomologacionService, PropuestaCatalogoFila, PropuestaMaestroFila } from '../../../../shared/services/odoo-homologacion.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { DecimalPipe } from '@angular/common';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { presentarError } from '../../../../shared/utils/friendly-error.util';

/** DS-05/DS-06 — Homologación SGC ↔ Odoo: cuentas analíticas por obra y almacenes. */
@Component({
  selector: 'app-tec-odoo-homologacion',
  imports: [Skeleton, TranslatePipe, DecimalPipe],
  templateUrl: './odoo-homologacion.html',
  styleUrl: './odoo-homologacion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecOdooHomologacion implements OnInit {
  private svc = inject(OdooHomologacionService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  cuentas = signal<CuentaAnaliticaFila[]>([]);
  bodegas = signal<BodegaOdooFila[]>([]);
  propuestas = signal<PropuestaCatalogoFila[]>([]);
  maestros = signal<PropuestaMaestroFila[]>([]);
  ubicaciones = signal<BodegaUbicacionFila[]>([]);
  obras = signal<ObraUbicacionFila[]>([]);
  obrasSinUbicacion = computed(() => this.obras().filter((o) => o.odoo_location_id == null));
  /** Almacenes con mas de una ubicacion activa (solo esos necesitan arbol / principal). */
  almacenesConUbicaciones = computed(() => {
    const por = new Map<string, BodegaUbicacionFila[]>();
    for (const u of this.ubicaciones()) por.set(u.bodega_id, [...(por.get(u.bodega_id) ?? []), u]);
    return this.bodegas().filter((b) => (por.get(b.id)?.length ?? 0) > 1).map((b) => ({ bodega: b, filas: por.get(b.id)! }));
  });
  loading = signal(true);
  error = signal('');
  trabajando = signal<string | null>(null);

  pendientes = computed(() => this.cuentas().filter((c) => !c.confirmado).length);
  categoriasProp = computed(() => this.maestros().filter((m) => m.tipo === 'categoria'));
  unidadesProp = computed(() => this.maestros().filter((m) => m.tipo === 'unidad'));
  bodegasSinCodigo = computed(() => this.bodegas().filter((b) => b.activo && !b.codigo_odoo).length);

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [c, b, p, m, ub, ob] = await Promise.all([this.svc.cuentasAnaliticas(), this.svc.bodegas(), this.svc.propuestasCatalogo(), this.svc.propuestasMaestros(), this.svc.ubicacionesBodega(), this.svc.obrasUbicacion()]);
      this.ubicaciones.set(ub);
      this.obras.set(ob);
      this.cuentas.set(c);
      this.propuestas.set(p);
      this.maestros.set(m);
      this.bodegas.set(b);
    } catch (e) {
      this.error.set(presentarError(e, { pantalla: 'la homologación' }).mensajeUsuario);
    } finally {
      this.loading.set(false);
    }
  }

  /** Sangria del arbol segun los niveles de la ruta (WH/Almacen/Metales = 1). */
  nivel(u: BodegaUbicacionFila): number {
    return Math.max(0, (u.ruta ?? '').split('/').length - 2);
  }

  async marcarPrincipal(u: BodegaUbicacionFila) {
    if (this.trabajando()) return;
    this.trabajando.set(u.id);
    try {
      await this.svc.marcarUbicacionPrincipal(u.id);
      this.toast.success(this.i18n.t('Ubicación principal actualizada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo marcar la principal'), e instanceof Error ? e.message : undefined);
    } finally {
      this.trabajando.set(null);
    }
  }

  usoLineas(c: CuentaAnaliticaFila): number | null {
    const n = c.evidencia?.['lineas_compra'];
    return typeof n === 'number' ? n : null;
  }

  async decidirProducto(p: PropuestaCatalogoFila, aprobar: boolean) {
    this.trabajando.set(p.id);
    try {
      await this.svc.decidirPropuesta(p.id, aprobar);
      this.toast.success(this.i18n.t(aprobar ? 'Producto vinculado' : 'Propuesta rechazada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar'), presentarError(e, { pantalla: 'la propuesta', accion: 'guardar la decisión' }).mensajeUsuario);
    } finally {
      this.trabajando.set(null);
    }
  }

  async decidirMaestro(m: PropuestaMaestroFila, aprobar: boolean) {
    this.trabajando.set(m.id);
    try {
      await this.svc.decidirMaestro(m.id, aprobar);
      this.toast.success(this.i18n.t(aprobar ? 'Vínculo aprobado' : 'Propuesta rechazada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar'), presentarError(e, { pantalla: 'la propuesta', accion: 'guardar la decisión' }).mensajeUsuario);
    } finally {
      this.trabajando.set(null);
    }
  }

  metodoMaestro(m: PropuestaMaestroFila): string {
    return m.metodo === 'nombre' ? 'Nombre' : m.metodo === 'sinonimo' ? 'Sinónimo' : 'Similitud';
  }

  async decidir(c: CuentaAnaliticaFila, confirmar: boolean) {
    this.trabajando.set(c.id);
    try {
      await this.svc.confirmarCuenta(c.id, confirmar);
      this.toast.success(this.i18n.t(confirmar ? 'Cuenta analítica confirmada' : 'Confirmación retirada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar'), presentarError(e, { pantalla: 'la cuenta', accion: 'guardar la cuenta analítica' }).mensajeUsuario);
    } finally {
      this.trabajando.set(null);
    }
  }
}
