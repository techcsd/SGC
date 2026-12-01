// Mis tareas — la recarga por realtime es silenciosa (no vuelve al skeleton,
// no borra la lista si falla) y no se suscribe si el componente ya se destruyó.
import { ComponentFixtureAutoDetect, TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { MisTareas } from './mis-tareas';
import { TareasService } from '../../../../shared/services/tareas.service';
import { UserService } from '../../../core/services/user.service';
import { NotificacionesService } from '../../../../shared/services/notificaciones.service';
import { Tarea } from '../../../../shared/models/tarea.model';

function tarea(id: string, titulo = 'T'): Tarea {
  return { id, titulo, estado: 'pendiente', prioridad: 'media' } as unknown as Tarea;
}

function setup(getAsignadasA: (id: string) => Promise<Tarea[]>) {
  let onChange: (() => void) | null = null;
  const subscribeTareas = vi.fn((cb: () => void) => {
    onChange = cb;
    return {} as never;
  });
  TestBed.configureTestingModule({
    imports: [MisTareas],
    providers: [
      {
        provide: TareasService,
        useValue: { getAsignadasA: vi.fn(getAsignadasA), subscribeTareas, unsubscribe: vi.fn(async () => {}) },
      },
      { provide: UserService, useValue: { profile: () => ({ id: 'u1' }) } },
      { provide: NotificacionesService, useValue: { refresh: () => {} } },
      // ngOnInit lo llama el test; sin esto Angular (zoneless) lo corre otra vez solo.
      { provide: ComponentFixtureAutoDetect, useValue: false },
    ],
  });
  // Solo probamos la lógica del componente: sin plantilla no se monta el
  // detalle hijo (que pediría comentarios/historial al servicio).
  TestBed.overrideComponent(MisTareas, { set: { template: '' } });
  const comp = TestBed.createComponent(MisTareas).componentInstance;
  return { comp, subscribeTareas, fire: () => onChange?.() };
}

const flush = () => new Promise((r) => setTimeout(r, 0));

describe('MisTareas', () => {
  it('la recarga por realtime no activa loading y actualiza la lista', async () => {
    let n = 0;
    const { comp, fire } = setup(async () => (++n === 1 ? [tarea('a')] : [tarea('a'), tarea('b')]));
    await comp.ngOnInit();
    const estados: boolean[] = [];
    const orig = comp.loading.set.bind(comp.loading);
    comp.loading.set = (v: boolean) => { estados.push(v); orig(v); };
    fire();
    await flush();
    expect(estados).not.toContain(true);
    expect(comp.loading()).toBe(false);
    expect(comp.tareas().map((t) => t.id)).toEqual(['a', 'b']);
  });

  it('si la recarga falla, conserva la lista y no muestra error', async () => {
    let n = 0;
    const { comp, fire } = setup(async () => {
      if (++n === 1) return [tarea('a')];
      throw new Error('red caída');
    });
    await comp.ngOnInit();
    fire();
    await flush();
    expect(comp.error()).toBe('');
    expect(comp.tareas().map((t) => t.id)).toEqual(['a']);
  });

  it('refresca la tarea abierta en el detalle', async () => {
    let n = 0;
    const { comp, fire } = setup(async () => (++n === 1 ? [tarea('a', 'Viejo')] : [tarea('a', 'Nuevo')]));
    await comp.ngOnInit();
    comp.openDetail(comp.tareas()[0]);
    fire();
    await flush();
    expect(comp.detailTarea()?.titulo).toBe('Nuevo');
  });

  it('no se suscribe si se destruye antes de terminar la carga', async () => {
    let resolver!: (v: Tarea[]) => void;
    const { comp, subscribeTareas } = setup(() => new Promise((r) => (resolver = r)));
    const init = comp.ngOnInit();
    comp.ngOnDestroy();
    resolver([]);
    await init;
    expect(subscribeTareas).not.toHaveBeenCalled();
  });
});
