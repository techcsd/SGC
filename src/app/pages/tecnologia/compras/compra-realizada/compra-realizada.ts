import { Component, ChangeDetectionStrategy, inject, input, output, signal, computed, OnInit } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { TecnologiaService } from '../../../../../shared/services/tecnologia.service';
import { ProyectosService } from '../../../../../shared/services/proyectos.service';
import { ToastService } from '../../../../../shared/services/toast.service';
import { TecCotizacion } from '../../../../../shared/models/tecnologia.model';
import { LecturaCotizacion, LecturaCotizacionArticulo } from '../../../../../shared/models/solicitud.model';
import { Skeleton } from '../../../../../shared/components/skeleton/skeleton';
import { Icon } from '../../../../../shared/ui/icon/icon';
import { FileUpload } from '../../../../../shared/ui/file-upload/file-upload';
import { TranslatePipe } from '../../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../../shared/i18n/i18n.service';
import { formatFechaDisplay } from '../../../../../shared/utils/fecha.util';
import { CotizacionFormValores, valoresDesdeLectura } from '../../../../../shared/utils/cotizacion-lectura.util';
import {
  RenglonCompraRealizada, equiposACrear, itemsParaRpc, renglonesDesdeCotizacion,
} from '../../../../../shared/utils/compra-realizada.util';

/**
 * EG5 — «Registrar compra ya hecha»: se elige una cotización de la biblioteca (o se sube una nueva y se
 * lee con IA), se confirman los MISMOS artículos y precios marcando cada renglón como equipo o servicio,
 * y se registra la compra (estado «comprada») + los equipos en Inventario tecnológico. No toca Odoo.
 */
