import { TestBed } from '@angular/core/testing';
import { vi, describe, it, expect, beforeEach, afterEach } from 'vitest';
import { GrabadoraWebService, ALMACEN_TROZOS, almacenEnMemoria, PARTE_SEG } from './grabadora-web.service';
import { ReunionesService } from './reuniones.service';

class RecorderFalso {
  static todos: RecorderFalso[] = [];
  static isTypeSupported = () => true;
  state = 'inactive';
  ondataavailable: ((e: { data: Blob }) => void) | null = null;
  onstop: (() => void) | null = null;
  constructor() { RecorderFalso.todos.push(this); }
  start() { this.state = 'recording'; }
  pause() { this.state = 'paused'; }
  resume() { this.state = 'recording'; }
  stop() { this.state = 'inactive'; this.ondataavailable?.({ data: new Blob(['audio']) }); this.onstop?.(); }
}

const pista: { stop(): void; onended?: (() => void) | null } = { stop() {} };

const reuniones = {
  crearGrabacionWeb: vi.fn(async () => 'g1'),
  subirParte: vi.fn(async (_g: string, _o: number, _b: Blob, _s: number) => {}),
  finalizarGrabacion: vi.fn(async (_g: string, _n: number, _d: number) => {}),
  procesarGrabacion: vi.fn(async (_g: string) => {}),
};

describe('GrabadoraWebService', () => {
  let grabadora: GrabadoraWebService;

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    RecorderFalso.todos = [];
    vi.stubGlobal('MediaRecorder', RecorderFalso);
    vi.stubGlobal('navigator', { mediaDevices: { getUserMedia: async () => ({ getTracks: () => [pista] }) }, onLine: true });
    TestBed.configureTestingModule({
      providers: [
        { provide: ReunionesService, useValue: reuniones },
        { provide: ALMACEN_TROZOS, useFactory: almacenEnMemoria },
      ],
    });
    grabadora = TestBed.inject(GrabadoraWebService);
  });
  afterEach(() => { vi.useRealTimers(); vi.unstubAllGlobals(); });

  it('parte cada 5 minutos con un recorder nuevo y sube cada parte', async () => {
    await grabadora.iniciar('r1');
    await vi.advanceTimersByTimeAsync((PARTE_SEG + 10) * 1000);
    expect(RecorderFalso.todos.length).toBe(2);
    expect(reuniones.subirParte).toHaveBeenCalledWith('g1', 0, expect.any(Blob), PARTE_SEG);

    await grabadora.terminar();
    expect(reuniones.finalizarGrabacion).toHaveBeenCalledWith('g1', 2, PARTE_SEG + 10);
    expect(reuniones.procesarGrabacion).toHaveBeenCalledWith('g1');
    expect(grabadora.estado()).toBe('inactivo');
  });

  it('la pausa no cuenta tiempo', async () => {
    await grabadora.iniciar('r1');
    await vi.advanceTimersByTimeAsync(3000);
    grabadora.pausar();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(grabadora.segundos()).toBe(3);
    grabadora.continuar();
    await grabadora.terminar();
  });

  it('sin señal el trozo se queda guardado y sube al reintentar', async () => {
    reuniones.subirParte.mockRejectedValueOnce(new Error('sin red'));
    await grabadora.iniciar('r1');
    await vi.advanceTimersByTimeAsync(2000);
    await grabadora.terminar();
    expect(grabadora.estado()).toBe('pendiente');
    expect(reuniones.finalizarGrabacion).not.toHaveBeenCalled();

    await grabadora.reintentar('r1');
    expect(reuniones.finalizarGrabacion).toHaveBeenCalledWith('g1', 1, 2);
    expect(grabadora.estado()).toBe('inactivo');
  });

  it('dos clics seguidos en «Grabar aquí» abren una sola grabación', async () => {
    await Promise.all([grabadora.iniciar('r1'), grabadora.iniciar('r1')]);
    expect(reuniones.crearGrabacionWeb).toHaveBeenCalledTimes(1);
    expect(RecorderFalso.todos.length).toBe(1);
    await grabadora.terminar();
  });

  it('si el micrófono se corta, cierra la grabación y declara solo las partes que existen', async () => {
    await grabadora.iniciar('r1');
    await vi.advanceTimersByTimeAsync(2000);
    pista.onended?.();
    await vi.advanceTimersByTimeAsync((PARTE_SEG + 10) * 1000);
    expect(reuniones.finalizarGrabacion).toHaveBeenCalledWith('g1', 1, 2);
    expect(grabadora.estado()).toBe('inactivo');
  });

  it('una escritura fallida no apaga las siguientes', async () => {
    const almacen = TestBed.inject(ALMACEN_TROZOS);
    vi.spyOn(almacen, 'agregar').mockRejectedValueOnce(new Error('sin espacio'));
    await grabadora.iniciar('r1');
    await vi.advanceTimersByTimeAsync((PARTE_SEG + 5) * 1000);
    await grabadora.terminar();
    expect(grabadora.sinGuardar()).toBe(true);
    expect(reuniones.subirParte).toHaveBeenCalledWith('g1', 1, expect.any(Blob), 5);
    expect(reuniones.finalizarGrabacion).toHaveBeenCalledWith('g1', 2, PARTE_SEG + 5);
  });
});
