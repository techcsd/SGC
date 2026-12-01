import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { VetoAccionDrawer } from './veto-accion-drawer';
import { VetoPersonalService } from '../../services/veto-personal.service';

function crear(svc: Partial<VetoPersonalService>) {
  TestBed.configureTestingModule({
    imports: [VetoAccionDrawer],
    providers: [{ provide: VetoPersonalService, useValue: svc }],
  });
  const fixture = TestBed.createComponent(VetoAccionDrawer);
  fixture.componentRef.setInput('modo', 'vetar');
  fixture.componentRef.setInput('personalId', 'p1');
  fixture.componentRef.setInput('vetoId', 'v1');
  return fixture.componentInstance;
}

describe('ED — VetoAccionDrawer', () => {
  it('el motivo debe tener al menos 15 caracteres (se cuentan sin espacios de los bordes)', () => {
    const c = crear({});
    c.motivo.set('  corto  ');
    expect(c.valido()).toBe(false);
    c.motivo.set('x'.repeat(15));
    expect(c.valido()).toBe(true);
  });

  it('no llama al servidor con motivo corto', async () => {
    const vetar = vi.fn();
    const c = crear({ vetar });
    c.motivo.set('muy corto');
    await c.confirmar();
    expect(vetar).not.toHaveBeenCalled();
  });

  it('vetar envía categoría y motivo recortado, y emite hecho', async () => {
    const vetar = vi.fn(async () => ({ veto_id: 'v', notificados: 0 }));
    const c = crear({ vetar });
    const hecho = vi.fn();
    c.hecho.subscribe(hecho);
    c.categoria.set('robo_hurto');
    c.motivo.set('  Sustrajo cemento de la bodega  ');
    await c.confirmar();
    expect(vetar).toHaveBeenCalledWith('p1', 'robo_hurto', 'Sustrajo cemento de la bodega');
    expect(hecho).toHaveBeenCalled();
  });

  it('si el servidor falla, guarda el error y no emite hecho', async () => {
    const c = crear({ vetar: async () => { throw { message: 'boom' }; } });
    const hecho = vi.fn();
    c.hecho.subscribe(hecho);
    c.motivo.set('x'.repeat(20));
    await c.confirmar();
    expect(c.error()).toMatchObject({ message: 'boom' });
    expect(hecho).not.toHaveBeenCalled();
  });

  it('levantar usa el id del veto y exige motivo', async () => {
    const levantar = vi.fn(async () => undefined);
    crear({ levantar });
    const fixture = TestBed.createComponent(VetoAccionDrawer);
    fixture.componentRef.setInput('modo', 'levantar');
    fixture.componentRef.setInput('vetoId', 'v9');
    const c2 = fixture.componentInstance;
    c2.motivo.set('Se aclaró el caso con Legal');
    await c2.confirmar();
    expect(levantar).toHaveBeenCalledWith('v9', 'Se aclaró el caso con Legal');
  });
});
