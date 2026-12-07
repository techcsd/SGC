import { Component, ChangeDetectionStrategy, inject, input, output, signal, OnInit } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { TecProveedor, TecProveedorCategoria, TecProveedorFormData } from '../../../../../shared/models/tec-proveedor.model';
import { Municipio, Provincia, Sector, UbicacionRdService } from '../../../../../shared/services/ubicacion-rd.service';
import { ToastService } from '../../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../../shared/i18n/i18n.service';
import { presentarError } from '../../../../../shared/utils/friendly-error.util';

/** Contacto principal opcional que se crea junto con el proveedor (EG6). */
export interface TecProveedorContactoInicial {
  nombre: string;
  telefono: string | null;
}

export interface TecProveedorFormSalida {
  datos: TecProveedorFormData;
  contacto: TecProveedorContactoInicial | null;
}

/**
 * EG1 + EG6 — formulario ÚNICO de proveedor (alta y edición): mismos campos en los dos modos.
 * Ubicación = Provincia → Municipio/Ciudad → Sector (catálogo RD de Proyectos) + Dirección.
 * El texto `ciudad` lo rellena el servidor («Municipio, Provincia») cuando hay ids.
 */
@Component({
  selector: 'app-tec-proveedor-form',
  imports: [ReactiveFormsModule, TranslatePipe],
  templateUrl: './proveedor-form.html',
  styleUrl: '../proveedores.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecProveedorForm implements OnInit {
  private ubicacion = inject(UbicacionRdService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  /** Proveedor a editar; null en el alta. */
  readonly proveedor = input<TecProveedor | null>(null);
  /** Nombre sugerido en el alta (p. ej. desde una cotización). */
  readonly nombreInicial = input('');
  readonly categorias = input<TecProveedorCategoria[]>([]);
  readonly guardando = input(false);
  /** Admin / proyectos / quien opera Tecnología puede agregar municipios y sectores que falten. */
  readonly puedeAgregarUbicacion = input(false);

  readonly guardar = output<TecProveedorFormSalida>();
  readonly cancelar = output<void>();

  provincias = signal<Provincia[]>([]);
  municipios = signal<Municipio[]>([]);
  sectores = signal<Sector[]>([]);
  /** Texto de ubicación anterior (sin ids) para que el usuario vea qué había. */
  ubicacionAnterior = signal('');
  agregando = signal<'municipio' | 'sector' | null>(null);
  nombreNuevo = new FormControl<string>('', { nonNullable: true });

  form = new FormGroup({
    nombre: new FormControl<string>('', { nonNullable: true }),
    nombre_comercial: new FormControl<string | null>(null),
    rnc: new FormControl<string | null>(null),
    categoria_id: new FormControl<string | null>(null),
    estado: new FormControl<'activo' | 'inactivo'>('activo', { nonNullable: true }),
    valoracion: new FormControl<number | null>(null),
    servicio: new FormControl<string | null>(null),
    etiquetas: new FormControl<string>('', { nonNullable: true }),
    web: new FormControl<string | null>(null),
    telefono: new FormControl<string | null>(null),
    whatsapp: new FormControl<string | null>(null),
    correo: new FormControl<string | null>(null),
    provincia_id: new FormControl<number | null>(null),
    municipio_id: new FormControl<number | null>(null),
    sector_id: new FormControl<number | null>(null),
    direccion: new FormControl<string | null>(null),
    notas: new FormControl<string | null>(null),
    contacto_nombre: new FormControl<string>('', { nonNullable: true }),
    contacto_telefono: new FormControl<string | null>(null),
  });

  async ngOnInit() {
    const p = this.proveedor();
    this.form.reset({
      nombre: p?.nombre ?? this.nombreInicial(),
      nombre_comercial: p?.nombre_comercial ?? null,
      rnc: p?.rnc ?? null,
      categoria_id: p?.categoria_id ?? null,
      estado: p?.estado ?? 'activo',
      valoracion: p?.valoracion ?? null,
      servicio: p?.servicio ?? null,
      etiquetas: (p?.etiquetas ?? []).join(', '),
      web: p?.web ?? null,
      telefono: p?.telefono ?? null,
      whatsapp: p?.whatsapp ?? null,
      correo: p?.correo ?? null,
      provincia_id: p?.provincia_id ?? null,
      municipio_id: p?.municipio_id ?? null,
      sector_id: p?.sector_id ?? null,
      direccion: p?.direccion ?? null,
      notas: p?.notas ?? null,
      contacto_nombre: '',
      contacto_telefono: null,
    });
    if (p && !p.municipio_id && !p.provincia_id && p.ciudad) this.ubicacionAnterior.set(p.ciudad);
    this.cablearCascada();
    try {
      this.provincias.set(await this.ubicacion.getProvincias());
      const pv = this.form.controls.provincia_id.value;
      const mu = this.form.controls.municipio_id.value;
      if (pv) this.municipios.set(await this.ubicacion.getMunicipios(pv));
      if (mu) this.sectores.set(await this.ubicacion.getSectores(mu));
    } catch {
      // Sin catálogo el formulario sigue funcionando: la ubicación anterior (texto) se conserva.
    }
  }

  private cablearCascada() {
    this.form.controls.provincia_id.valueChanges.subscribe(async (pid) => {
      this.form.patchValue({ municipio_id: null, sector_id: null }, { emitEvent: false });
      this.municipios.set([]);
      this.sectores.set([]);
      this.agregando.set(null);
      if (pid) {
        try { this.municipios.set(await this.ubicacion.getMunicipios(pid)); } catch { /* reintentable al re-elegir */ }
      }
    });
    this.form.controls.municipio_id.valueChanges.subscribe(async (mid) => {
      this.form.patchValue({ sector_id: null }, { emitEvent: false });
      this.sectores.set([]);
      if (mid) {
        try { this.sectores.set(await this.ubicacion.getSectores(mid)); } catch { /* sector es opcional */ }
      }
    });
  }

  abrirAgregar(nivel: 'municipio' | 'sector') {
    this.nombreNuevo.setValue('');
    this.agregando.set(nivel);
  }

  async confirmarAgregar() {
    const nivel = this.agregando();
    const nombre = this.nombreNuevo.value.trim();
    if (!nivel || !nombre) return;
    try {
      if (nivel === 'municipio') {
        const pid = this.form.controls.provincia_id.value;
        if (!pid) return;
        const id = await this.ubicacion.agregarMunicipio(pid, nombre);
        this.municipios.set(await this.ubicacion.getMunicipios(pid));
        this.form.controls.municipio_id.setValue(id);
      } else {
        const mid = this.form.controls.municipio_id.value;
        if (!mid) return;
        const id = await this.ubicacion.agregarSector(mid, nombre);
        this.sectores.set(await this.ubicacion.getSectores(mid));
        this.form.controls.sector_id.setValue(id, { emitEvent: false });
      }
      this.agregando.set(null);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo guardar'), presentarError(e, { pantalla: 'la ubicación', accion: 'agregar la ubicación' }).mensajeUsuario);
    }
  }

  enviar() {
    const v = this.form.getRawValue();
    if (!v.nombre.trim()) {
      this.toast.error(this.i18n.t('El nombre es obligatorio'));
      return;
    }
    if (v.valoracion !== null && (v.valoracion < 1 || v.valoracion > 5)) {
      this.toast.error(this.i18n.t('La valoración va de 1 a 5'));
      return;
    }
    const p = this.proveedor();
    const datos: TecProveedorFormData = {
      nombre: v.nombre.trim(),
      nombre_comercial: v.nombre_comercial?.trim() || null,
      rnc: v.rnc?.trim() || null,
      categoria_id: v.categoria_id || null,
      servicio: v.servicio?.trim() || null,
      etiquetas: v.etiquetas.split(',').map((e) => e.trim()).filter(Boolean),
      direccion: v.direccion?.trim() || null,
      // Con ids, el servidor reescribe `ciudad`; sin ids se conserva el texto anterior.
      ciudad: v.municipio_id || v.provincia_id ? null : (p?.ciudad ?? null),
      provincia_id: v.provincia_id,
      municipio_id: v.municipio_id,
      sector_id: v.sector_id,
      telefono: v.telefono?.trim() || null,
      whatsapp: v.whatsapp?.trim() || null,
      correo: v.correo?.trim() || null,
      web: v.web?.trim() || null,
      notas: v.notas?.trim() || null,
      estado: v.estado,
      valoracion: v.valoracion,
    };
    const contacto = !p && v.contacto_nombre.trim()
      ? { nombre: v.contacto_nombre.trim(), telefono: v.contacto_telefono?.trim() || null }
      : null;
    this.guardar.emit({ datos, contacto });
  }
}
