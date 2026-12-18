import { ChangeDetectionStrategy, Component, OnInit, computed, inject, input, output, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { AgentePersonalService } from '../../../../shared/services/agente-personal.service';
import {
  AgenteAjustes, AgenteInforme, AgentePlantillaRol, PlantillaReporte, TIPO_INFORME_LABEL,
} from '../../../../shared/models/agente-personal.model';
import { diasTexto, horaCorta, horaValida } from '../../../../shared/utils/agente-personal.util';
import { renderMarkdownSimple } from '../../../../shared/utils/markdown-simple.util';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { FechaPipe } from '../../../../shared/i18n/fecha.pipe';

/** EK1 — «Reportes programados»: horas de la plantilla del rol, cambio de hora (si el rol lo permite) y últimos reportes. */
@Component({
  selector: 'app-agente-reportes',
  imports: [ReactiveFormsModule, TranslatePipe, FechaPipe],
  templateUrl: './agente-reportes.html',
  styleUrl: './agente-reportes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AgenteReportes implements OnInit {
  private service = inject(AgentePersonalService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  informes = input<AgenteInforme[]>([]);
  ajustes = input.required<AgenteAjustes>();
  cambio = output<void>();

  plantillas = signal<AgentePlantillaRol[]>([]);
  guardando = signal(false);
  abierto = signal<string | null>(null);
  contenido = signal('');
  cargandoInforme = signal(false);
  errorHora = signal(false);

  horaCtl = new FormControl('', { nonNullable: true });

  /** Reportes de todos los roles de la persona, sin repetir el tipo (gana el primero). */
  reportes = computed<PlantillaReporte[]>(() => {
    const vistos = new Set<string>();
    const out: PlantillaReporte[] = [];
    for (const p of this.plantillas()) {
      for (const r of p.reportes ?? []) {
        if (!vistos.has(r.tipo)) { vistos.add(r.tipo); out.push(r); }
      }
    }
    return out;
  });

  /** Solo si TODAS las plantillas de la persona lo permiten (la más restrictiva manda). */
  puedeCambiarHora = computed(() => this.plantillas().length > 0 && this.plantillas().every((p) => p.persona_puede_cambiar_hora));

  contenidoHtml = computed(() => renderMarkdownSimple(this.contenido()));

  readonly tipoLabel = TIPO_INFORME_LABEL;
  horaCorta = horaCorta;
  dias(d: number[]): string {
    return diasTexto(d, (s) => this.i18n.t(s));
  }

  async ngOnInit() {
    this.horaCtl.setValue(this.ajustes().hora_reportes ?? '');
    try {
      this.plantillas.set(await this.service.plantillasMias());
    } catch {
      /* sin plantilla visible: se muestra solo la lista de reportes (no es un error para la persona) */
    }
  }

  async guardarHora(valor: string | null) {
    if (valor !== null && !horaValida(valor)) {
      this.errorHora.set(true);
      return;
    }
    this.errorHora.set(false);
    if (this.guardando()) return;
    this.guardando.set(true);
    try {
      // TODO(EK-motor): confirmar con el motor cómo se aplica `hora_reportes` cuando hay varios reportes (hoy se
      // ofrece como «hora de tus reportes diarios»; el motor decide si mueve «día» o todos).
      await this.service.ajustesGuardar({ hora_reportes: valor }, null);
      if (valor === null) this.horaCtl.setValue('');
      this.toast.success(this.i18n.t(valor ? 'Hora de reportes guardada' : 'Volviste a la hora estándar'));
      this.cambio.emit();
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t('No se pudo guardar la hora'));
    } finally {
      this.guardando.set(false);
    }
  }

  async ver(i: AgenteInforme) {
    if (this.abierto() === i.id) {
      this.abierto.set(null);
      return;
    }
    this.abierto.set(i.id);
    this.contenido.set('');
    this.cargandoInforme.set(true);
    try {
      this.contenido.set(await this.service.informeContenido(i.id));
    } catch (e) {
      this.abierto.set(null);
      this.toast.errorFrom(e, this.i18n.t('No se pudo abrir el reporte'));
    } finally {
      this.cargandoInforme.set(false);
    }
  }
}
