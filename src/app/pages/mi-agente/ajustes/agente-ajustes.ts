import { ChangeDetectionStrategy, Component, effect, inject, input, output, signal, untracked } from '@angular/core';
import { FormBuilder, ReactiveFormsModule } from '@angular/forms';
import { AgentePersonalService, ajustesCompletos } from '../../../../shared/services/agente-personal.service';
import { AgenteEstadoPersona, AvisosMensajesEn } from '../../../../shared/models/agente-personal.model';
import { horaValida } from '../../../../shared/utils/agente-personal.util';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { Icon } from '../../../../shared/ui/icon/icon';

/** EK1 — «Ajustes del agente»: canales, horas de silencio, dónde recibir avisos de mensajes y anticipación de eventos. */
@Component({
  selector: 'app-agente-ajustes',
  imports: [ReactiveFormsModule, TranslatePipe, Icon],
  templateUrl: './agente-ajustes.html',
  styleUrl: './agente-ajustes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgenteAjustesForm {
  private fb = inject(FormBuilder);
  private service = inject(AgentePersonalService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  agente = input<AgenteEstadoPersona | null>(null);
  guardado = output<void>();
  cerrar = output<void>();

  guardando = signal(false);
  errorHora = signal(false);

  readonly avisosOpciones: { v: AvisosMensajesEn; t: string }[] = [
    { v: 'auto', t: 'Automático (donde estés activo)' },
    { v: 'csd_chat', t: 'Solo en CSD Chat' },
    { v: 'csd_app', t: 'Solo en CSD App' },
    { v: 'ambas', t: 'En las dos apps' },
  ];
  readonly anticipaciones = [5, 10, 15, 30, 60];

  form = this.fb.nonNullable.group({
    campana: true,
    push: true,
    correo: false,
    whatsapp: false,
    desde: '19:00',
    hasta: '06:30',
    domingo: true,
    avisos: 'auto' as AvisosMensajesEn,
    anticipacion: 15,
  });

  constructor() {
    // Rellena el formulario cuando llega (o cambia) el agente del servidor.
    effect(() => {
      const a = ajustesCompletos(this.agente()?.ajustes);
      untracked(() =>
        this.form.reset({
          campana: a.canales.campana,
          push: a.canales.push,
          correo: a.canales.correo,
          whatsapp: a.canales.whatsapp,
          desde: a.silencio.desde,
          hasta: a.silencio.hasta,
          domingo: a.silencio.domingo,
          avisos: a.avisos_mensajes_en,
          anticipacion: a.recordar_evento_min,
        }),
      );
    });
  }

  async guardar() {
    const v = this.form.getRawValue();
    this.errorHora.set(!horaValida(v.desde) || !horaValida(v.hasta));
    if (this.errorHora() || this.guardando()) return;
    this.guardando.set(true);
    try {
      await this.service.ajustesGuardar(
        {
          canales: { campana: v.campana, push: v.push, correo: v.correo, whatsapp: v.whatsapp },
          silencio: { desde: v.desde, hasta: v.hasta, domingo: v.domingo },
          avisos_mensajes_en: v.avisos,
          recordar_evento_min: Number(v.anticipacion),
        },
        null,
      );
      this.toast.success(this.i18n.t('Ajustes guardados'));
      this.guardado.emit();
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudieron guardar los ajustes'));
    } finally {
      this.guardando.set(false);
    }
  }
}
