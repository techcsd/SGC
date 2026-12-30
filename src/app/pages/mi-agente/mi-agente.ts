import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { FormControl, ReactiveFormsModule } from '@angular/forms';
import { Router, RouterLink } from '@angular/router';
import { MiAgente3d } from './mi-agente-3d';
import { UserService } from '../../core/services/user.service';
import { ToastService } from '../../../shared/services/toast.service';
import { MotionService } from '../../../shared/services/motion.service';
import { AgentePersonalService, ajustesCompletos } from '../../../shared/services/agente-personal.service';
import { AgenteEquipoFila, AgentePanel, AgenteEntrega } from '../../../shared/models/agente-personal.model';
import {
  agruparEntregas, aInputLocal, cuandoPorDefecto, estadoEntregaTexto, frecuenciaTexto, estadoEntregaVariante, estadoSolicitudTexto,
  minutosHastaManana, preguntasParaMi, recordatoriosVivos, repetirDeSelect, repetirTexto,
} from '../../../shared/utils/agente-personal.util';
import { Badge } from '../../../shared/ui/badge/badge';
import { Icon } from '../../../shared/ui/icon/icon';
import { ErrorState } from '../../../shared/ui/error-state/error-state';
import { UserPicker, UserPickerSelection } from '../../../shared/ui/user-picker/user-picker';
import { Skeleton } from '../../../shared/components/skeleton/skeleton';
import { StaggerDirective } from '../../../shared/motion/stagger.directive';
import { TranslatePipe } from '../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../shared/i18n/i18n.service';
import { FechaPipe } from '../../../shared/i18n/fecha.pipe';
import { AgenteAjustesForm } from './ajustes/agente-ajustes';
import { AgenteReportes } from './reportes/agente-reportes';
import { AgenteMemoriaLista } from './memoria/agente-memoria';
import { AgenteEquipoTabla } from './equipo/agente-equipo';

type Pestana = 'agente' | 'equipo';
type VistaAgente = 'lista' | '3d';

/**
 * EK1 (PROMPT-174 F3) — «Mi agente»: lo que el agente personal hace por la persona (entregables, preguntas entre
 * agentes, recordatorios, reportes, memoria y ajustes). Sin gate de módulo (todo usuario autenticado, como
 * Mensajes/Notas); cada quien ve SOLO lo suyo (RLS + RPCs por auth.uid()). Movimiento: nivel mediano (CJ4) — la entrega
 * anotada dispara el momento; las listas entran con `appStagger`; todo respeta prefers-reduced-motion.
 *
 * TODO (pendiente de OK visual): la maqueta usa tokens distintos (naranja #f97316 / azul #0f1f33); aquí se usan los
 * tokens v2 de la app (--brand, --accent, --surface…).
 */
