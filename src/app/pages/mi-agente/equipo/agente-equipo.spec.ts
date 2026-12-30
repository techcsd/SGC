// EN3 (RP-00069) — tocar a una persona muestra qué tiene atrasado; «Recordarle» una vez al día.
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { describe, it, expect, vi } from 'vitest';
import { AgenteEquipoTabla } from './agente-equipo';
import { AgentePersonalService } from '../../../../shared/services/agente-personal.service';
import { ToastService } from '../../../../shared/services/toast.service';

describe('AgenteEquipoTabla', () => {
  it('abre el detalle y solo deja recordar una vez', async () => {
    const service = {
      equipoDetalle: vi.fn(async () => ({
        usuario_id: 'u1', nombre: 'Manolo', recordado_hoy: false, hoy: [],
        atrasadas: [{ entrega_id: 'e1', nombre: 'Checklist del vehículo', periodo: '2026-12-26', vence_at: '2026-12-26T13:00:00Z', estado: 'atrasado', vehiculo: 'Kia K2700 · L561114' }],
      })),
      recordarEquipo: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({
      imports: [AgenteEquipoTabla],
      providers: [
        provideRouter([]),
        { provide: AgentePersonalService, useValue: service },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
    const fx = TestBed.createComponent(AgenteEquipoTabla);
    fx.componentRef.setInput('filas', [{ usuario_id: 'u1', nombre: 'Manolo', roles: 'Chofer', entregadas_semana: 0, pendientes: 1, atrasadas: 1, preguntas_sin_respuesta: 0 }]);
    fx.detectChanges();
    (fx.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('tbody button')!.click();
    await fx.whenStable();
    fx.detectChanges();
    expect(service.equipoDetalle).toHaveBeenCalledTimes(1);
    expect((fx.nativeElement as HTMLElement).textContent).toContain('Checklist del vehículo');
    expect((fx.nativeElement as HTMLElement).textContent).toContain('L561114');

    const d = fx.componentInstance.detalle()!;
    await fx.componentInstance.recordar(d);
    await fx.componentInstance.recordar(fx.componentInstance.detalle()!);
    expect(service.recordarEquipo).toHaveBeenCalledTimes(1);
  });

  it('EO1 — abre sola a la persona pedida desde la Oficina 3D y avisa que ya la consumió', async () => {
    const service = { equipoDetalle: vi.fn(async () => null), recordarEquipo: vi.fn() };
    TestBed.configureTestingModule({
      imports: [AgenteEquipoTabla],
      providers: [
        provideRouter([]),
        { provide: AgentePersonalService, useValue: service },
        { provide: ToastService, useValue: { success: vi.fn(), error: vi.fn() } },
      ],
    });
    const fx = TestBed.createComponent(AgenteEquipoTabla);
    const consumido = vi.fn();
    fx.componentInstance.abrirConsumido.subscribe(consumido);
    fx.componentRef.setInput('filas', [{ usuario_id: 'u1', nombre: 'Manolo', roles: 'Chofer', entregadas_semana: 0, pendientes: 1, atrasadas: 1, preguntas_sin_respuesta: 0 }]);
    fx.componentRef.setInput('abrirUsuario', 'u1');
    fx.detectChanges();
    await fx.whenStable();
    expect(service.equipoDetalle).toHaveBeenCalledWith('u1');
    expect(fx.componentInstance.abierta()?.usuario_id).toBe('u1');
    expect(consumido).toHaveBeenCalledTimes(1);
  });
});
