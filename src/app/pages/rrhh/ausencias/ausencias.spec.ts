// Barrido RRHH — «Días laborables» del formulario de ausencias debe recalcularse al
// cambiar las fechas (antes era un computed() sobre valores no-signal: se quedaba en 0).
import { TestBed } from '@angular/core/testing';
import { describe, it, expect } from 'vitest';
import { Ausencias } from './ausencias';
import { AusenciasService } from '../../../../shared/services/ausencias.service';
import { EmpleadosService } from '../../../../shared/services/empleados.service';
import { UserService } from '../../../core/services/user.service';
import { NotificacionesService } from '../../../../shared/services/notificaciones.service';
import { ToastService } from '../../../../shared/services/toast.service';

function crear() {
  TestBed.configureTestingModule({
    imports: [Ausencias],
    providers: [
      { provide: AusenciasService, useValue: { getAll: async () => [] } },
      { provide: EmpleadosService, useValue: { getAll: async () => [] } },
      { provide: UserService, useValue: {} },
      { provide: NotificacionesService, useValue: {} },
      { provide: ToastService, useValue: { error: () => {}, success: () => {}, warning: () => {} } },
    ],
  });
  return TestBed.createComponent(Ausencias).componentInstance;
}

describe('Ausencias — diasCalculados', () => {
  it('se recalcula al cambiar las fechas (lunes a viernes = 5)', () => {
    const comp = crear();
    expect(comp.diasCalculados()).toBe(0);
    comp.form.patchValue({ fecha_inicio: '2026-12-07', fecha_fin: '2026-12-11' });
    expect(comp.diasCalculados()).toBe(5);
  });

  it('sábado a domingo = 0 días laborables', () => {
    const comp = crear();
    comp.form.patchValue({ fecha_inicio: '2026-12-05', fecha_fin: '2026-12-06' });
    expect(comp.diasCalculados()).toBe(0);
  });

  it('vuelve a 0 después de reset()', () => {
    const comp = crear();
    comp.form.patchValue({ fecha_inicio: '2026-12-07', fecha_fin: '2026-12-11' });
    expect(comp.diasCalculados()).toBe(5);
    comp.form.reset({ tipo: 'vacaciones' });
    expect(comp.diasCalculados()).toBe(0);
  });
});
