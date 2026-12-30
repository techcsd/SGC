import { Injectable, inject, signal } from '@angular/core';
import { ReunionesService } from './reuniones.service';
import { ALMACEN_TROZOS } from '../utils/almacen-trozos.util';

export { ALMACEN_TROZOS, almacenEnMemoria } from '../utils/almacen-trozos.util';

/** EO6 — «Grabar aquí»: cada parte es un archivo completo (recorder nuevo cada 5 min). Los trozos se guardan en el
 *  navegador hasta subirse, así que sin señal (o si se cierra la pestaña) no se pierden. */
export const PARTE_SEG = 300;
const TOPE_SEG = 3 * 3600;

export type EstadoGrabadora = 'inactivo' | 'grabando' | 'pausado' | 'subiendo' | 'pendiente';

class SinAudio extends Error {
  constructor() { super('No llegó a guardarse audio de la grabación.'); }
}

@Injectable({ providedIn: 'root' })
export class GrabadoraWebService {
  private reuniones = inject(ReunionesService);
  private almacen = inject(ALMACEN_TROZOS);

  private _estado = signal<EstadoGrabadora>('inactivo');
  estado = this._estado.asReadonly();
  private _segundos = signal(0);
  segundos = this._segundos.asReadonly();
  private _nivel = signal(0);
  nivel = this._nivel.asReadonly();
  private _reunionId = signal<string | null>(null);
  reunionId = this._reunionId.asReadonly();

  private _sinGuardar = signal(false);
  /** El navegador no pudo guardar algún trozo (sin espacio): se le avisa a quien graba. */
  sinGuardar = this._sinGuardar.asReadonly();

  private abriendo = false;
  private partesSubidas = 0;
  private stream: MediaStream | null = null;
  private recorder: MediaRecorder | null = null;
  private grabacionId = '';
  private orden = 0;
  private segParte = 0;
  private reloj: ReturnType<typeof setInterval> | null = null;
  private audio: AudioContext | null = null;
  private wakeLock: { release(): Promise<void> } | null = null;
  private subida: Promise<boolean> | null = null;
  private escrituras: Promise<unknown> = Promise.resolve();
  private readonly avisarCierre = (e: BeforeUnloadEvent) => { e.preventDefault(); };

  async iniciar(reunionId: string): Promise<void> {
    if (this._estado() !== 'inactivo' || this.abriendo) return;
    this.abriendo = true;
    try {
      this.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      this.grabacionId = await this.reuniones.crearGrabacionWeb(reunionId);
      this._reunionId.set(reunionId);
      this.orden = 0;
      this.segParte = 0;
      this.partesSubidas = 0;
      this.escrituras = Promise.resolve();
      this.subida = null;
      this._sinGuardar.set(false);
      this._segundos.set(0);
      await this.guardarSesion();
      this.recorder = this.nuevoRecorder(0);
      // Micrófono desconectado o permiso retirado: se cierra con lo que hay.
      this.stream.getTracks().forEach((t) => { t.onended = () => void this.terminar(); });
    } catch (e) {
      this.soltarMicrofono();
      this._reunionId.set(null);
      throw e;
    } finally {
      this.abriendo = false;
    }
    this._estado.set('grabando');
    this.reloj = setInterval(() => this.tic(), 1000);
    window.addEventListener('beforeunload', this.avisarCierre);
    this.medirNivel();
    void this.pedirWakeLock();
  }

  pausar(): void {
    if (this._estado() !== 'grabando') return;
    this.recorder?.pause();
    this._estado.set('pausado');
  }

  continuar(): void {
    if (this._estado() !== 'pausado') return;
    this.recorder?.resume();
    this._estado.set('grabando');
  }

  async terminar(): Promise<void> {
    if (this._estado() !== 'grabando' && this._estado() !== 'pausado') return;
    this._estado.set('subiendo');
    if (this.reloj) clearInterval(this.reloj);
    await this.detener(this.recorder);
    this.recorder = null;
    this.soltarMicrofono();
    await this.guardarSesion();
    await this.cerrar(this._reunionId()!);
  }

  /** Lo que quedó sin subir (sin señal, o la pestaña se cerró grabando). */
  async pendiente(reunionId: string): Promise<boolean> {
    return this._estado() === 'pendiente' && this._reunionId() === reunionId
      || this._estado() === 'inactivo' && (await this.almacen.sesion(reunionId)) !== null;
  }

  async reintentar(reunionId: string): Promise<void> {
    if (this._estado() !== 'inactivo' && this._estado() !== 'pendiente') return;
    this._reunionId.set(reunionId);
    this._estado.set('subiendo');
    await this.cerrar(reunionId);
  }