@Component({
  selector: 'app-mi-agente',
  imports: [
    ReactiveFormsModule, RouterLink, MiAgente3d, Badge, Icon, ErrorState, UserPicker, Skeleton, StaggerDirective, TranslatePipe, FechaPipe,
    AgenteAjustesForm, AgenteReportes, AgenteMemoriaLista, AgenteEquipoTabla,
  ],
  templateUrl: './mi-agente.html',
  styleUrl: './mi-agente.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class MiAgente implements OnInit {
  private router = inject(Router);
  private service = inject(AgentePersonalService);
  private user = inject(UserService);
  private toast = inject(ToastService);
  private motion = inject(MotionService);
  protected i18n = inject(I18nService);

  miId = this.user.profile()?.id ?? '';
  rolesTexto = computed(() => (this.user.profile()?.roles ?? []).map((r) => r.rol.nombre).join(' · '));

  panel = signal<AgentePanel | null>(null);
  equipo = signal<AgenteEquipoFila[]>([]);
  cargando = signal(true);
  loadError = signal<unknown>(null);
  ocupado = signal(false);
  pestana = signal<Pestana>('agente');
  // EM2 — Lista (por defecto) · Oficina 3D; se recuerda por persona. three.js solo se carga al elegir 3D.
  vista = signal<VistaAgente>(this.vistaGuardada());
  avisoLento = signal(false);
  miNombre = computed(() => this.user.profile()?.nombre ?? '');

  private claveVista(): string { return `ma-vista-${this.user.profile()?.id ?? 'x'}`; }
  private vistaGuardada(): VistaAgente {
    try { return localStorage.getItem(this.claveVista()) === '3d' ? '3d' : 'lista'; } catch { return 'lista'; }
  }
  cambiarVista(v: VistaAgente) {
    this.avisoLento.set(false);
    this.vista.set(v);
    try { localStorage.setItem(this.claveVista(), v); } catch { /* sin almacenamiento: no se recuerda */ }
  }
  /** El equipo no da para 3D (sin WebGL o muy lento): vuelve a la lista con aviso. */
  volverALista() {
    this.avisoLento.set(true);
    this.cambiarVista('lista');
    this.avisoLento.set(true);
  }
  ajustesAbiertos = signal(false);
  /** EO1 — persona a abrir en «Mi equipo» (viene de la Oficina 3D). */
  equipoAbrir = signal<string | null>(null);
  verEnEquipo(usuarioId: string) {
    this.equipoAbrir.set(usuarioId);
    this.pestana.set('equipo');
  }

  // Derivados
  agente = computed(() => this.panel()?.agente ?? null);
  ajustes = computed(() => ajustesCompletos(this.agente()?.ajustes));
  pausado = computed(() => this.agente()?.pausado ?? false);
  contadores = computed(() => this.panel()?.contadores ?? { por_entregar: 0, atrasadas: 0, recordatorios: 0, preguntas: 0 });
  entregas = computed(() => agruparEntregas(this.panel()?.entregas ?? []));
  recordatorios = computed(() => recordatoriosVivos(this.panel()?.recordatorios ?? []));
  solicitudes = computed(() => this.panel()?.solicitudes ?? []);
  paraMi = computed(() => preguntasParaMi(this.solicitudes(), this.miId));
  esJefe = computed(() => this.equipo().length > 0);

  // Entrega «Ya lo entregué» (nota opcional)
  entregaAbierta = signal<string | null>(null);
  notaEntrega = new FormControl('', { nonNullable: true });

  // Preguntar a otra persona
  preguntaAbierta = signal(false);
  preguntaPara = signal<string | null>(null);
  preguntaTexto = new FormControl('', { nonNullable: true });

  // Responder una pregunta recibida
  respondiendoId = signal<string | null>(null);
  respuestaTexto = new FormControl('', { nonNullable: true });

  // Nuevo recordatorio
  recordatorioAbierto = signal(false);
  recTexto = new FormControl('', { nonNullable: true });
  recCuando = new FormControl(aInputLocal(cuandoPorDefecto(new Date())), { nonNullable: true });
  recRepetir = new FormControl('', { nonNullable: true });

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.cargando.set(true);
    this.loadError.set(null);
    try {
      const [panel, equipo] = await Promise.all([this.service.panel(), this.service.equipo().catch(() => [])]);
      this.panel.set(panel);
      this.equipo.set(equipo);
    } catch (e) {
      this.loadError.set(e);
    } finally {
      this.cargando.set(false);
    }
  }

  /** Refresco silencioso tras una acción (sin parpadeo de skeleton). */
  private async refrescar() {
    try {
      this.panel.set(await this.service.panel());
    } catch (e) {
      this.loadError.set(e);
    }
  }

  /** Ejecuta una acción con candado + aviso de error traducido (BS2: nunca jerga técnica al usuario). */
  private async accion(fn: () => Promise<void>, errorTitulo: string, exito?: () => void): Promise<boolean> {
    if (this.ocupado()) return false;
    this.ocupado.set(true);
    try {
      await fn();
      await this.refrescar();
      exito?.();
      return true;
    } catch (e) {
      this.toast.errorFrom(e, this.i18n.t(errorTitulo));
      return false;
    } finally {
      this.ocupado.set(false);
    }
  }

  // ── Entregables ──────────────────────────────────────────────
  frecuenciaTexto = frecuenciaTexto;
  textoEstadoEntrega = estadoEntregaTexto;
  varianteEntrega = estadoEntregaVariante;

  /** EM11.6 — abre la pantalla exacta del pendiente. */
  irAlPendiente(ruta: string) {
    void this.router.navigateByUrl(ruta);
  }

  abrirEntrega(e: AgenteEntrega) {
    this.entregaAbierta.set(this.entregaAbierta() === e.id ? null : e.id);
    this.notaEntrega.reset('');
  }

  async yaLoEntregue(e: AgenteEntrega) {
    const nota = this.notaEntrega.value.trim();
    const ok = await this.accion(
      () => this.service.entregaMarcarManual(e.id, nota || null),
      'No se pudo anotar la entrega',
      () => this.motion.momento('documento', { texto: this.i18n.t('Entrega anotada'), sub: e.nombre }),
    );
    if (ok) this.entregaAbierta.set(null);
  }

  // ── Preguntas entre agentes ─────────────────────────────────
  textoEstadoSolicitud = estadoSolicitudTexto;

  elegirPersona(sel: UserPickerSelection) {
    this.preguntaPara.set(sel.usuario_id && sel.usuario_id !== this.miId ? sel.usuario_id : null);
  }

  puedePreguntar = computed(() => !!this.preguntaPara());

  async preguntar() {
    const para = this.preguntaPara();
    const texto = this.preguntaTexto.value.trim();
    if (!para || !texto) return;
    const ok = await this.accion(
      () => this.service.solicitudCrear(para, texto),
      'No se pudo enviar la pregunta',
      () => this.toast.success(this.i18n.t('Pregunta enviada'), this.i18n.t('Tu agente insiste solo hasta que haya respuesta.')),
    );
    if (ok) {
      this.preguntaTexto.reset('');
      this.preguntaPara.set(null);
      this.preguntaAbierta.set(false);
    }
  }

  async responder(id: string) {
    const texto = this.respuestaTexto.value.trim();
    if (!texto) return;
    const ok = await this.accion(() => this.service.solicitudResponder(id, texto), 'No se pudo enviar la respuesta');
    if (ok) {
      this.respuestaTexto.reset('');
      this.respondiendoId.set(null);
    }
  }

  async cancelarPregunta(id: string) {
    await this.accion(() => this.service.solicitudCancelar(id), 'No se pudo cancelar la pregunta');
  }

  // ── Recordatorios ───────────────────────────────────────────
  repetirTexto = repetirTexto;

  abrirRecordatorio() {
    this.recCuando.setValue(aInputLocal(cuandoPorDefecto(new Date())));
    this.recordatorioAbierto.set(true);
  }

  async crearRecordatorio() {
    const texto = this.recTexto.value.trim();
    const cuando = new Date(this.recCuando.value);
    if (!texto || isNaN(cuando.getTime())) return;
    const ok = await this.accion(
      () => this.service.recordatorioCrear(texto, cuando, repetirDeSelect(this.recRepetir.value)),
      'No se pudo crear el recordatorio',
    );
    if (ok) {
      this.recTexto.reset('');
      this.recRepetir.reset('');
      this.recordatorioAbierto.set(false);
    }
  }

  hecho(id: string) {
    return this.accion(() => this.service.recordatorioHecho(id), 'No se pudo marcar el recordatorio');
  }

  posponerUnaHora(id: string) {
    return this.accion(() => this.service.recordatorioPosponer(id, 60), 'No se pudo posponer el recordatorio');
  }

  posponerManana(id: string) {
    return this.accion(() => this.service.recordatorioPosponer(id, minutosHastaManana(new Date())), 'No se pudo posponer el recordatorio');
  }

  cancelarRecordatorio(id: string) {
    return this.accion(() => this.service.recordatorioCancelar(id), 'No se pudo cancelar el recordatorio');
  }

  // ── Ajustes / pausa ─────────────────────────────────────────
  async alternarPausa() {
    const nuevo = !this.pausado();
    await this.accion(
      () => this.service.ajustesGuardar({}, nuevo),
      'No se pudo cambiar el estado de tu agente',
      () => this.toast.success(this.i18n.t(nuevo ? 'Tu agente quedó en pausa' : 'Tu agente volvió a trabajar')),
    );
  }

  async refrescarAjustes() {
    await this.refrescar();
  }

  async ajustesGuardados() {
    this.ajustesAbiertos.set(false);
    await this.refrescar();
  }
}