@Component({
  selector: 'app-tec-compra-realizada',
  imports: [DecimalPipe, Skeleton, Icon, FileUpload, TranslatePipe],
  templateUrl: './compra-realizada.html',
  styleUrl: '../../proveedores/proveedores.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecCompraRealizada implements OnInit {
  private tecnologia = inject(TecnologiaService);
  private proyectosService = inject(ProyectosService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  /** Cotización con la que abrir directo en el paso 2 (desde el detalle de una cotización). */
  readonly cotizacionId = input<string | null>(null);
  readonly registrada = output<string>();
  readonly cancelar = output<void>();

  formatFecha = formatFechaDisplay;

  cargando = signal(true);
  guardando = signal(false);
  leyendoArchivo = signal(false);
  error = signal('');
  cotizaciones = signal<TecCotizacion[]>([]);
  busqueda = signal('');
  seleccionada = signal<TecCotizacion | null>(null);
  tipos = signal<{ value: string; label: string }[]>([{ value: 'otro', label: this.i18n.t('Otro') }]);
  proyectos = signal<{ id: string; nombre: string }[]>([]);

  renglones = signal<RenglonCompraRealizada[]>([]);
  titulo = signal('');
  fechaCompra = signal<string>('');
  proyectoId = signal<string | null>(null);
  notas = signal('');

  filtradas = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return this.cotizaciones()
      .filter((c) => c.estado !== 'descartada')
      .filter((c) => !q || c.titulo.toLowerCase().includes(q) || (c.proveedor ?? '').toLowerCase().includes(q) || (c.numero ?? '').toLowerCase().includes(q))
      .slice(0, 40);
  });
  equiposCount = computed(() => equiposACrear(this.renglones()));
  total = computed(() => this.renglones().reduce((s, r) => s + (r.cantidad || 0) * (r.precio_unitario ?? 0), 0));
  puedeRegistrar = computed(() => !!this.seleccionada() && this.renglones().some((r) => r.descripcion.trim() && r.cantidad > 0) && !!this.fechaCompra());

  async ngOnInit() {
    // Los catálogos se cargan en paralelo y no bloquean: el paso 1 se pinta enseguida (EG4).
    void this.tecnologia.getEquipoTipos().then((t) => this.tipos.set(t.map((x) => ({ value: x.value, label: x.label })))).catch(() => undefined);
    void this.proyectosService.getDirectorio('admin').then((p) => this.proyectos.set(p.map((x) => ({ id: x.id, nombre: x.nombre })))).catch(() => undefined);
    try {
      this.cotizaciones.set(await this.tecnologia.getCotizaciones());
      const id = this.cotizacionId();
      if (id) {
        const c = this.cotizaciones().find((x) => x.id === id) ?? (await this.tecnologia.getCotizacionById(id));
        if (c) this.elegir(c);
      }
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('No se pudo cargar la biblioteca de cotizaciones.'));
    } finally {
      this.cargando.set(false);
    }
  }

  elegir(c: TecCotizacion) {
    this.seleccionada.set(c);
    const arts = ((c.lectura as { articulos?: LecturaCotizacionArticulo[] } | null)?.articulos ?? []);
    this.renglones.set(renglonesDesdeCotizacion(arts));
    this.titulo.set(c.titulo);
    this.fechaCompra.set(c.fecha ?? '');
    this.error.set('');
  }
  cambiarCotizacion() {
    this.seleccionada.set(null);
    this.renglones.set([]);
  }

  /** Sube una cotización nueva: se lee con IA, se guarda en la biblioteca y queda elegida. Nunca bloquea. */
  async subirNueva(files: File[]) {
    const file = files[0];
    if (!file) return;
    this.leyendoArchivo.set(true);
    this.error.set('');
    try {
      const res = await this.tecnologia.leerCotizacion(file);
      const lectura = res.ok ? ((res.lectura as LecturaCotizacion) ?? null) : null;
      const base: CotizacionFormValores = {
        titulo: file.name, proveedor: null, fecha: null, moneda: 'DOP', subtotal: null, itbis: null, total: null,
        notas: null, numero: null, vigencia: null, condiciones: null, detalle_texto: null,
      };
      const v = lectura ? valoresDesdeLectura(lectura, base, file.name, []).valores : base;
      const id = await this.tecnologia.crearCotizacion(
        { ...v, proveedor_id: null },
        { file, lectura, lecturaCostoUsd: res.ok ? (res.costo_usd ?? null) : null },
      );
      const c = await this.tecnologia.getCotizacionById(id);
      if (c) {
        this.cotizaciones.update((l) => [c, ...l]);
        this.elegir(c);
      }
      if (!lectura) this.error.set(this.i18n.t('No se pudo leer automáticamente — agrega los artículos a mano.'));
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo subir la cotización'));
    } finally {
      this.leyendoArchivo.set(false);
    }
  }

  editar(i: number, campo: keyof RenglonCompraRealizada, valor: string | boolean) {
    this.renglones.update((l) => l.map((r, idx) => {
      if (idx !== i) return r;
      if (campo === 'cantidad') return { ...r, cantidad: Number(valor) || 0 };
      if (campo === 'precio_unitario') return { ...r, precio_unitario: valor === '' ? null : Number(valor) };
      if (campo === 'es_equipo') return { ...r, es_equipo: !!valor };
      return { ...r, [campo]: String(valor) };
    }));
  }
  quitar(i: number) {
    this.renglones.update((l) => l.filter((_, idx) => idx !== i));
  }
  agregar() {
    this.renglones.update((l) => [...l, { descripcion: '', cantidad: 1, unidad: 'unidad', precio_unitario: null, es_equipo: true, tipo: 'otro' }]);
  }

  async registrar() {
    const c = this.seleccionada();
    if (!c || this.guardando() || !this.puedeRegistrar()) return;
    this.guardando.set(true);
    this.error.set('');
    try {
      const id = await this.tecnologia.registrarCompraRealizada({
        cotizacionId: c.id,
        titulo: this.titulo().trim() || null,
        fechaCompra: this.fechaCompra(),
        items: itemsParaRpc(this.renglones()),
        proyectoId: this.proyectoId(),
        notas: this.notas().trim() || null,
      });
      const n = this.equiposCount();
      this.toast.success(
        this.i18n.t('Compra registrada'),
        n > 0 ? this.i18n.t('{n} equipo(s) agregados a Inventario tecnológico.', { n }) : undefined,
      );
      this.registrada.emit(id);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('No se pudo registrar la compra.'));
    } finally {
      this.guardando.set(false);
    }
  }
}
