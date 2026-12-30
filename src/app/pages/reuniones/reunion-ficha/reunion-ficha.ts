import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
  ReunionesService, ReunionDetalle, ActaIA, GrabacionReunion, HablanteAsignado, ReunionFoto,
} from '../../../../shared/services/reuniones.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../../app/core/services/user.service';
import { UserPicker, UserPickerSelection } from '../../../../shared/ui/user-picker/user-picker';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { localeActual } from '../../../../shared/i18n/locale.util';
import { Badge } from '../../../../shared/ui/badge/badge';
import { ReunionCaptura } from './reunion-captura';
import { ReunionHerramientas } from './reunion-herramientas';
import { ReunionAudio } from './reunion-audio';
import { mmss } from './reunion-util-formato';
import { SignedUrlCache } from '../../../../shared/services/signed-url-cache.service';

@Component({
  selector: 'app-reunion-ficha',
  imports: [FormsModule, RouterLink, UserPicker, TranslatePipe, ReunionCaptura, ReunionHerramientas, ReunionAudio, Badge],
  templateUrl: './reunion-ficha.html',
  styleUrl: './reunion-ficha.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReunionFicha implements OnInit {
  private route = inject(ActivatedRoute);
  private router = inject(Router);
  private service = inject(ReunionesService);
  private toast = inject(ToastService);
  private userService = inject(UserService);
  private i18n = inject(I18nService);
  private signedUrlCache = inject(SignedUrlCache);

  id = signal<string>('');
  cargando = signal(true);
  detalle = signal<ReunionDetalle | null>(null);

  resumenEdit = signal('');
  guardandoActa = signal(false);
  aprobando = signal(false);

  notaPropia = signal('');
  guardandoNota = signal(false);
  fotosNotas = signal<Record<string, string>>({});

  nuevoAcuerdoTexto = signal('');
  nuevoAcuerdoResponsable = signal<{ id: string; nombre: string } | null>(null);
  nuevoAcuerdoFecha = signal('');
  creandoAcuerdo = signal(false);
  creandoTareas = signal(false);

  // ── EJ4 — grabación con IA ─────────────────────────────────────────────────────────────────────
  actaIA = signal<ActaIA | null>(null);
  grabaciones = signal<GrabacionReunion[]>([]);
  hablantes = signal<HablanteAsignado[]>([]);
  private nombresVoz = computed(() => new Map(this.hablantes().map((h) => [h.etiqueta, h.usuarios?.nombre ?? h.etiqueta])));
  nombreVoz = (etiqueta: string) => this.nombresVoz().get(etiqueta) ?? etiqueta;
  tabIA = signal<'resumen' | 'acuerdos' | 'detalle' | 'transcripcion' | 'preguntar'>('resumen');
  // EK2 — chat sobre la transcripción
  chat = signal<{ rol: 'user' | 'assistant'; texto: string }[]>([]);
  preguntaTexto = signal('');
  preguntando = signal(false);
  errorChat = signal('');
  async preguntar() {
    const q = this.preguntaTexto().trim();
    if (q.length < 3 || this.preguntando()) return;
    const previo = this.chat();
    this.chat.set([...previo, { rol: 'user', texto: q }]);
    this.preguntaTexto.set('');
    this.preguntando.set(true);
    this.errorChat.set('');
    try {
      const r = await this.service.preguntar(this.id(), q, previo);
      this.chat.update((c) => [...c, { rol: 'assistant', texto: r }]);
    } catch (e) {
      this.errorChat.set(e instanceof Error ? e.message : this.i18n.t('No se pudo responder ahora.'));
    } finally { this.preguntando.set(false); }
  }
  puedeGrabar = computed(() => this.esOrganizadorOAdmin() && (this.userService.hasModulo('reuniones') || this.userService.hasRole('admin')));
  readonly mmss = mmss;
  private async cargarIA() {
    try {
      const [a, g, h] = await Promise.all([this.service.actaIA(this.id()), this.service.grabaciones(this.id()), this.service.hablantes(this.id())]);
      this.hablantes.set(h);
      this.permisoProcesar.set(await this.service.puedeProcesar(this.id()));
      this.actaIA.set(a?.analisis || a?.transcripcion ? a : null);
      this.grabaciones.set(g);
    } catch { /* la ficha sigue sin esta tarjeta */ }
  }
  sincronizandoCalendar = signal(false);
  cancelando = signal(false);

  esOrganizadorOAdmin = computed(() => {
    const d = this.detalle();
    if (!d) return false;
    return d.reunion.organizador_id === this.userService.profile()?.id || this.userService.hasRole('admin');
  });

  /** EO11 — lo decide el servidor: organizador, quien grabó primero o admin. */
  private permisoProcesar = signal(false);
  puedeProcesar = computed(() => this.esOrganizadorOAdmin() || this.permisoProcesar());
  private notaCargada = { reunion: '', texto: '' };

  menciones(m: NonNullable<NonNullable<ActaIA['analisis']>['menciones']>): string {
    return [m.personas, m.obras, m.proveedores, m.sistemas].flatMap((x) => x ?? []).join(' · ');
  }

  acuerdosSinTarea = computed(() =>
    (this.detalle()?.acuerdos ?? []).filter((a) => a.responsable_id && !a.tarea_id).length,
  );

  async ngOnInit() {
    const id = this.route.snapshot.paramMap.get('id');
    if (!id) { void this.router.navigate(['/reuniones']); return; }
    this.id.set(id);
    await this.cargar();
  }

  async cargar() {
    this.cargando.set(!this.detalle() || this.detalle()!.reunion.id !== this.id());
    try {
      const d = await this.service.detalle(this.id());
      this.detalle.set(d);
      this.resumenEdit.set(d.acta?.resumen ?? '');
      void this.cargarIA();
      const miNota = d.notas.find((n) => n.es_mia);
      // Lo que se está escribiendo no se pisa al refrescar (grabar, fotos, reprocesar).
      const texto = miNota?.texto ?? '';
      if (this.notaCargada.reunion !== this.id() || this.notaPropia() === this.notaCargada.texto) this.notaPropia.set(texto);
      this.notaCargada = { reunion: this.id(), texto };
      const rutas = d.notas.flatMap((n) => (n.fotos ?? []).map((f) => f.path));
      if (rutas.length) this.fotosNotas.set(await this.signedUrlCache.signedMany('reuniones', rutas));
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo abrir la reunión'), e instanceof Error ? e.message : undefined);
      void this.router.navigate(['/reuniones']);
    } finally {
      this.cargando.set(false);
    }
  }

  async guardarActa() {
    this.guardandoActa.set(true);
    try {
      await this.service.guardarActa(this.id(), this.resumenEdit());
      this.toast.success(this.i18n.t('Resumen guardado'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar el resumen'), e instanceof Error ? e.message : undefined);
    } finally {
      this.guardandoActa.set(false);
    }
  }

  async aprobarYEnviar() {
    this.aprobando.set(true);
    try {
      const n = await this.service.aprobarActa(this.id());
      try {
        const k = await this.service.enviarMinuta(this.id());
        this.toast.success(this.i18n.t('Acta aprobada'), this.i18n.t('{n} tarea(s) creada(s). La minuta con el PDF salió por correo a {k} persona(s).', { n, k }));
      } catch (e) {
        this.toast.error(this.i18n.t('Acta aprobada, pero la minuta no salió'), e instanceof Error ? e.message : undefined);
      }
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo aprobar el acta'), e instanceof Error ? e.message : undefined);
    } finally {
      this.aprobando.set(false);
    }
  }

  async reenviarMinuta() {
    this.aprobando.set(true);
    try {
      const k = await this.service.enviarMinuta(this.id());
      this.toast.success(this.i18n.t('Minuta enviada'), this.i18n.t('Salió por correo a {k} persona(s), con el PDF adjunto.', { k }));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo enviar la minuta'), e instanceof Error ? e.message : undefined);
    } finally {
      this.aprobando.set(false);
    }
  }

  async guardarNota() {
    this.guardandoNota.set(true);
    try {
      await this.service.guardarNota(this.id(), this.notaPropia());
      this.toast.success(this.i18n.t('Nota guardada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo guardar tu nota'), e instanceof Error ? e.message : undefined);
    } finally {
      this.guardandoNota.set(false);
    }
  }

  async agregarFotos(input: HTMLInputElement) {
    const fotos = Array.from(input.files ?? []);
    input.value = '';
    if (!fotos.length) return;
    this.guardandoNota.set(true);
    try {
      await this.service.agregarFotos(this.id(), fotos);
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo subir la foto'), e instanceof Error ? e.message : undefined);
    } finally {
      this.guardandoNota.set(false);
      await this.cargar();
    }
  }

  async quitarFoto(foto: ReunionFoto) {
    if (!confirm(this.i18n.t('¿Quitar esta foto?'))) return;
    try {
      await this.service.quitarFoto(foto.id);
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo quitar la foto'), e instanceof Error ? e.message : undefined);
    }
  }

  async asignarResponsable(acuerdoId: string, usuarioId: string | null) {
    if (!usuarioId) return;
    try {
      await this.service.asignarResponsable(acuerdoId, usuarioId);
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo asignar el responsable'), e instanceof Error ? e.message : undefined);
    }
  }

  onResponsableElegido(sel: UserPickerSelection) {
    this.nuevoAcuerdoResponsable.set(sel.usuario_id ? { id: sel.usuario_id, nombre: sel.nombre } : null);
  }

  async crearAcuerdo() {
    const texto = this.nuevoAcuerdoTexto().trim();
    if (!texto) return;
    this.creandoAcuerdo.set(true);
    try {
      await this.service.crearAcuerdo(this.id(), texto, this.nuevoAcuerdoResponsable()?.id ?? null, this.nuevoAcuerdoFecha() || null);
      this.nuevoAcuerdoTexto.set('');
      this.nuevoAcuerdoResponsable.set(null);
      this.nuevoAcuerdoFecha.set('');
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo agregar el acuerdo'), e instanceof Error ? e.message : undefined);
    } finally {
      this.creandoAcuerdo.set(false);
    }
  }

  async crearTareas() {
    this.creandoTareas.set(true);
    try {
      const n = await this.service.crearTareasDeAcuerdos(this.id());
      this.toast.success(this.i18n.t('{n} tarea(s) creada(s)', { n }));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudieron crear las tareas'), e instanceof Error ? e.message : undefined);
    } finally {
      this.creandoTareas.set(false);
    }
  }

  async reintentarCalendar() {
    this.sincronizandoCalendar.set(true);
    try {
      const r = await this.service.reintentarSincronizacion(this.id(), 'crear');
      if (r.conectado) this.toast.success(this.i18n.t('Sincronizado con Google Calendar'));
      else if (r.motivo === 'no_configurado') this.toast.error(this.i18n.t('Google Calendar no está conectado'), r.mensaje);
      else this.toast.error(this.i18n.t('No se pudo sincronizar con Google Calendar'), r.mensaje);
      await this.cargar();
    } finally {
      this.sincronizandoCalendar.set(false);
    }
  }

  async cancelarReunion() {
    if (!confirm(this.i18n.t('¿Cancelar esta reunión? Se avisará por Google Calendar si está conectado.'))) return;
    this.cancelando.set(true);
    try {
      await this.service.cancelar(this.id());
      this.toast.success(this.i18n.t('Reunión cancelada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo cancelar la reunión'), e instanceof Error ? e.message : undefined);
    } finally {
      this.cancelando.set(false);
    }
  }

  async copiarInvitacion() {
    const d = this.detalle();
    if (!d) return;
    const inicio = new Date(d.reunion.inicio).toLocaleString(localeActual(this.i18n.idioma()), { dateStyle: 'full', timeStyle: 'short' });
    const texto = [
      d.reunion.titulo,
      inicio,
      d.reunion.enlace ? `Enlace: ${d.reunion.enlace}` : 'Calendar no está conectado todavía — comparte el enlace por tu cuenta.',
      `Participantes: ${d.participantes.map((p) => p.nombre).join(', ')}`,
    ].join('\n');
    try {
      await navigator.clipboard.writeText(texto);
      this.toast.success(this.i18n.t('Invitación copiada'));
    } catch {
      this.toast.error(this.i18n.t('No se pudo copiar'));
    }
  }

  fechaLarga(iso: string): string {
    return new Date(iso).toLocaleDateString(localeActual(this.i18n.idioma()), { day: 'numeric', month: 'short', year: 'numeric' });
  }
  horaRango(inicio: string, fin: string): string {
    const opts: Intl.DateTimeFormatOptions = { hour: 'numeric', minute: '2-digit' };
    return `${new Date(inicio).toLocaleTimeString(localeActual(this.i18n.idioma()), opts)}-${new Date(fin).toLocaleTimeString(localeActual(this.i18n.idioma()), opts)}`;
  }
}
