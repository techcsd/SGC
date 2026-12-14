import { ChangeDetectionStrategy, Component, ElementRef, OnDestroy, OnInit, computed, inject, signal, viewChild } from '@angular/core';
import { RouterLink, ActivatedRoute } from '@angular/router';
import { FormsModule } from '@angular/forms';
import jsQR from 'jsqr';
import { PersonalObraService, LevantamientoHoy } from '../../../../shared/services/personal-obra.service';
import { PersonalPaseListaService, PaseListaVerificacion, PaseListaResultado } from '../../../../shared/services/personal-pase-lista.service';
import { ProyectosService, ObraRef } from '../../../../shared/services/proyectos.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { humanizeError } from '../../../../shared/utils/friendly-error.util';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { parsearCarnetEscaneado } from './pase-lista-qr.util';

type Tono = 'ok' | 'warn' | 'bad' | 'info';
interface BarcodeDetectorLike { detect(src: CanvasImageSource): Promise<{ rawValue: string }[]>; }

const RESULTADO_UI: Record<PaseListaResultado, { palabra: string; tono: Tono; detalle: string }> = {
  misma_obra: { palabra: 'Es de esta obra', tono: 'ok', detalle: 'Compara la cara con la foto del registro. Quedó presente hoy.' },
  ya_marcado: { palabra: 'Ya estaba marcado hoy', tono: 'info', detalle: 'Esta persona ya tiene su presente de hoy.' },
  otra_obra: { palabra: 'Es de otra obra', tono: 'warn', detalle: 'El carnet pertenece a otra obra: no se marca aquí.' },
  vetado: { palabra: 'Persona vetada', tono: 'bad', detalle: 'No se marca presente. Avisa a quien corresponde.' },
  inactivo: { palabra: 'Inactivo', tono: 'bad', detalle: 'La persona ya no está activa en la obra.' },
  reemitido: { palabra: 'Carnet reemitido', tono: 'warn', detalle: 'Este carnet fue reemplazado por uno nuevo: no es válido.' },
  no_existe: { palabra: 'Carnet no encontrado', tono: 'bad', detalle: 'No existe un carnet con ese número.' },
};

/**
 * EI3 — Pase de lista con carnet: el ingeniero escanea el QR (cámara o lector USB), el sistema dice si la persona es
 * de su obra, muestra la foto del registro para comparar la cara y la marca presente en el levantamiento de hoy.
 */
@Component({
  selector: 'app-personal-pase-lista',
  templateUrl: './personal-pase-lista.html',
  styleUrl: './personal-pase-lista.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, FormsModule, TranslatePipe],
})
export class PersonalPaseLista implements OnInit, OnDestroy {
  private service = inject(PersonalPaseListaService);
  private personal = inject(PersonalObraService);
  private proyectos = inject(ProyectosService);
  private toast = inject(ToastService);
  private route = inject(ActivatedRoute);
  protected i18n = inject(I18nService);

  private video = viewChild<ElementRef<HTMLVideoElement>>('video');

  obras = signal<ObraRef[]>([]);
  obraId = signal('');
  lev = signal<LevantamientoHoy | null>(null);
  error = signal('');
  texto = signal('');
  camaraActiva = signal(false);
  camaraError = signal('');
  procesando = signal(false);
  sonido = signal(true);

  res = signal<PaseListaVerificacion | null>(null);
  fotoPersona = signal<string | null>(null);
  fotoDocumento = signal<string | null>(null);
  docAmpliado = signal(false);
  /** Escaneos de otra obra / no marcables en esta sesión (para la lista del día). */
  otraObra = signal<{ nombre: string; obra: string }[]>([]);

  presentes = computed(() => (this.lev()?.personal ?? []).filter((p) => p.presente === true));
  nuevos = computed(() => (this.lev()?.personal ?? []).filter((p) => p.nuevo_hoy));
  faltan = computed(() => (this.lev()?.personal ?? []).filter((p) => p.presente !== true));
  total = computed(() => (this.lev()?.personal ?? []).length);
  cerrado = computed(() => !!this.lev()?.cerrado_at);
  ui = computed(() => (this.res() ? RESULTADO_UI[this.res()!.resultado] : null));

