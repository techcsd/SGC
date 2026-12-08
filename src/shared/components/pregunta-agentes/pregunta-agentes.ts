import { ChangeDetectionStrategy, Component, inject, input, signal } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import { AsistenteContexto, AsistentePropuesta, AsistenteService } from '../../services/asistente.service';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { I18nService } from '../../i18n/i18n.service';
import { Icon } from '../../ui/icon/icon';
import { presentarError } from '../../utils/friendly-error.util';

export interface TurnoPregunta { rol: 'yo' | 'compa'; texto: string; propuesta?: AsistentePropuesta | null }

/**
 * EG11 — «Pregúntale a tus agentes»: caja de texto dentro de la Oficina 3D que habla con Compa (misma edge `assistant`)
 * mandando el contexto de pantalla (ámbito y agente elegido). Mismos permisos que Compa; las acciones `proponer_*`
 * siguen pidiendo confirmación (aquí se avisa y se abre Compa para confirmar). La conversación queda guardada como
 * cualquier otra de Compa.
 */
@Component({
  selector: 'app-pregunta-agentes',
  imports: [TranslatePipe, Icon, RouterLink],
  templateUrl: './pregunta-agentes.html',
  styleUrl: './pregunta-agentes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PreguntaAgentes {
  private compa = inject(AsistenteService);
  private router = inject(Router);
  private i18n = inject(I18nService);

  readonly ambito = input<'flota' | 'inventario' | 'sistema'>('inventario');
  /** Clave del agente seleccionado en la oficina (opcional). */
  readonly agente = input<string | null>(null);

  readonly sugerencias = ['¿Qué es lo más urgente hoy?', '¿Qué requisiciones llevan más tiempo?', '¿Qué conduces faltan por cerrar?'];

  texto = signal('');
  enviando = signal(false);
  /** EH4 — conversación de varios turnos (misma conversación de Compa). */
  turnos = signal<TurnoPregunta[]>([]);
  error = signal('');
  private conversacionId = signal<string | null>(null);

  async preguntar(mensaje?: string) {
    const m = (mensaje ?? this.texto()).trim();
    if (!m || this.enviando()) return;
    this.enviando.set(true);
    this.error.set('');
    this.turnos.update((t) => [...t, { rol: 'yo', texto: m }]);
    this.texto.set('');
    const contexto: AsistenteContexto = { pantalla: 'oficina-3d', ambito: this.ambito(), ...(this.agente() ? { agente: this.agente() as string } : {}) };
    try {
      const r = await this.compa.enviar(m, this.conversacionId(), contexto);
      this.conversacionId.set(r.conversacion_id);
      this.turnos.update((t) => [...t, { rol: 'compa', texto: r.respuesta, propuesta: r.propuesta ?? null }]);
    } catch (e: unknown) {
      this.error.set(presentarError(e, { pantalla: 'Compa', accion: 'preguntarle a tus agentes' }).mensajeUsuario);
    } finally {
      this.enviando.set(false);
    }
  }

  /** Atajo solo en la oficina del Sistema. */
  readonly esSistema = () => this.ambito() === 'sistema';

  usar(s: string) {
    void this.preguntar(this.i18n.t(s));
  }

  /** Abre la conversación en Compa (para confirmar un borrador o seguir preguntando). */
  abrirEnCompa() {
    const id = this.conversacionId();
    if (id) this.compa.setOpen(id);
    void this.router.navigateByUrl('/asistente');
  }
}
