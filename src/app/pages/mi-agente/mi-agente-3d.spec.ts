// EO1 — Oficina 3D de Mi agente: estilos de la escena cargados sin abrir Tecnología y acciones del panel por tipo de escritorio.
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { MiAgente3d } from './mi-agente-3d';
import { AgentePersonalService } from '../../../shared/services/agente-personal.service';
import { ToastService } from '../../../shared/services/toast.service';
import { SupabaseService } from '../../core/services/supabase.service';
import type { AgentePanel, AgenteEquipoFila } from '../../../shared/models/agente-personal.model';

const solicitud = (id: string, de: string, para: string) => ({
  id, de_usuario: de, de_nombre: de, para_usuario: para, para_nombre: para, pregunta: '¿Y la OC?', estado: 'abierta' as const,
  respuesta: null, respondida_por: null, intentos: 0, created_at: '',
});
const panel: AgentePanel = {
  agente: null, entregas: [], recordatorios: [], informes: [],
  solicitudes: [solicitud('s1', 'yo', 'u2'), solicitud('s2', 'u3', 'yo')],
  contadores: { por_entregar: 0, atrasadas: 0, recordatorios: 0, preguntas: 1 },
};
const equipo: AgenteEquipoFila[] = [{ usuario_id: 'u1', nombre: 'Manuel', roles: 'Chofer', entregadas_semana: 0, pendientes: 0, atrasadas: 14, preguntas_sin_respuesta: 0 }];

describe('MiAgente3d (EO1)', () => {
  let servicio: { recordarEquipo: ReturnType<typeof vi.fn>; solicitudCrear: ReturnType<typeof vi.fn> };

  beforeEach(() => {
    servicio = { recordarEquipo: vi.fn(async () => undefined), solicitudCrear: vi.fn(async () => undefined) };
    TestBed.configureTestingModule({
      providers: [
        provideRouter([]),
        { provide: AgentePersonalService, useValue: servicio },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn(), errorFrom: vi.fn() } },
        { provide: SupabaseService, useValue: { client: { rpc: async () => ({ data: null }) } } },
      ],
    });
  });
  afterEach(() => document.querySelectorAll('app-mi-agente-3d').forEach((e) => e.remove()));

  async function crear(seleccion: string | null = null) {
    const fx = TestBed.createComponent(MiAgente3d);
    fx.componentRef.setInput('panel', panel);
    fx.componentRef.setInput('miId', 'yo');
    fx.componentRef.setInput('equipo', equipo);
    document.body.appendChild(fx.nativeElement);
    fx.componentInstance.seleccion.set(seleccion);
    fx.detectChanges();
    await fx.whenStable();
    fx.detectChanges();
    return fx;
  }
  const boton = (el: HTMLElement, texto: string) =>
    [...el.querySelectorAll('button')].find((b) => b.textContent!.trim() === texto) as HTMLButtonElement | undefined;

  it('posiciona las etiquetas sin haber abierto la Oficina de Tecnología y separa nombre de conteo', async () => {
    const fx = await crear();
    const lienzo = (fx.nativeElement as HTMLElement).querySelector('.ma3d__lienzo')!;
    // lo mismo que crea oficina-3d.escena.ts fuera de la plantilla
    lienzo.innerHTML = '<div class="of3d__etiquetas"><div class="of3d__tag"><b>Manuel</b><span class="of3d__tag-sub">14 entregas atrasadas</span></div></div>';
    expect(getComputedStyle(lienzo.querySelector('.of3d__etiquetas')!).position).toBe('absolute');
    const sub = getComputedStyle(lienzo.querySelector('.of3d__tag-sub')!);
    expect(sub.display).toBe('block');
    expect(sub.marginTop).toBe('2px');
  });

  it('equipo: recuerda con el texto editable y queda «Ya se le recordó hoy»', async () => {
    const fx = await crear('u_u1');
    const el = fx.nativeElement as HTMLElement;
    const area = el.querySelector('textarea')!;
    expect(area.value).toContain('14');
    area.value = 'Ponte al día';
    area.dispatchEvent(new Event('input'));
    boton(el, 'Recordarle')!.click();
    await fx.whenStable();
    fx.detectChanges();
    expect(servicio.recordarEquipo).toHaveBeenCalledWith('u1', 'Ponte al día');
    expect(boton(el, 'Ya se le recordó hoy')!.disabled).toBe(true);
  });

  it('equipo: el 22023 del servidor deshabilita el botón', async () => {
    servicio.recordarEquipo.mockRejectedValue({ code: '22023', message: 'Ya se le recordó hoy.' });
    const fx = await crear('u_u1');
    await fx.componentInstance.recordar('u1');
    fx.detectChanges();
    expect(boton(fx.nativeElement, 'Ya se le recordó hoy')!.disabled).toBe(true);
  });

  it('equipo: «Escribirle» abre el chat y «Ver detalle en Mi equipo» emite la persona', async () => {
    const fx = await crear('u_u1');
    const nav = vi.spyOn(TestBed.inject(Router), 'navigate').mockResolvedValue(true);
    const emitidos: string[] = [];
    fx.componentInstance.verEquipo.subscribe((id) => emitidos.push(id));
    boton(fx.nativeElement, 'Escribirle')!.click();
    boton(fx.nativeElement, 'Ver detalle en Mi equipo')!.click();
    expect(nav).toHaveBeenCalledWith(['/mensajes'], { queryParams: { dm: 'u1' } });
    expect(emitidos).toEqual(['u1']);
  });

  it('pregunta: «Insistir» solo si soy yo quien espera', async () => {
    const fx = await crear('u_u2');
    const el = fx.nativeElement as HTMLElement;
    expect(el.querySelector('textarea')!.value).toBe('¿Pudiste ver lo que te pregunté?');
    boton(el, 'Insistir')!.click();
    await fx.whenStable();
    expect(servicio.solicitudCrear).toHaveBeenCalledWith('u2', '¿Pudiste ver lo que te pregunté?');
    fx.componentInstance.seleccion.set('u_u3');
    fx.detectChanges();
    expect(boton(el, 'Insistir')).toBeUndefined();
    expect(el.querySelector('textarea')).toBeNull();
  });

  it('yo: «Pedirle algo»; el panel toma el foco y Esc lo cierra', async () => {
    const fx = await crear('yo');
    const el = fx.nativeElement as HTMLElement;
    expect(boton(el, 'Pedirle algo')).toBeTruthy();
    expect(el.querySelector('textarea')).toBeNull();
    expect(document.activeElement).toBe(el.querySelector('.ma3d__panel'));
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    fx.detectChanges();
    expect(el.querySelector('.ma3d__panel')).toBeNull();
  });
});