  private stream: MediaStream | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private detector: BarcodeDetectorLike | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private ultimoLeido = { texto: '', en: 0 };
  private audio: AudioContext | null = null;

  async ngOnInit() {
    try { this.sonido.set(localStorage.getItem('pase_lista_sonido') !== '0'); } catch { /* sin almacenamiento */ }
    try {
      this.obras.set(await this.proyectos.getDirectorio('personal'));
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? humanizeError(e).mensaje : 'No se pudieron cargar las obras.');
      return;
    }
    const pre = this.route.snapshot.queryParamMap.get('obra');
    const inicial = pre || (this.obras().length === 1 ? this.obras()[0].id : '');
    if (inicial) { this.obraId.set(inicial); await this.cargar(); }
  }

  ngOnDestroy() { this.detenerCamara(); }

  async elegirObra(id: string) {
    this.obraId.set(id);
    this.res.set(null);
    this.otraObra.set([]);
    await this.cargar();
  }

  async cargar() {
    const obra = this.obraId();
    if (!obra) { this.lev.set(null); return; }
    this.error.set('');
    try {
      this.lev.set(await this.personal.levantamientoDeHoy(obra));
    } catch (e: unknown) {
      this.lev.set(null);
      this.error.set(e instanceof Error ? humanizeError(e).mensaje : 'No se pudo cargar el levantamiento.');
    }
  }

  // ── Entrada: lector USB / escribir el número ───────────────────────────────
  async enviarTexto() {
    const t = this.texto();
    this.texto.set('');
    await this.procesar(t);
  }

  // ── Cámara ────────────────────────────────────────────────────────────────
  async iniciarCamara() {
    this.camaraError.set('');
    if (!navigator.mediaDevices?.getUserMedia) {
      this.camaraError.set(this.i18n.t('Este navegador no permite usar la cámara. Usa el lector o escribe el número.'));
      return;
    }
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
    } catch {
      this.camaraError.set(this.i18n.t('No se pudo abrir la cámara. Revisa el permiso del navegador o escribe el número.'));
      return;
    }
    this.camaraActiva.set(true);
    await Promise.resolve();
    const v = this.video()?.nativeElement;
    if (!v) return;
    v.srcObject = this.stream;
    await v.play().catch(() => undefined);
    const BD = (globalThis as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => BarcodeDetectorLike }).BarcodeDetector;
    try { this.detector = BD ? new BD({ formats: ['qr_code'] }) : null; } catch { this.detector = null; }
    this.ciclo();
  }

  detenerCamara() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    this.camaraActiva.set(false);
  }

  private ciclo() {
    if (!this.camaraActiva()) return;
    this.timer = setTimeout(async () => {
      const leido = await this.leerFotograma();
      const ahora = Date.now();
      if (leido && !this.procesando() && !(leido === this.ultimoLeido.texto && ahora - this.ultimoLeido.en < 4000)) {
        this.ultimoLeido = { texto: leido, en: ahora };
        await this.procesar(leido);
      }
      this.ciclo();
    }, 200);
  }

  private async leerFotograma(): Promise<string | null> {
    const v = this.video()?.nativeElement;
    if (!v || v.readyState < 2 || !v.videoWidth) return null;
    try {
      if (this.detector) {
        const r = await this.detector.detect(v);
        return r[0]?.rawValue ?? null;
      }
      const c = (this.canvas ??= document.createElement('canvas'));
      const w = Math.min(v.videoWidth, 640);
      const h = Math.round((v.videoHeight * w) / v.videoWidth);
      c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      if (!ctx) return null;
      ctx.drawImage(v, 0, 0, w, h);
      const img = ctx.getImageData(0, 0, w, h);
      return jsQR(img.data, w, h)?.data ?? null;
    } catch {
      return null;
    }
  }

  // ── Proceso de un carnet leído ────────────────────────────────────────────
  async procesar(crudo: string) {
    const obra = this.obraId();
    if (!obra) { this.toast.error(this.i18n.t('Elige primero la obra')); return; }
    const num = parsearCarnetEscaneado(crudo);
    if (!num) { this.avisar('bad'); this.toast.error(this.i18n.t('No parece un carnet'), this.i18n.t('El código leído no es un número de carnet.')); return; }
    if (this.procesando()) return;
    this.procesando.set(true);
    this.fotoPersona.set(null); this.fotoDocumento.set(null); this.docAmpliado.set(false);
    try {
      let r = await this.service.verificar(num, obra);
      if (r.resultado === 'misma_obra' && r.personal_id && !this.cerrado()) {
        try {
          await this.service.marcar(r.personal_id, obra);
        } catch (e: unknown) {
          this.toast.error(this.i18n.t('No se pudo marcar'), e instanceof Error ? humanizeError(e).mensaje : undefined);
          r = { ...r, resultado: 'inactivo' };
        }
      } else if (r.resultado === 'misma_obra' && this.cerrado()) {
        this.toast.error(this.i18n.t('El día ya está cerrado'), this.i18n.t('Después de cerrar no se puede marcar más.'));
      }
      this.res.set(r);
      if (r.resultado === 'otra_obra' || r.resultado === 'vetado' || r.resultado === 'inactivo') {
        this.otraObra.update((l) => [{ nombre: `${r.nombre ?? ''} ${r.apellido ?? ''}`.trim(), obra: r.obra_real?.nombre ?? '' }, ...l].slice(0, 20));
      }
      this.avisar(RESULTADO_UI[r.resultado].tono);
      void this.cargar();
      void this.cargarFotos(r);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo verificar'), e instanceof Error ? humanizeError(e).mensaje : undefined);
      this.avisar('bad');
    } finally {
      this.procesando.set(false);
    }
  }

  private async cargarFotos(r: PaseListaVerificacion) {
    try {
      const [p, d] = await Promise.all([
        r.foto_persona_path ? this.service.fotoUrl(r.foto_persona_path) : Promise.resolve(null),
        r.foto_documento_path ? this.service.fotoUrl(r.foto_documento_path) : Promise.resolve(null),
      ]);
      this.fotoPersona.set(p); this.fotoDocumento.set(d);
    } catch { /* sin foto: la tarjeta lo dice */ }
  }

  /** «No es la persona de la foto»: deja evento + aviso y revierte el presente que se había marcado. */
  async noEsLaPersona() {
    const r = this.res();
    const obra = this.obraId();
    if (!r?.personal_id || !obra) return;
    try {
      await this.service.noCoincide(r.personal_id, obra);
      if (r.resultado === 'misma_obra') await this.personal.levantamientoMarcar(r.personal_id, false);
      this.toast.success(this.i18n.t('Aviso enviado'), this.i18n.t('Quedó registrado que no coincide con la foto.'));
      this.res.set(null);
      await this.cargar();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo registrar'), e instanceof Error ? humanizeError(e).mensaje : undefined);
    }
  }

  siguiente() {
    this.res.set(null);
    this.fotoPersona.set(null); this.fotoDocumento.set(null);
    this.docAmpliado.set(false);
  }

  toggleSonido() {
    this.sonido.update((v) => !v);
    try { localStorage.setItem('pase_lista_sonido', this.sonido() ? '1' : '0'); } catch { /* sin almacenamiento */ }
  }

  /** Pitido + vibración cortos por resultado (se omiten con «Reducir animaciones» o sonido apagado). */
  private avisar(tono: Tono) {
    const reducido = document.documentElement.classList.contains('motion-reduced')
      || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
    try { if (navigator.vibrate && !reducido) navigator.vibrate(tono === 'ok' ? 60 : [80, 60, 80]); } catch { /* sin vibración */ }
    if (!this.sonido() || reducido) return;
    try {
      const Ctx = (globalThis as unknown as { AudioContext?: typeof AudioContext }).AudioContext;
      if (!Ctx) return;
      const ctx = (this.audio ??= new Ctx());
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = tono === 'ok' ? 880 : tono === 'info' ? 660 : 220;
      g.gain.value = 0.08;
      o.connect(g); g.connect(ctx.destination);
      o.start(); o.stop(ctx.currentTime + (tono === 'ok' ? 0.12 : 0.3));
    } catch { /* sin audio */ }
  }
}
