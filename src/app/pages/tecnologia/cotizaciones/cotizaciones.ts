import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { TecProveedoresService } from '../../../../shared/services/tec-proveedores.service';
import { UserService } from '../../../core/services/user.service';
import { TecnologiaService, LeerCotizacionResultado } from '../../../../shared/services/tecnologia.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { TecCotizacion, TecEquipo, TecCompraOpcion } from '../../../../shared/models/tecnologia.model';
import { TecProveedorCategoria } from '../../../../shared/models/tec-proveedor.model';
import { LecturaCotizacionArticulo } from '../../../../shared/models/solicitud.model';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { Icon } from '../../../../shared/ui/icon/icon';
import { FileUpload } from '../../../../shared/ui/file-upload/file-upload';
import { formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import {
  CotizacionFormValores, ProveedorOpcion, buscarProveedorPorNombre, montosNoCuadran, valoresDesdeLectura,
} from '../../../../shared/utils/cotizacion-lectura.util';
import { LecturaCotizacion } from '../../../../shared/models/solicitud.model';
import { TecProveedorForm, TecProveedorFormSalida } from '../proveedores/proveedor-form/proveedor-form';
import { TecProveedorSelector, ProveedorElegido } from './proveedor-selector/proveedor-selector';
import { TecCompraRealizada } from '../compras/compra-realizada/compra-realizada';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';

type Filtro = 'all' | 'sin_vincular' | 'con_compra' | 'con_equipo';

@Component({
  selector: 'app-tec-cotizaciones',
  imports: [ReactiveFormsModule, RouterLink, FormDrawer, Skeleton, Icon, FileUpload, DecimalPipe, TranslatePipe, TecProveedorForm, TecProveedorSelector, TecCompraRealizada],
  templateUrl: './cotizaciones.html',
  styleUrl: './cotizaciones.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecCotizaciones implements OnInit {
  private tecnologia = inject(TecnologiaService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private proveedoresSvc = inject(TecProveedoresService);
  private user = inject(UserService);
  protected i18n = inject(I18nService);

  // EG-H1 — `fecha` es un date (YYYY-MM-DD): formatFechaDisplay, no el de timestamps (restaba un día en RD).
  formatFecha = formatFechaDisplay;

  cotizaciones = signal<TecCotizacion[]>([]);
  loading = signal(true);
  error = signal('');

  query = signal('');
  filtro = signal<Filtro>('all');

  cotizacionesFiltradas = computed(() => {
    const q = this.query().trim().toLowerCase();
    const f = this.filtro();
    return this.cotizaciones().filter((c) => {
      if (f === 'sin_vincular' && ((c.compras ?? []).length > 0 || (c.equipos ?? []).length > 0)) return false;
      if (f === 'con_compra' && (c.compras ?? []).length === 0) return false;
      if (f === 'con_equipo' && (c.equipos ?? []).length === 0) return false;
      if (!q) return true;
      return c.titulo.toLowerCase().includes(q) || (c.proveedor ?? '').toLowerCase().includes(q)
        || (c.numero ?? '').toLowerCase().includes(q) || (c.detalle_texto ?? '').toLowerCase().includes(q);
    });
  });
  conteo(f: Filtro): number {
    if (f === 'all') return this.cotizaciones().length;
    if (f === 'sin_vincular') return this.cotizaciones().filter((c) => (c.compras ?? []).length === 0 && (c.equipos ?? []).length === 0).length;
    if (f === 'con_compra') return this.cotizaciones().filter((c) => (c.compras ?? []).length > 0).length;
    return this.cotizaciones().filter((c) => (c.equipos ?? []).length > 0).length;
  }

  equiposCatalogo = signal<TecEquipo[]>([]);
  comprasOpciones = signal<TecCompraOpcion[]>([]);

  // ── Crear ──────────────────────────────────────────────────────────────
  createOpen = signal(false);
  guardando = signal(false);
  leyendoArchivo = signal(false);
  /** EH10 — segundos transcurridos mientras la IA lee. */
  segundosLeyendo = signal(0);
  private relojLectura: ReturnType<typeof setInterval> | null = null;
  archivoPendiente = signal<File | null>(null);
  lecturaIA = signal<LeerCotizacionResultado | null>(null);
  // EG3 — proveedor elegido en el selector (id del directorio) y catálogo para emparejar.
  proveedoresCatalogo = signal<ProveedorOpcion[]>([]);
  proveedorIdCrear = signal<string | null>(null);
  proveedorIdEdicion = signal<string | null>(null);
  puedeOperarProveedores = computed(() => this.user.puedeOperarSubmodulo('tecnologia.proveedores'));
  puedeAgregarUbicacion = computed(() => this.user.hasRole('admin') || this.user.hasModulo('proyectos') || this.puedeOperarProveedores());
  categoriasProveedor = signal<TecProveedorCategoria[]>([]);

  form = new FormGroup({
    titulo: new FormControl<string>('', { nonNullable: true }),
    proveedor: new FormControl<string | null>(null),
    fecha: new FormControl<string | null>(null),
    moneda: new FormControl<'DOP' | 'USD'>('DOP', { nonNullable: true }),
    subtotal: new FormControl<number | null>(null),
    itbis: new FormControl<number | null>(null),
    total: new FormControl<number | null>(null),
    notas: new FormControl<string | null>(null),
    numero: new FormControl<string | null>(null),
    vigencia: new FormControl<string | null>(null),
    condiciones: new FormControl<string | null>(null),
    detalle_texto: new FormControl<string | null>(null),
  });

  // ── Detalle ──────────────────────────────────────────────────────────────
  detailOpen = signal(false);
  detail = signal<TecCotizacion | null>(null);
  archivoUrl = signal<string | null>(null);
  equipoBusqueda = signal('');
  equipoSeleccionado = signal<string>('');
  compraSeleccionada = signal<string>('');
  guardandoDetalle = signal(false);
  editando = signal(false);
  editForm = new FormGroup({
    titulo: new FormControl<string>('', { nonNullable: true }),
    proveedor: new FormControl<string | null>(null),
    fecha: new FormControl<string | null>(null),
    moneda: new FormControl<'DOP' | 'USD'>('DOP', { nonNullable: true }),
    subtotal: new FormControl<number | null>(null),
    itbis: new FormControl<number | null>(null),
    total: new FormControl<number | null>(null),
    notas: new FormControl<string | null>(null),
    numero: new FormControl<string | null>(null),
    vigencia: new FormControl<string | null>(null),
    condiciones: new FormControl<string | null>(null),
    detalle_texto: new FormControl<string | null>(null),
  });

  equiposFiltrados = computed(() => {
    const q = this.equipoBusqueda().trim().toLowerCase();
    const yaVinculados = new Set((this.detail()?.equipos ?? []).map((e) => e.equipo_id));
    return this.equiposCatalogo()
      .filter((e) => !yaVinculados.has(e.id))
      .filter((e) => !q || e.nombre.toLowerCase().includes(q) || (e.codigo ?? '').toLowerCase().includes(q))
      .slice(0, 30);
  });
  comprasDisponibles = computed(() => {
    const yaVinculadas = new Set((this.detail()?.compras ?? []).map((c) => c.solicitud_compra_id));
    return this.comprasOpciones().filter((c) => !yaVinculadas.has(c.id));
  });

  async ngOnInit() {
    await this.cargar();
    void this.cargarCatalogos();
    // DZ-02/DZ-06 — enlaces desde la ficha de una compra o de un equipo (?id=)
    // abren la cotización directamente (mismo patrón que Compras, AT11).
    const id = this.route.snapshot.queryParamMap.get('id');
    if (id) {
      const c = this.cotizaciones().find((x) => x.id === id);
      if (c) await this.abrirDetalle(c);
    }
  }

  private async cargar() {
    this.loading.set(true);
    this.error.set('');
    try {
      this.cotizaciones.set(await this.tecnologia.getCotizaciones());
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo cargar la biblioteca de cotizaciones.');
    } finally {
      this.loading.set(false);
    }
  }
  /** EG4 — los tres catálogos en paralelo (antes iban en serie); ninguno bloquea la pantalla. */
  private async cargarCatalogos() {
    const [eq, co, pr] = await Promise.allSettled([
      this.tecnologia.getEquipos(),
      this.tecnologia.getComprasTecOpciones(),
      this.proveedoresSvc.buscar('', false),
    ]);
    if (eq.status === 'fulfilled') this.equiposCatalogo.set(eq.value);
    if (co.status === 'fulfilled') this.comprasOpciones.set(co.value);
    // Sin permiso de ver proveedores el selector queda como texto libre (el servidor empareja por nombre).
    if (pr.status === 'fulfilled') this.proveedoresCatalogo.set(pr.value.map((p) => ({ id: p.id, nombre: p.nombre, nombre_comercial: p.nombre_comercial })));
  }

  // ── Crear ──────────────────────────────────────────────────────────────
  abrirCrear() {
    this.form.reset({ titulo: '', proveedor: null, fecha: null, moneda: 'DOP', subtotal: null, itbis: null, total: null, notas: null, numero: null, vigencia: null, condiciones: null, detalle_texto: null });
    this.proveedorIdCrear.set(null);
    this.archivoPendiente.set(null);
    this.lecturaIA.set(null);
    this.createOpen.set(true);
  }
  cerrarCrear() {
    this.createOpen.set(false);
  }

  async onArchivoAdd(files: File[]) {
    const file = files[0];
    if (!file) return;
    this.archivoPendiente.set(file);
    this.leyendoArchivo.set(true);
    this.segundosLeyendo.set(0);
    this.relojLectura = setInterval(() => this.segundosLeyendo.update((n) => n + 1), 1000);
    try {
      const res = await this.tecnologia.leerCotizacion(file);
      this.lecturaIA.set(res);
      if (res.ok && res.lectura) {
        const { valores, proveedor } = valoresDesdeLectura(
          res.lectura as LecturaCotizacion, this.form.getRawValue() as CotizacionFormValores, file.name, this.proveedoresCatalogo(),
        );
        this.form.patchValue(valores);
        this.proveedorIdCrear.set(proveedor?.id ?? null);
      }
    } catch {
      // Nunca bloquea: el usuario llena a mano (DZ-07).
    } finally {
      if (this.relojLectura) clearInterval(this.relojLectura);
      this.relojLectura = null;
      this.leyendoArchivo.set(false);
    }
  }
  quitarArchivo() {
    this.archivoPendiente.set(null);
    this.lecturaIA.set(null);
  }

  async guardar() {
    const v = this.form.getRawValue();
    if (!v.titulo.trim()) {
      this.toast.error(this.i18n.t('El título es obligatorio'));
      return;
    }
    this.guardando.set(true);
    try {
      const archivo = this.archivoPendiente();
      const lectura = this.lecturaIA();
      await this.tecnologia.crearCotizacion(
        {
          titulo: v.titulo, proveedor: v.proveedor, fecha: v.fecha, moneda: v.moneda, subtotal: v.subtotal, itbis: v.itbis, total: v.total, notas: v.notas,
          proveedor_id: this.proveedorIdCrear(), detalle_texto: v.detalle_texto, numero: v.numero, vigencia: v.vigencia, condiciones: v.condiciones,
        },
        archivo ? { file: archivo, lectura: lectura?.lectura ?? null, lecturaCostoUsd: lectura?.costo_usd ?? null } : undefined,
      );
      this.toast.success(this.i18n.t('Cotización guardada'));
      this.createOpen.set(false);
      await this.cargar();
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar la cotización'));
    } finally {
      this.guardando.set(false);
    }
  }

  // ── EG5 — «Registrar como compra ya hecha» desde el detalle de una cotización ──
  registrarCompraOpen = signal(false);
  puedeRegistrarCompra = computed(() => this.user.hasRole('admin') || this.user.puedeOperarSubmodulo('tecnologia.compras'));
  abrirRegistrarCompra() {
    this.registrarCompraOpen.set(true);
  }
  cerrarRegistrarCompra() {
    this.registrarCompraOpen.set(false);
  }
  async alRegistrarCompra(compraId: string) {
    this.registrarCompraOpen.set(false);
    this.detailOpen.set(false);
    void this.router.navigate(['/tecnologia/compras'], { queryParams: { id: compraId } });
  }

  // ── EG3 — proveedor: vincular el existente o crear uno nuevo ─────────────────────────────────
  // Solo quien OPERA proveedores (server: tec_proveedor_vincular / tec_proveedor_crear_desde_cotizacion).
  creandoProveedor = signal(false);
  /** Proveedor del directorio que YA existe con ese nombre: si hay uno, se ofrece vincular, nunca «crear». */
  proveedorExistente = computed(() => {
    const c = this.detail();
    if (!c || c.proveedor_id) return null;
    return buscarProveedorPorNombre(this.proveedoresCatalogo(), c.proveedor);
  });
  private tieneTextoProveedor = computed(() => {
    const c = this.detail();
    return !!c && !c.proveedor_id && !!(c.proveedor ?? '').trim();
  });
  puedeVincularProveedor = computed(() => this.tieneTextoProveedor() && !!this.proveedorExistente() && this.puedeOperarProveedores());
  puedeCrearProveedor = computed(() => this.tieneTextoProveedor() && !this.proveedorExistente() && this.puedeOperarProveedores());

  async vincularProveedorExistente() {
    const c = this.detail();
    const p = this.proveedorExistente();
    if (!c || !p) return;
    this.creandoProveedor.set(true);
    try {
      await this.proveedoresSvc.vincular(p.id, { cotizacionId: c.id });
      this.toast.success(this.i18n.t('Proveedor vinculado'));
      await this.refrescarDetalle(c.id);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo vincular el proveedor'));
    } finally {
      this.creandoProveedor.set(false);
    }
  }
  async crearProveedorDesdeCotizacion() {
    const c = this.detail();
    if (!c) return;
    this.creandoProveedor.set(true);
    try {
      const id = await this.proveedoresSvc.crearDesdeCotizacion(c.id);
      this.toast.success(this.i18n.t('Proveedor vinculado'));
      await this.refrescarDetalle(c.id);
      void this.router.navigate(['/tecnologia/proveedores', id]);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo crear el proveedor'));
    } finally {
      this.creandoProveedor.set(false);
    }
  }

  // Selector de proveedor (alta y edición) + «Nuevo proveedor…» con el formulario único de Proveedores.
  elegirProveedorCrear(e: ProveedorElegido) {
    this.form.patchValue({ proveedor: e.nombre });
    this.proveedorIdCrear.set(e.id);
  }
  elegirProveedorEdicion(e: ProveedorElegido) {
    this.editForm.patchValue({ proveedor: e.nombre });
    this.proveedorIdEdicion.set(e.id);
  }
  nuevoProveedorDestino = signal<'crear' | 'editar' | null>(null);
  nuevoProveedorNombre = signal('');
  guardandoProveedor = signal(false);
  async abrirNuevoProveedor(destino: 'crear' | 'editar', nombre: string) {
    this.nuevoProveedorNombre.set(nombre);
    this.nuevoProveedorDestino.set(destino);
    if (this.categoriasProveedor().length === 0) {
      try { this.categoriasProveedor.set(await this.proveedoresSvc.getCategorias()); } catch { /* el formulario funciona sin categorías */ }
    }
  }
  cerrarNuevoProveedor() {
    this.nuevoProveedorDestino.set(null);
  }
  async guardarNuevoProveedor(sal: TecProveedorFormSalida) {
    const destino = this.nuevoProveedorDestino();
    this.guardandoProveedor.set(true);
    try {
      const id = await this.proveedoresSvc.crearProveedorConContacto(sal.datos, sal.contacto);
      const op: ProveedorOpcion = { id, nombre: sal.datos.nombre, nombre_comercial: sal.datos.nombre_comercial };
      this.proveedoresCatalogo.update((l) => [...l, op]);
      if (destino === 'editar') this.elegirProveedorEdicion({ nombre: op.nombre, id });
      else this.elegirProveedorCrear({ nombre: op.nombre, id });
      this.toast.success(this.i18n.t('Proveedor creado'));
      this.nuevoProveedorDestino.set(null);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo crear el proveedor'));
    } finally {
      this.guardandoProveedor.set(false);
    }
  }

  /** «Los montos no cuadran: revisa» — subtotal + ITBIS vs total (±1). */
  montosCrear(): boolean { return montosNoCuadran(this.form.getRawValue()) === true; }
  montosEdicion(): boolean { return montosNoCuadran(this.editForm.getRawValue()) === true; }

  async copiarTextoLeido(texto: string | null | undefined) {
    if (!texto) return;
    try {
      await navigator.clipboard.writeText(texto);
      this.toast.success(this.i18n.t('Texto copiado'));
    } catch {
      this.toast.error(this.i18n.t('No se pudo copiar'));
    }
  }

  // ── Detalle ──────────────────────────────────────────────────────────────
  async abrirDetalle(c: TecCotizacion) {
    this.detail.set(c);
    this.archivoUrl.set(null);
    this.equipoBusqueda.set('');
    this.equipoSeleccionado.set('');
    this.compraSeleccionada.set('');
    this.editando.set(false);
    this.detailOpen.set(true);
    this.renglones.set(this.renglonesDe(c));
    this.editandoRenglones.set(false);
    if (c.archivo_path) {
      try {
        this.archivoUrl.set(await this.tecnologia.getCotizacionUrl(c.archivo_path));
      } catch { /* best-effort */ }
    }
  }

  // ── DH20 — renglones (dentro de lectura.articulos) ───────────────────────
  private renglonesDe(c: TecCotizacion): LecturaCotizacionArticulo[] {
    const lectura = c.lectura as { articulos?: LecturaCotizacionArticulo[] } | null;
    return (lectura?.articulos ?? []).map((a) => ({ ...a }));
  }
  renglones = signal<LecturaCotizacionArticulo[]>([]);
  editandoRenglones = signal(false);
  guardandoRenglones = signal(false);

  editarDescripcion(i: number, valor: string) {
    this.renglones.update((list) => list.map((r, idx) => (idx === i ? { ...r, descripcion: valor } : r)));
  }
  editarUnidad(i: number, valor: string) {
    this.renglones.update((list) => list.map((r, idx) => (idx === i ? { ...r, unidad: valor || null } : r)));
  }
  editarCantidad(i: number, valor: string) {
    const n = valor === '' ? null : Number(valor);
    this.renglones.update((list) => list.map((r, idx) => (idx === i ? { ...r, cantidad: n } : r)));
  }
  editarPrecio(i: number, valor: string) {
    const n = valor === '' ? null : Number(valor);
    this.renglones.update((list) => list.map((r, idx) => (idx === i ? { ...r, precio: n } : r)));
  }
  quitarRenglon(i: number) {
    this.renglones.update((list) => list.filter((_, idx) => idx !== i));
  }
  agregarRenglon() {
    this.renglones.update((list) => [...list, { descripcion: '', cantidad: null, unidad: null, precio: null }]);
  }
  cancelarRenglones() {
    const c = this.detail();
    if (c) this.renglones.set(this.renglonesDe(c));
    this.editandoRenglones.set(false);
  }
  async guardarRenglones() {
    const c = this.detail();
    if (!c || this.guardandoRenglones()) return;
    this.guardandoRenglones.set(true);
    try {
      const limpios = this.renglones().filter((r) => r.descripcion.trim());
      await this.tecnologia.actualizarRenglonesCotizacion(c.id, limpios);
      this.renglones.set(limpios);
      this.editandoRenglones.set(false);
      this.toast.success(this.i18n.t('Renglones guardados'));
      await this.refrescarDetalle(c.id);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudieron guardar los renglones'), e instanceof Error ? e.message : undefined);
    } finally {
      this.guardandoRenglones.set(false);
    }
  }
  cerrarDetalle() {
    this.detailOpen.set(false);
  }

  private async refrescarDetalle(id: string) {
    const actualizada = await this.tecnologia.getCotizacionById(id);
    if (actualizada) this.detail.set(actualizada);
    await this.cargar();
  }

  abrirEdicion(c: TecCotizacion) {
    this.editForm.reset({
      titulo: c.titulo, proveedor: c.proveedor, fecha: c.fecha, moneda: c.moneda,
      subtotal: c.subtotal, itbis: c.itbis, total: c.total, notas: c.notas,
      numero: c.numero ?? null, vigencia: c.vigencia ?? null, condiciones: c.condiciones ?? null, detalle_texto: c.detalle_texto ?? null,
    });
    this.proveedorIdEdicion.set(c.proveedor_id ?? null);
    this.editando.set(true);
  }
  cancelarEdicion() {
    this.editando.set(false);
  }
  async guardarEdicion() {
    const c = this.detail();
    if (!c) return;
    const v = this.editForm.getRawValue();
    if (!v.titulo.trim()) {
      this.toast.error(this.i18n.t('El título es obligatorio'));
      return;
    }
    this.guardandoDetalle.set(true);
    try {
      await this.tecnologia.actualizarCotizacion(c.id, {
        titulo: v.titulo, proveedor: v.proveedor, fecha: v.fecha, moneda: v.moneda,
        subtotal: v.subtotal, itbis: v.itbis, total: v.total, notas: v.notas,
        proveedor_id: this.proveedorIdEdicion(), detalle_texto: v.detalle_texto ?? '', numero: v.numero ?? '',
        vigencia: v.vigencia ?? '', condiciones: v.condiciones ?? '',
      });
      this.editando.set(false);
      await this.refrescarDetalle(c.id);
      this.toast.success(this.i18n.t('Cotización actualizada'));
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar'));
    } finally {
      this.guardandoDetalle.set(false);
    }
  }

  async descartar(c: TecCotizacion) {
    try {
      await this.tecnologia.descartarCotizacion(c.id);
      await this.refrescarDetalle(c.id);
      this.toast.success(this.i18n.t('Cotización descartada'));
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo descartar'));
    }
  }
  async restaurar(c: TecCotizacion) {
    try {
      await this.tecnologia.restaurarCotizacion(c.id);
      await this.refrescarDetalle(c.id);
      this.toast.success(this.i18n.t('Cotización restaurada'));
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo restaurar'));
    }
  }

  async vincularCompra() {
    const c = this.detail();
    const id = this.compraSeleccionada();
    if (!c || !id) return;
    try {
      await this.tecnologia.vincularCotizacionCompra(c.id, id);
      this.compraSeleccionada.set('');
      await this.refrescarDetalle(c.id);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo vincular la compra'));
    }
  }
  async desvincularCompra(solicitudId: string) {
    const c = this.detail();
    if (!c) return;
    try {
      await this.tecnologia.desvincularCotizacionCompra(c.id, solicitudId);
      await this.refrescarDetalle(c.id);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo desvincular'));
    }
  }
  async vincularEquipo() {
    const c = this.detail();
    const id = this.equipoSeleccionado();
    if (!c || !id) return;
    try {
      await this.tecnologia.vincularCotizacionEquipo(c.id, id);
      this.equipoSeleccionado.set('');
      this.equipoBusqueda.set('');
      await this.refrescarDetalle(c.id);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo vincular el equipo'));
    }
  }
  async desvincularEquipo(equipoId: string) {
    const c = this.detail();
    if (!c) return;
    try {
      await this.tecnologia.desvincularCotizacionEquipo(c.id, equipoId);
      await this.refrescarDetalle(c.id);
    } catch (e: unknown) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo desvincular el equipo'));
    }
  }

  // ── Helpers de presentación ────────────────────────────────────────────
  nombreCompra(solicitudId: string): string {
    return this.comprasOpciones().find((c) => c.id === solicitudId)?.label ?? this.i18n.t('Compra tecnológica');
  }
  nombreEquipo(equipoId: string): string {
    const e = this.equiposCatalogo().find((x) => x.id === equipoId);
    return e ? (e.codigo ? `${e.codigo} — ${e.nombre}` : e.nombre) : this.i18n.t('Equipo');
  }
  tonoEstado(estado: TecCotizacion['estado']): 'success' | 'info' | 'neutral' {
    if (estado === 'usada') return 'success';
    if (estado === 'descartada') return 'neutral';
    return 'info';
  }
  labelEstado(estado: TecCotizacion['estado']): string {
    if (estado === 'usada') return 'Usada';
    if (estado === 'descartada') return 'Descartada';
    return 'Vigente';
  }
}
