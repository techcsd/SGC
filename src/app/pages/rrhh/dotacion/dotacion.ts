import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { DotacionActa, DotacionEmpleado, DotacionRenglonNuevo, DotacionService } from '../../../../shared/services/dotacion.service';
import { EmpleadoAsignacionesService, AsignacionEstado } from '../../../../shared/services/empleado-asignaciones.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { ExportColumn, ExportExcel } from '../../../../shared/components/export-excel/export-excel';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { formatFechaDisplay, todayIso } from '../../../../shared/utils/fecha.util';
import { construirPdf } from '../../../../shared/utils/pdf-simple.util';
import { descargarBlob, nombreArchivoSeguro } from '../../../../shared/utils/descargar-archivo.util';
import { imprimirPdf } from '../../../../shared/utils/imprimir-pdf.util';
import {
  DotacionFila, DotacionFiltros, FILTROS_VACIOS, bloquesActaDotacion, filtrarDotacion, nombreEmpleado, pendientesDeDevolver,
} from '../../../../shared/utils/dotacion.util';

type Pestana = 'empleado' | 'todo' | 'pendiente';

interface RenglonForm { item: string; categoria: string; cantidad: number; talla: string }

const CATEGORIAS = ['casco', 'uniforme', 'EPP', 'herramienta', 'equipo', 'otro'];

