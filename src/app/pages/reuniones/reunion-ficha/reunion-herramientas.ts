import { Component, ChangeDetectionStrategy, inject, input, output, signal, computed, effect } from '@angular/core';
import { ReunionesService, ActaIA, GrabacionReunion, HablanteAsignado, ActaVersion, ModoReproceso } from '../../../../shared/services/reuniones.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { UserPicker, UserPickerSelection } from '../../../../shared/ui/user-picker/user-picker';
import { filasVoces, costoReproceso } from './reunion-util';

/** EO7 «¿Quién es quién?» + EO11 «Volver a procesar». Pendiente de OK visual. */
@Component({
  selector: 'app-reunion-herramientas',
  imports: [TranslatePipe, FormDrawer, UserPicker],
  templateUrl: './reunion-herramientas.html',
  styleUrl: './reunion-ficha.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReunionHerramientas {
  private service = inject(ReunionesService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  reunionId = input.required<string>();
  acta = input.required<ActaIA>();
  grabaciones = input<GrabacionReunion[]>([]);
  asignados = input<HablanteAsignado[]>([]);
  aprobada = input(false);
  cambiado = output<void>();

  abierto = signal(false);
  modo = signal<ModoReproceso>('reanalizar');
  terminos = signal('');
  trabajando = signal(false);
  error = signal('');
  elegidos = signal<Record<string, { id: string; nombre: string } | null>>({});
  versiones = signal<ActaVersion[]>([]);

  voces = computed(() => filasVoces(this.acta().transcripcion ?? [], this.acta().analisis?.hablantes ?? [], this.asignados()));
  private audio = computed(() => this.grabaciones().find((g) => !g.audio_borrado_at && (g.estado === 'lista' || g.estado === 'error')) ?? null);
  hayAudio = computed(() => this.audio() !== null);
  hayTexto = computed(() => (this.acta().transcripcion?.length ?? 0) > 0);
  costo = computed(() => costoReproceso(this.modo(), this.acta().costo_estimado, this.audio()?.duracion_seg ?? null));
  topeGratis = computed(() => this.modo() === 'retranscribir' && (this.audio()?.duracion_seg ?? 0) > 1800);

  constructor() {
    effect(() => {
      const id = this.reunionId();
      this.acta();
      void this.service.versiones(id).then((v) => this.versiones.set(v), () => this.versiones.set([]));
    });
  }

  elegido(etiqueta: string, actual: string | null) {
    const e = this.elegidos()[etiqueta];
    return e === undefined ? actual : e?.id ?? null;
  }

  asignar(etiqueta: string, sel: UserPickerSelection) {
    this.elegidos.update((m) => ({ ...m, [etiqueta]: sel.usuario_id ? { id: sel.usuario_id, nombre: sel.nombre } : null }));
  }

  abrir() {
    this.modo.set(this.hayTexto() ? 'reanalizar' : 'retranscribir');
    this.error.set('');
    this.abierto.set(true);
  }

  async guardarVoces() {
    const asignaciones = this.voces()
      .map((v) => ({ etiqueta: v.etiqueta, usuario_id: this.elegido(v.etiqueta, v.usuario_id) }))
      .filter((a): a is { etiqueta: string; usuario_id: string } => !!a.usuario_id);
    if (!this.confirmarAprobada()) return;
    await this.correr(async () => {
      await this.service.guardarHablantes(this.reunionId(), asignaciones);
      return this.service.reprocesar(this.reunionId(), 'reanalizar', this.listaTerminos(), this.aprobada());
    });
  }

  async volverAProcesar() {
    if (!this.confirmarAprobada()) return;
    await this.correr(() => this.service.reprocesar(this.reunionId(), this.modo(), this.listaTerminos(), this.aprobada()));
  }

  private confirmarAprobada(): boolean {
    return !this.aprobada() || confirm(this.i18n.t('El acta ya está aprobada. Si la rehaces vuelve a borrador (la anterior queda guardada). ¿Seguir?'));
  }

  private listaTerminos(): string[] {
    return this.terminos().split(/[,\n]/).map((t) => t.trim()).filter(Boolean);
  }

  private async correr(fn: () => Promise<string | null>) {
    this.trabajando.set(true);
    this.error.set('');
    try {
      const enEspera = await fn();
      if (enEspera !== null) this.toast.success(this.i18n.t('Quedó en cola'), enEspera);
      else this.toast.success(this.i18n.t('Acta rehecha'), this.i18n.t('Revisa el borrador y apruébalo.'));
      this.abierto.set(false);
      this.elegidos.set({});
      this.cambiado.emit();
    } catch (e) {
      this.error.set(e instanceof Error ? e.message : this.i18n.t('No se pudo volver a procesar.'));
    } finally {
      this.trabajando.set(false);
    }
  }
}
