// EN1 (RP-00068) — completar un preventivo desde el panel saca al vehículo del banner sin recargar la página.
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { ActivatedRoute } from '@angular/router';
import { describe, it, expect, vi } from 'vitest';
import { Mantenimientos } from './mantenimientos';
import { MantenimientosService } from '../../../../shared/services/mantenimientos.service';
import { VehiculosService } from '../../../../shared/services/vehiculos.service';
import { ProveedoresService } from '../../../../shared/services/proveedores.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { MotionService } from '../../../../shared/services/motion.service';
import { UserService } from '../../../core/services/user.service';
import { DatosPruebaService } from '../../../../shared/services/datos-prueba.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { FormularioIaService } from '../../../../shared/services/formulario-ia.service';
import { PrivacidadService } from '../../../../shared/services/privacidad.service';
import { FlotaConfigService } from '../../../../shared/services/flota-config.service';

const fuso = (ultimo: number) => ({
  id: 'v1', placa: 'L571938', marca: 'Mitsubishi', modelo: 'Fuso', activo: true, estado: 'disponible',
  medida_uso: 'km', kilometraje: 17421, km_ultimo_mantenimiento: ultimo, intervalo_mantenimiento_km: 5000,
});
const pendiente = {
  id: 'm1', vehiculo_id: 'v1', tipo: 'preventivo', estado: 'pendiente', descripcion: 'x', fecha: '2026-12-21',
  costo: null, kilometraje_al_mantenimiento: 17421, proveedor: null, notas: null, fotos: [], adjuntos: [],
};

function crear() {
  const vehiculos = { getAll: vi.fn().mockResolvedValueOnce([fuso(11420)]).mockResolvedValue([fuso(17421)]) };
  const servicio = {
    getAll: vi.fn(async () => [pendiente]),
    getProveedoresFlota: vi.fn(async () => []),
    update: vi.fn(async (_id: string, p: object) => ({ ...pendiente, ...p })),
    validarKm: vi.fn(async () => null),
    getFotoUrl: vi.fn(async () => null),
    setFotos: vi.fn(async () => undefined),
  };
  TestBed.configureTestingModule({
    providers: [
      { provide: MantenimientosService, useValue: servicio },
      { provide: VehiculosService, useValue: vehiculos },
      { provide: ProveedoresService, useValue: {} },
      { provide: ToastService, useValue: { success: vi.fn(), warning: vi.fn(), error: vi.fn() } },
      { provide: MotionService, useValue: { momento: vi.fn() } },
      { provide: ActivatedRoute, useValue: { snapshot: { queryParamMap: { get: () => null } } } },
      { provide: UserService, useValue: { hasRole: () => false, esFlotaElevado: signal(false) } },
      { provide: DatosPruebaService, useValue: {} },
      { provide: DatosPruebaViewService, useValue: { ver: signal(false), visibles: (l: unknown[]) => l } },
      { provide: FormularioIaService, useValue: {} },
      { provide: PrivacidadService, useValue: { miConsentimiento: async () => false } },
      { provide: FlotaConfigService, useValue: { umbralPrecitaKm: signal(500), umbralPrecitaHoras: signal(25) } },
    ],
  });
  const comp = TestBed.runInInjectionContext(() => new Mantenimientos());
  return { comp, servicio, vehiculos };
}

describe('Mantenimientos — banner', () => {
  it('completar desde el panel saca al vehículo del banner', async () => {
    const { comp, servicio } = crear();
    await comp.ngOnInit();
    comp.mantenimientos.set([]); // sin mantenimiento abierto el Fuso aparece vencido
    expect(comp.vehiculosMantenimiento().map((x) => x.v.id)).toEqual(['v1']);
    comp.mantenimientos.set([pendiente] as never);
    comp.openEdit(pendiente as never);
    comp.form.patchValue({ estado: 'completado' });
    await comp.onSave();
    expect(servicio.update).toHaveBeenCalled();
    expect(comp.vehiculosMantenimiento()).toEqual([]);
  });

  it('completar un preventivo sin km no guarda', async () => {
    const { comp, servicio } = crear();
    await comp.ngOnInit();
    comp.openEdit(pendiente as never);
    comp.form.patchValue({ estado: 'completado', kilometraje_al_mantenimiento: null });
    await comp.onSave();
    expect(servicio.update).not.toHaveBeenCalled();
    expect(comp.saveError()).toContain('kilometraje');
  });
});
