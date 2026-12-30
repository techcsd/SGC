import { ChangeDetectionStrategy, Component, computed, effect, inject, input, output, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RrhhIngresoService } from '../../../../shared/services/rrhh-ingreso.service';
import { EmpleadosService } from '../../../../shared/services/empleados.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import { DriveSugerencias, IngresoDetalle, IngresoItem, IngresoItemEstado } from '../../../../shared/models/rrhh-ingreso.model';
import { accionDe, agruparPorBloque, construirHtmlIngreso } from './ingreso.util';

/** EO2 — el checklist de UNA persona: lo usan la ficha de RRHH, «Ingresos en curso» y «Tu ingreso». */
@Component({
  selector: 'app-ingreso-checklist',
  imports: [RouterLink, Skeleton, TranslatePipe],
  templateUrl: './ingreso-checklist.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class IngresoChecklist {
  private ingresos = inject(RrhhIngresoService);
  private empleados = inject(EmpleadosService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  /** Nulo = el ingreso de quien está en sesión. */
  empleadoId = input<string | null>(null);
  /** «Completar»: abrir la ficha del empleado para llenar el dato. */
  completar = output<string>();

  detalle = signal<IngresoDetalle | null>(null);
  cargando = signal(true);
  error = signal('');
  ocupado = signal<string | null>(null);

  drive = signal<DriveSugerencias | null>(null);
  driveCargando = signal(false);
  driveElegidas = signal<ReadonlySet<string>>(new Set());
  drivePidiendo = signal(false);

  bloques = computed(() => agruparPorBloque(this.detalle()?.items ?? []));
  puedeOperar = computed(() => !!this.detalle()?.puede_operar);
  /** Los archivos de RRHH (subir / ver) requieren el módulo, no solo el submódulo. */
  puedeArchivos = computed(() => this.userService.hasModulo('rrhh') || this.userService.hasRole('admin'));
  esAdmin = computed(() => this.userService.hasRole('admin'));

  readonly accionDe = accionDe;
  readonly formatFecha = formatFechaDisplay;

  constructor() {
    effect(() => {
      const id = this.empleadoId();
      untracked(() => void this.cargar(id));
    });
  }

  private async cargar(id: string | null) {
    this.cargando.set(true);
    this.error.set('');
    this.detalle.set(null);
    this.drive.set(null);
    this.driveElegidas.set(new Set());
    try {
      this.detalle.set(await this.ingresos.detalle(id));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'No se pudo cargar el ingreso.');
    } finally {
      this.cargando.set(false);
    }
  }

  async iniciar() {
    const id = this.empleadoId();
    if (!id) return;
    await this.accion('iniciar', async () => this.detalle.set(await this.ingresos.iniciar(id)));
  }

  async marcar(item: IngresoItem, estado: IngresoItemEstado) {
    await this.accion(item.id, async () => this.detalle.set(await this.ingresos.marcar(item.id, estado)));
  }

  async subir(item: IngresoItem, event: Event) {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    const empleadoId = this.detalle()?.empleado?.id;
    if (!file || !empleadoId || !item.doc_tipo) return;
    await this.accion(item.id, async () => {
      const doc = await this.empleados.subirDocumento(empleadoId, item.doc_tipo!, file, this.userService.profile()?.id ?? null);
      this.detalle.set(await this.ingresos.marcar(item.id, 'completado', doc.id));
    });
    input.value = '';
  }

  async verDocumento(item: IngresoItem) {
    const empleadoId = this.detalle()?.empleado?.id;
    if (!empleadoId) return;
    await this.accion(item.id, async () => {
      const doc = (await this.empleados.getDocumentos(empleadoId)).find((d) => d.id === item.documento_id);
      if (doc) window.open(await this.empleados.getDocumentoUrl(doc.archivo_path), '_blank');
    });
  }

  imprimir() {
    const d = this.detalle();
    if (!d?.empleado) return;
    const win = window.open('', '_blank');
    if (!win) {
      this.toast.error(this.i18n.t('Error'), this.i18n.t('El navegador bloqueó la ventana de impresión.'));
      return;
    }
    win.document.write(construirHtmlIngreso(d));
    win.document.close();
  }

  async verSugerencias() {
    const empleadoId = this.detalle()?.empleado?.id;
    if (!empleadoId || this.driveCargando()) return;
    this.driveCargando.set(true);
    try {
      const r = await this.ingresos.sugerenciasDrive(empleadoId);
      this.drive.set(r);
      this.driveElegidas.set(new Set(r.carpetas.map((c) => c.carpeta_id)));
    } finally {
      this.driveCargando.set(false);
    }
  }

  alternarCarpeta(id: string) {
    this.driveElegidas.update((s) => {
      const n = new Set(s);
      if (!n.delete(id)) n.add(id);
      return n;
    });
  }

  async pedirCarpetas() {
    const empleadoId = this.detalle()?.empleado?.id;
    const nombres = (this.drive()?.carpetas ?? []).filter((c) => this.driveElegidas().has(c.carpeta_id)).map((c) => c.nombre);
    if (!empleadoId || nombres.length === 0 || this.drivePidiendo()) return;
    this.drivePidiendo.set(true);
    try {
      await this.ingresos.pedirDrive(empleadoId, nombres);
      this.toast.success(this.i18n.t('Solicitud enviada'), this.i18n.t('Tecnología recibió la lista de carpetas.'));
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : '');
    } finally {
      this.drivePidiendo.set(false);
    }
  }

  private async accion(clave: string, fn: () => Promise<unknown>) {
    if (this.ocupado()) return;
    this.ocupado.set(clave);
    try {
      await fn();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('Error'), e instanceof Error ? e.message : '');
    } finally {
      this.ocupado.set(null);
    }
  }
}
