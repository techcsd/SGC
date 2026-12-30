import { Component, ChangeDetectionStrategy, inject, input, output, signal, computed, effect } from '@angular/core';
import { ReunionesService, AUDIO_MAX_BYTES } from '../../../../shared/services/reuniones.service';
import { GrabadoraWebService } from '../../../../shared/services/grabadora-web.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { mmss } from './reunion-util-formato';

/** EO6 — grabar aquí o soltar un audio. Pendiente de OK visual (solo clases que ya existen). */
@Component({
  selector: 'app-reunion-captura',
  imports: [TranslatePipe],
  templateUrl: './reunion-captura.html',
  styleUrl: './reunion-ficha.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReunionCaptura {
  private service = inject(ReunionesService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);
  grabadora = inject(GrabadoraWebService);

  reunionId = input.required<string>();
  cambiado = output<void>();

  readonly TEXTO_AVISO = 'Esta reunión se está grabando para armar el acta. El audio se borra a los 90 días; el acta y la transcripción se quedan. ¿Todos de acuerdo?';
  readonly mmss = mmss;
  avisoHecho = signal(false);
  audios = signal<File[]>([]);
  procesando = signal(false);
  error = signal('');
  hayPendiente = signal(false);

  private activaAqui = computed(() => this.grabadora.reunionId() === this.reunionId());
  grabando = computed(() => this.activaAqui() && this.grabadora.estado() !== 'inactivo' && this.grabadora.estado() !== 'pendiente');
  ocupadaEnOtra = computed(() => !this.activaAqui() && this.grabadora.estado() !== 'inactivo');

  constructor() {
    effect(() => {
      const id = this.reunionId();
      this.grabadora.estado();
      void this.grabadora.pendiente(id).then((p) => this.hayPendiente.set(p), () => this.hayPendiente.set(false));
    });
  }

  private falta(): boolean {
    if (this.avisoHecho()) return false;
    this.error.set(this.i18n.t('Marca que avisaste a los presentes antes de procesar.'));
    return true;
  }

  async grabar() {
    if (this.falta()) return;
    this.error.set('');
    try {
      await this.grabadora.iniciar(this.reunionId());
    } catch (e) {
      this.error.set(e instanceof DOMException
        ? this.i18n.t('El navegador no dio permiso para usar el micrófono.')
        : e instanceof Error ? e.message : this.i18n.t('No se pudo empezar a grabar.'));
    }
  }

  async terminar() {
    await this.ejecutar(async () => {
      await this.grabadora.terminar();
      this.avisarSiListo();
    });
  }

  async reintentar() {
    await this.ejecutar(async () => {
      await this.grabadora.reintentar(this.reunionId());
      this.avisarSiListo();
    });
  }

  private avisarSiListo() {
    if (this.grabadora.estado() !== 'inactivo') return;
    this.toast.success(this.i18n.t('Acta lista para revisar'), this.i18n.t('Revisa el borrador y apruébalo.'));
  }

  private async ejecutar(fn: () => Promise<void>) {
    this.error.set('');
    try { await fn(); }
    catch (e) { this.error.set(e instanceof Error ? e.message : this.i18n.t('No se pudo procesar el audio.')); }
    finally { this.cambiado.emit(); }
  }

  elegir(archivos: FileList | null) {
    const files = Array.from(archivos ?? []).filter((f) => f.type.startsWith('audio/') || /\.(m4a|mp3|wav|webm)$/i.test(f.name));
    const grande = files.find((f) => f.size > AUDIO_MAX_BYTES);
    this.error.set(grande
      ? this.i18n.t('«{n}» pesa más de 24 MB. Divide el audio en partes más cortas o grábalo con la app, que lo parte solo.', { n: grande.name })
      : '');
    this.audios.set(grande ? [] : files);
  }

  soltar(ev: DragEvent) {
    ev.preventDefault();
    this.elegir(ev.dataTransfer?.files ?? null);
  }

  async procesar() {
    if (this.procesando() || !this.audios().length || this.falta()) return;
    this.procesando.set(true);
    await this.ejecutar(async () => {
      await this.service.subirAudiosYProcesar(this.reunionId(), this.audios(), true);
      this.toast.success(this.i18n.t('Acta lista para revisar'), this.i18n.t('Revisa el borrador y apruébalo.'));
      this.audios.set([]);
    });
    this.procesando.set(false);
  }
}