  private async cerrar(reunionId: string): Promise<void> {
    const sesion = await this.almacen.sesion(reunionId);
    if (!sesion) { this.limpiar(); return; }
    this.grabacionId = sesion.grabacionId;
    this.partesSubidas = sesion.partes ?? 0;
    try {
      if (!(await this.subirPendientes(null))) throw new Error('pendiente');
      // Se declaran las partes que de verdad existen, no las que diría el reloj.
      const total = this.partesSubidas;
      if (!total) { await this.almacen.borrarSesion(reunionId); this.limpiar(); throw new SinAudio(); }
      await this.reuniones.finalizarGrabacion(sesion.grabacionId, total, sesion.segundos);
    } catch (e) {
      if (e instanceof SinAudio) throw e;
      this._estado.set('pendiente');
      window.addEventListener('online', () => void this.reintentar(reunionId), { once: true });
      return;
    }
    await this.almacen.borrarSesion(reunionId);
    try {
      await this.reuniones.procesarGrabacion(sesion.grabacionId);
    } finally {
      this.limpiar();
    }
  }

  /** Sube las partes cerradas; `activa` es la que todavía se está grabando. */
  private subirPendientes(activa: number | null): Promise<boolean> {
    const previa = (this.subida ?? Promise.resolve(true)).catch(() => true);
    const esta = previa.then(async () => {
      await this.escrituras;
      for (const p of await this.almacen.partes(this.grabacionId)) {
        if (p.orden === activa) continue;
        try { await this.reuniones.subirParte(this.grabacionId, p.orden, p.blob, p.segundos); }
        catch { return false; }
        this.partesSubidas = Math.max(this.partesSubidas, p.orden + 1);
        await this.guardarSesion();
        await this.almacen.borrarParte(this.grabacionId, p.orden);
      }
      return true;
    });
    this.subida = esta;
    return esta;
  }

  private tic(): void {
    if (this._estado() !== 'grabando') return;
    this.segParte++;
    this._segundos.update((s) => s + 1);
    if (this._segundos() >= TOPE_SEG) { void this.terminar(); return; }
    if (this.segParte >= PARTE_SEG) void this.rotar();
  }

  private async rotar(): Promise<void> {
    const viejo = this.recorder;
    const cerrando = this.detener(viejo);
    this.orden++;
    this.segParte = 0;
    this.recorder = this.nuevoRecorder(this.orden);
    await cerrando;
    await this.guardarSesion();
    await this.subirPendientes(this.orden);
  }

  private nuevoRecorder(orden: number): MediaRecorder {
    const tipo = MediaRecorder.isTypeSupported('audio/webm;codecs=opus') ? 'audio/webm;codecs=opus' : 'audio/webm';
    const r = new MediaRecorder(this.stream!, { mimeType: tipo, audioBitsPerSecond: 32_000 });
    r.ondataavailable = (e) => {
      if (!e.data.size) return;
      const segundos = orden === this.orden ? this.segParte : PARTE_SEG;
      this.escrituras = this.escrituras.then(async () => {
        await this.almacen.agregar(this.grabacionId, orden, e.data, segundos);
        await this.guardarSesion();
      }).catch(() => this._sinGuardar.set(true));
    };
    r.start(10_000);
    return r;
  }

  private detener(r: MediaRecorder | null): Promise<void> {
    if (!r || r.state === 'inactive') return Promise.resolve();
    return new Promise<void>((ok) => { r.onstop = () => ok(); r.stop(); });
  }

  private guardarSesion() {
    return this.almacen.guardarSesion({ grabacionId: this.grabacionId, reunionId: this._reunionId()!, segundos: this._segundos(), partes: this.partesSubidas });
  }

  private medirNivel(): void {
    if (typeof AudioContext === 'undefined' || !this.stream) return;
    this.audio = new AudioContext();
    const analizador = this.audio.createAnalyser();
    analizador.fftSize = 256;
    this.audio.createMediaStreamSource(this.stream).connect(analizador);
    const datos = new Uint8Array(analizador.fftSize);
    const leer = () => {
      if (!this.audio) return;
      analizador.getByteTimeDomainData(datos);
      this._nivel.set(Math.min(1, datos.reduce((m, v) => Math.max(m, Math.abs(v - 128)), 0) / 64));
      window.setTimeout(leer, 200);
    };
    leer();
  }

  private async pedirWakeLock(): Promise<void> {
    const wl = (navigator as Navigator & { wakeLock?: { request(t: 'screen'): Promise<{ release(): Promise<void> }> } }).wakeLock;
    try { this.wakeLock = (await wl?.request('screen')) ?? null; } catch { this.wakeLock = null; }
  }

  private soltarMicrofono(): void {
    this.stream?.getTracks().forEach((t) => t.stop());
    this.stream = null;
    void this.audio?.close();
    this.audio = null;
    void this.wakeLock?.release();
    this.wakeLock = null;
    this._nivel.set(0);
  }

  private limpiar(): void {
    window.removeEventListener('beforeunload', this.avisarCierre);
    this._estado.set('inactivo');
    this._reunionId.set(null);
    this._segundos.set(0);
    this.subida = null;
  }
}
