import { Component, ChangeDetectionStrategy, computed, input, output, signal } from '@angular/core';
import { TranslatePipe } from '../../../../../shared/i18n/translate.pipe';
import { Icon } from '../../../../../shared/ui/icon/icon';
import { ProveedorOpcion, buscarProveedorPorNombre } from '../../../../../shared/utils/cotizacion-lectura.util';

export interface ProveedorElegido {
  nombre: string | null;
  /** id del directorio si el texto coincide con UN proveedor; null si es texto libre. */
  id: string | null;
}

/**
 * EG3 — selector de proveedor (EH11: select real, igual que la app) sobre el directorio de
 * Tecnología. Si el texto coincide con un proveedor queda vinculado por id; si no, se ofrece
 * «Nuevo proveedor…» en vez de dar por sentado que hay que crearlo.
 */
@Component({
  selector: 'app-tec-proveedor-selector',
  imports: [TranslatePipe, Icon],
  templateUrl: './proveedor-selector.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecProveedorSelector {
  readonly idCampo = input('prov-sel');
  readonly catalogo = input<ProveedorOpcion[]>([]);
  readonly nombre = input<string | null>(null);
  readonly proveedorId = input<string | null>(null);
  readonly puedeCrear = input(false);

  readonly cambio = output<ProveedorElegido>();
  readonly nuevo = output<string>();

  readonly coincidencia = computed(() => buscarProveedorPorNombre(this.catalogo(), this.nombre()));
  readonly vinculado = computed(() => !!this.proveedorId() || !!this.coincidencia());
  readonly sinCoincidencia = computed(() => !!(this.nombre() ?? '').trim() && !this.vinculado() && this.catalogo().length > 0);
  private _otro = signal(false);
  /** '' = sin elegir · id del directorio · '__otro' = texto libre. */
  readonly valorSelect = computed(() => {
    const id = this.proveedorId() ?? this.coincidencia()?.id ?? null;
    if (id) return id;
    return this._otro() || this.sinCoincidencia() ? '__otro' : '';
  });

  alElegir(valor: string) {
    this._otro.set(valor === '__otro');
    if (valor === '__otro') { this.cambio.emit({ nombre: this.nombre(), id: null }); return; }
    const p = this.catalogo().find((x) => x.id === valor);
    this.cambio.emit({ nombre: p?.nombre ?? null, id: p?.id ?? null });
  }

  alEscribir(valor: string) {
    const texto = valor.trim();
    const m = buscarProveedorPorNombre(this.catalogo(), texto);
    this.cambio.emit({ nombre: texto || null, id: m?.id ?? null });
  }
}