/** EF5 — RRHH › Dotación: registro de todo lo que la empresa le entrega a cada empleado (acta imprimible + Excel). */
@Component({
  selector: 'app-rrhh-dotacion',
  imports: [ExportExcel, TranslatePipe],
  templateUrl: './dotacion.html',
  styleUrl: './dotacion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RrhhDotacion implements OnInit {
  private svc = inject(DotacionService);
  private asignaciones = inject(EmpleadoAsignacionesService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  protected i18n = inject(I18nService);

  readonly categorias = CATEGORIAS;
  readonly formatFecha = formatFechaDisplay;
  readonly nombreEmpleado = nombreEmpleado;

  cargando = signal(true);
  pestana = signal<Pestana>('empleado');
  filas = signal<DotacionFila[]>([]);
  empleados = signal<DotacionEmpleado[]>([]);

  // ── Por empleado ──
  empleadoId = signal('');
  busquedaEmpleado = signal('');
  actas = signal<DotacionActa[]>([]);
  mostrarForm = signal(false);
  guardando = signal(false);
  fFecha = signal(todayIso());
  fRecibe = signal('');
  fNotas = signal('');
  renglones = signal<RenglonForm[]>([this.renglonVacio()]);

  // ── Todo lo entregado ──
  filtros = signal<DotacionFiltros>({ ...FILTROS_VACIOS });

  empleadoActual = computed(() => this.empleados().find((e) => e.id === this.empleadoId()) ?? null);
  empleadosFiltrados = computed(() => {
    const q = this.busquedaEmpleado().toLowerCase().trim();
    const base = this.empleados();
    return q ? base.filter((e) => `${e.nombre} ${e.apellido} ${e.cedula ?? ''}`.toLowerCase().includes(q)) : base;
  });
  deEmpleado = computed(() => this.filas().filter((f) => f.empleado_id === this.empleadoId()));
  vigente = computed(() => this.deEmpleado().filter((f) => f.estado === 'asignado'));
  historial = computed(() => this.deEmpleado().filter((f) => f.estado !== 'asignado'));
  filtradas = computed(() => filtrarDotacion(this.filas(), this.filtros()));
  pendientes = computed(() => pendientesDeDevolver(this.filas()));
  tallasDisponibles = computed(() => [...new Set(this.filas().map((f) => f.talla).filter((t): t is string => !!t))].sort());

  readonly exportCols: ExportColumn[] = [
    { key: 'empleado', label: 'Empleado', value: (r) => nombreEmpleado(r as DotacionFila) },
    { key: 'cedula', label: 'Cédula', value: (r) => (r as DotacionFila).empleado?.cedula ?? '' },
    { key: 'item', label: 'Artículo', value: (r) => (r as DotacionFila).item_nombre },
    { key: 'categoria', label: 'Categoría', value: (r) => (r as DotacionFila).categoria ?? '' },
    { key: 'cantidad', label: 'Cantidad', value: (r) => (r as DotacionFila).cantidad },
    { key: 'talla', label: 'Talla', value: (r) => (r as DotacionFila).talla ?? '' },
    { key: 'estado', label: 'Estado', value: (r) => (r as DotacionFila).estado },
    { key: 'fecha', label: 'Fecha de entrega', value: (r) => (r as DotacionFila).asignado_en.slice(0, 10) },
    { key: 'devuelto', label: 'Fecha de devolución', value: (r) => (r as DotacionFila).devuelto_en?.slice(0, 10) ?? '' },
  ];

  async ngOnInit() {
    const pre = this.route.snapshot.queryParamMap.get('empleado');
    await this.cargar();
    if (pre) await this.elegirEmpleado(pre);
  }

  private renglonVacio(): RenglonForm {
    return { item: '', categoria: 'uniforme', cantidad: 1, talla: '' };
  }

  async cargar() {
    this.cargando.set(true);
    try {
      const [filas, empleados] = await Promise.all([this.svc.listarTodo(), this.svc.listarEmpleados()]);
      this.filas.set(filas);
      this.empleados.set(empleados);
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo cargar la dotación'), e instanceof Error ? e.message : undefined);
    } finally {
      this.cargando.set(false);
    }
  }

  async elegirEmpleado(id: string) {
    this.empleadoId.set(id);
    this.mostrarForm.set(false);
    this.actas.set([]);
    if (!id) return;
    this.fRecibe.set(this.empleadoActual() ? `${this.empleadoActual()!.nombre} ${this.empleadoActual()!.apellido}` : '');
    try {
      this.actas.set(await this.svc.actasDe(id));
    } catch { /* sin actas no es error */ }
  }

  abrirForm() {
    this.fFecha.set(todayIso());
    this.fNotas.set('');
    this.renglones.set([this.renglonVacio()]);
    this.mostrarForm.set(true);
  }

  agregarRenglon() {
    this.renglones.update((r) => [...r, this.renglonVacio()]);
  }

  quitarRenglon(i: number) {
    this.renglones.update((r) => (r.length > 1 ? r.filter((_, k) => k !== i) : r));
  }

  setRenglon(i: number, campo: keyof RenglonForm, valor: string) {
    this.renglones.update((r) => r.map((x, k) => (k === i ? { ...x, [campo]: campo === 'cantidad' ? Number(valor) : valor } : x)));
  }

  async guardarEntrega() {
    const emp = this.empleadoActual();
    if (!emp || this.guardando()) return;
    const items: DotacionRenglonNuevo[] = this.renglones()
      .filter((r) => r.item.trim())
      .map((r) => ({ item_nombre: r.item.trim(), categoria: r.categoria || null, cantidad: r.cantidad, talla: r.talla.trim() || null }));
    if (!items.length) {
      this.toast.warning(this.i18n.t('Falta el artículo'), this.i18n.t('Escribe al menos un artículo entregado.'));
      return;
    }
    if (items.some((i) => !Number.isInteger(i.cantidad) || i.cantidad <= 0)) {
      this.toast.warning(this.i18n.t('Cantidad no válida'), this.i18n.t('La cantidad debe ser un número entero mayor que cero.'));
      return;
    }
    this.guardando.set(true);
    try {
      const actaId = await this.svc.registrarEntrega(emp.id, items, this.fFecha(), this.fRecibe().trim() || null, this.fNotas().trim() || null);
      this.toast.success(this.i18n.t('Entrega registrada'), `${items.length} ${this.i18n.t('artículo(s)')}`);
      this.mostrarForm.set(false);
      await this.cargar();
      this.actas.set(await this.svc.actasDe(emp.id));
      this.imprimirActa(this.actas().find((a) => a.id === actaId) ?? null);
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo registrar la entrega'), e instanceof Error ? e.message : undefined);
    } finally {
      this.guardando.set(false);
    }
  }

  async cambiarEstado(f: DotacionFila, estado: AsignacionEstado) {
    try {
      await this.asignaciones.cambiarEstado(f.id, estado);
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo actualizar'), e instanceof Error ? e.message : undefined);
    }
  }

  private pdfActa(a: DotacionActa): Blob {
    const emp = this.empleadoActual();
    const lineas = this.deEmpleado().filter((f) => f.acta_id === a.id);
    const pdf = construirPdf(
      bloquesActaDotacion({
        empleado: emp ? `${emp.nombre} ${emp.apellido}` : '',
        cedula: emp?.cedula ?? null,
        cargo: emp?.cargo ?? null,
        fecha: this.formatFecha(a.fecha),
        entregadoPor: a.entregado?.nombre ?? null,
        recibidoPor: a.recibido_por_nombre,
        notas: a.notas,
        lineas: lineas.map((l) => ({ item: l.item_nombre, categoria: l.categoria, cantidad: l.cantidad, talla: l.talla })),
      }),
      'Acta de entrega de dotacion',
    );
    return new Blob([pdf as BlobPart], { type: 'application/pdf' });
  }

  imprimirActa(a: DotacionActa | null) {
    if (!a) return;
    try {
      imprimirPdf(this.pdfActa(a));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo generar el PDF'), e instanceof Error ? e.message : undefined);
    }
  }

  descargarActa(a: DotacionActa) {
    try {
      descargarBlob(this.pdfActa(a), nombreArchivoSeguro(`acta-dotacion-${a.fecha}`, 'pdf'));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo generar el PDF'), e instanceof Error ? e.message : undefined);
    }
  }

  lineasDe(a: DotacionActa): DotacionFila[] {
    return this.deEmpleado().filter((f) => f.acta_id === a.id);
  }

  async subirFirmada(a: DotacionActa, ev: Event) {
    const file = (ev.target as HTMLInputElement).files?.[0];
    if (!file) return;
    try {
      await this.svc.adjuntarActaFirmada(a.id, a.empleado_id, file);
      this.toast.success(this.i18n.t('Acta firmada guardada'));
      this.actas.set(await this.svc.actasDe(a.empleado_id));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar el acta firmada'), e instanceof Error ? e.message : undefined);
    }
  }

  async verFirmada(a: DotacionActa) {
    if (!a.archivo_firmado) return;
    try {
      window.open(await this.svc.urlActaFirmada(a.archivo_firmado), '_blank', 'noopener');
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo abrir el archivo'), e instanceof Error ? e.message : undefined);
    }
  }

  setFiltro(campo: keyof DotacionFiltros, valor: string) {
    this.filtros.update((f) => ({ ...f, [campo]: valor }));
  }

  limpiarFiltros() {
    this.filtros.set({ ...FILTROS_VACIOS });
  }
}
