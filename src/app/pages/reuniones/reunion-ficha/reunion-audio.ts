import { Component, ChangeDetectionStrategy, inject, input, signal, computed, effect, untracked, viewChild, ElementRef, DestroyRef } from '@angular/core';
import { ReunionesService, GrabacionReunion, ParteAudio } from '../../../../shared/services/reuniones.service';
import { MensajeriaService } from '../../../../shared/services/mensajeria.service';
import { UserService } from '../../../../app/core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { localeActual } from '../../../../shared/i18n/locale.util';
import { mmss } from './reunion-util-formato';
import { nombreParte, parteEnSegundo, segundoEnGrabacion } from './reunion-audio-util';

interface Grabacion { id: string; fecha: string; partes: ParteAudio[] }
interface Destino { valor: string; nombre: string }

/** Escuchar, descargar, compartir y enviar el audio de la reunión. Pendiente de OK visual (solo clases que ya existen). */
@Component({
  selector: 'app-reunion-audio',
  imports: [TranslatePipe],
  templateUrl: './reunion-audio.html',
  styleUrl: './reunion-ficha.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ReunionAudio {
  private service = inject(ReunionesService);
  private mensajeria = inject(MensajeriaService);
  private userService = inject(UserService);
  private toast = inject(ToastService);
  private i18n = inject(I18nService);

  reunionId = input.required<string>();
  titulo = input.required<string>();
  grabaciones = input.required<GrabacionReunion[]>();

  readonly mmss = mmss;
  private player = viewChild<ElementRef<HTMLAudioElement>>('player');

  lista = signal<Grabacion[]>([]);
  sonando = signal<{ grabacion: string; indice: number } | null>(null);
  url = signal('');
  cargando = signal(false);
  ocupado = signal('');
  destinos = signal<{ chats: Destino[]; personas: Destino[] } | null>(null);
  enviandoDe = signal('');
  destino = signal('');

  readonly puedeCompartir = typeof navigator !== 'undefined' && !!navigator.canShare;

  private blobs = new Map<string, Blob>();
  private urls = new Map<string, string>();
  private saltoPendiente = 0;
  private pedido = 0;

  /** Cambia solo cuando cambian las grabaciones con audio (no en cada recarga de la ficha). */
  private clave = computed(() => this.grabaciones()
    .filter((g) => !g.audio_borrado_at && g.partes_subidas > 0)
    .map((g) => `${g.id}:${g.partes_subidas}`).reverse().join('|'));

  constructor() {
    effect(() => { this.clave(); untracked(() => void this.cargar()); });
    inject(DestroyRef).onDestroy(() => { for (const u of this.urls.values()) URL.revokeObjectURL(u); });
  }

  private async cargar(): Promise<void> {
    const ids = this.clave().split('|').filter(Boolean).map((c) => c.split(':')[0]);
    try {
      const partes = await this.service.partesAudio(ids);
      const fechas = new Map(this.grabaciones().map((g) => [g.id, g.created_at]));
      this.lista.set(ids
        .map((id) => ({ id, fecha: fechas.get(id) ?? '', partes: partes.filter((p) => p.grabacion_id === id) }))
        .filter((g) => g.partes.length));
    } catch { this.lista.set([]); }
  }

  duracion(g: Grabacion): number { return g.partes.reduce((s, p) => s + p.segundos, 0); }
  inicioDe(g: Grabacion, indice: number): number { return g.partes.slice(0, indice).reduce((s, p) => s + p.segundos, 0); }
  fecha(g: Grabacion): string { return new Date(g.fecha).toLocaleString(localeActual(this.i18n.idioma()), { dateStyle: 'medium', timeStyle: 'short' }); }

  private async blob(path: string): Promise<Blob> {
    let b = this.blobs.get(path);
    if (!b) { b = await this.service.descargarAudio(path); this.blobs.set(path, b); }
    return b;
  }

  async reproducir(g: Grabacion, indice: number, desde = 0): Promise<void> {
    const parte = g.partes[indice];
    if (!parte) return;
    const turno = ++this.pedido;
    this.cargando.set(true);
    try {
      let u = this.urls.get(parte.path);
      if (!u) { u = URL.createObjectURL(await this.blob(parte.path)); this.urls.set(parte.path, u); }
      if (turno !== this.pedido) return;
      this.saltoPendiente = desde;
      const mismo = this.url() === u;
      this.sonando.set({ grabacion: g.id, indice });
      this.url.set(u);
      if (mismo) this.listo();
    } catch {
      this.toast.error(this.i18n.t('No se pudo abrir el audio'));
    } finally {
      if (turno === this.pedido) this.cargando.set(false);
    }
  }

  /** El audio de la web (webm) no trae duración y sin ella no deja adelantar: se fuerza a calcularla. */
  listo(): void {
    const a = this.player()?.nativeElement;
    if (!a) return;
    const arrancar = () => { a.currentTime = this.saltoPendiente; this.saltoPendiente = 0; void a.play().catch(() => undefined); };
    if (a.duration === Infinity) {
      a.addEventListener('timeupdate', arrancar, { once: true });
      a.currentTime = 1e7;
    } else arrancar();
  }

  siguiente(): void {
    const s = this.sonando();
    const g = this.lista().find((x) => x.id === s?.grabacion);
    if (s && g && s.indice + 1 < g.partes.length) void this.reproducir(g, s.indice + 1);
  }

  /** Desde la transcripción: salta al minuto que se tocó. */
  irA(todos: { segundo: number; grabacion?: string }[], seg: { segundo: number; grabacion?: string }): void {
    const donde = segundoEnGrabacion(todos, seg, this.lista()[0]?.id ?? '');
    const g = this.lista().find((x) => x.id === donde.grabacionId);
    if (!g) { this.toast.info(this.i18n.t('El audio de esa parte no está disponible')); return; }
    const p = parteEnSegundo(g.partes, donde.segundo);
    void this.reproducir(g, p.indice, p.dentro);
    this.player()?.nativeElement.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  private async archivos(g: Grabacion): Promise<File[]> {
    const out: File[] = [];
    for (let i = 0; i < g.partes.length; i++) {
      const b = await this.blob(g.partes[i].path);
      out.push(new File([b], nombreParte(this.titulo(), g.fecha, i, g.partes.length, g.partes[i].path), { type: (b.type || 'audio/mp4').split(';')[0] }));
    }
    return out;
  }

  private async conAudio(accion: string, g: Grabacion, hacer: (files: File[]) => Promise<void>): Promise<void> {
    if (this.ocupado()) return;
    this.ocupado.set(`${accion}:${g.id}`);
    try {
      await hacer(await this.archivos(g));
    } catch (e) {
      const nombre = (e as Error)?.name;
      if (nombre === 'AbortError') return; // cerró el menú de compartir
      // El navegador exige un toque reciente; con el audio ya bajado, el segundo toque sí abre el menú.
      if (nombre === 'NotAllowedError') this.toast.info(this.i18n.t('El audio ya está listo: toca Compartir otra vez.'));
      else this.toast.error(this.i18n.t('No se pudo completar con el audio'));
    } finally { this.ocupado.set(''); }
  }

  descargar(g: Grabacion): Promise<void> {
    return this.conAudio('descargar', g, async (files) => {
      let archivo: Blob = files[0];
      let nombre = files[0].name;
      if (files.length > 1) {
        const JSZip = (await import('jszip')).default;
        const zip = new JSZip();
        for (const f of files) zip.file(f.name, await f.arrayBuffer());
        archivo = await zip.generateAsync({ type: 'blob' });
        nombre = nombreParte(this.titulo(), g.fecha, 0, 1, 'audio.zip');
      }
      const a = document.createElement('a');
      a.href = URL.createObjectURL(archivo);
      a.download = nombre;
      a.click();
      setTimeout(() => URL.revokeObjectURL(a.href), 60_000);
    });
  }

  compartir(g: Grabacion): Promise<void> {
    return this.conAudio('compartir', g, async (files) => {
      if (!navigator.canShare?.({ files })) { this.toast.info(this.i18n.t('Este navegador no permite compartir el archivo; descárgalo.')); return; }
      await navigator.share({ files, title: this.titulo() });
    });
  }

  async abrirEnvio(g: Grabacion): Promise<void> {
    this.enviandoDe.set(this.enviandoDe() === g.id ? '' : g.id);
    this.destino.set('');
    const yo = this.userService.profile()?.id;
    if (!this.enviandoDe() || this.destinos() || !yo) return;
    try {
      const gente = await this.mensajeria.getDirectorio();
      const chats = await this.mensajeria.getConversaciones(yo, new Map(gente.map((p) => [p.id, p.nombre])));
      this.destinos.set({
        chats: chats.filter((c) => c.tipo === 'grupo').map((c) => ({ valor: `c:${c.id}`, nombre: c.tituloMostrado ?? c.nombre ?? '' })),
        personas: gente.filter((p) => p.id !== yo).map((p) => ({ valor: `u:${p.id}`, nombre: p.nombre })),
      });
    } catch { this.toast.error(this.i18n.t('No se pudo cargar la lista de personas')); this.enviandoDe.set(''); }
  }

  enviar(g: Grabacion): Promise<void> {
    const [tipo, id] = this.destino().split(':');
    const yo = this.userService.profile()?.id;
    if (!id || !yo) return Promise.resolve();
    return this.conAudio('enviar', g, async (files) => {
      const conv = tipo === 'u' ? await this.mensajeria.crearDirecta(id) : id;
      await this.mensajeria.enviarMensaje(conv, yo, `${this.i18n.t('Audio de la reunión')}: ${this.titulo()} (${this.fecha(g)})`, null);
      // Sin texto, cada parte se oye dentro del chat.
      for (const f of files) await this.mensajeria.enviarMensaje(conv, yo, null, f);
      this.enviandoDe.set('');
      this.toast.success(this.i18n.t('Audio enviado por Mensajes'));
    });
  }
}
