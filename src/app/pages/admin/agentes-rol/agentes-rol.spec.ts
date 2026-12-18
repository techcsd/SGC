// EK1 — Admin › Agentes por rol: roles con conteo, «Propuesta», detector limitado a la lista cerrada, validación de
// días/hora, y costo «—» cuando la RLS bloquea uso_ia. Sin red: el servicio se simula.
import { TestBed } from '@angular/core/testing';
import { signal } from '@angular/core';
import { describe, it, expect, beforeEach, vi } from 'vitest';
import { AdminAgentesRol } from './agentes-rol';
import { AgentePersonalService } from '../../../../shared/services/agente-personal.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { UserService } from '../../../core/services/user.service';
import { TelemetryService } from '../../../../shared/services/telemetry.service';
import { DETECTORES, AgentePlantillaRol, RolConAgentes } from '../../../../shared/models/agente-personal.model';

const plantilla = (o: Partial<AgentePlantillaRol> = {}): AgentePlantillaRol => ({
  rol_id: 1, activo: true, instrucciones: '', herramientas: [],
  autonomia: { solo: ['recordar'], borrador: ['tareas'], nunca: ['dinero'] },
  reportes: [{ tipo: 'dia', hora: '18:00', dias: [1, 2, 3, 4, 5] }],
  tope_diario_usd: 0.5, persona_puede_cambiar_hora: true, ve_equipo_de: [], semilla_ek: true, ...o,
});

describe('AdminAgentesRol', () => {
  let svc: Record<string, ReturnType<typeof vi.fn>>;
  const roles: RolConAgentes[] = [
    { id: 1, codigo: 'ingeniero', nombre: 'Ingeniero de Campo', personas: 13, plantilla: plantilla() },
    { id: 2, codigo: 'chofer', nombre: 'Chofer', personas: 9, plantilla: null },
  ];

  beforeEach(() => {
    svc = {
      rolesConAgentes: vi.fn(async () => roles),
      costoMesPorRol: vi.fn(async () => null),
      entregablesDeRol: vi.fn(async () => []),
      entregableGuardar: vi.fn(async () => undefined),
      plantillaGuardar: vi.fn(async () => undefined),
    };
    TestBed.configureTestingModule({
      providers: [
        { provide: AgentePersonalService, useValue: svc },
        { provide: ToastService, useValue: { success: vi.fn(), errorFrom: vi.fn(), error: vi.fn() } },
        { provide: UserService, useValue: { roles: signal(['admin']), esDesarrollador: signal(false) } },
        { provide: TelemetryService, useValue: { reportCaught: vi.fn() } },
      ],
    });
  });

  async function crear() {
    const f = TestBed.createComponent(AdminAgentesRol);
    f.detectChanges();
    // los mocks resuelven en microtareas fuera de la zona: se espera a que termine la carga inicial
    await vi.waitFor(() => expect(f.componentInstance.cargando()).toBe(false));
    f.detectChanges();
    return f;
  }

  it('lista los roles con su número de personas y marca la propuesta', async () => {
    const f = await crear();
    const el = f.nativeElement as HTMLElement;
    const botones = el.querySelectorAll('.ar__rol');
    expect(botones.length).toBe(2);
    expect(botones[0].textContent).toContain('13');
    expect(botones[0].textContent).toContain('Propuesta');
  });

  it('el selector de detector ofrece exactamente la lista cerrada', async () => {
    const f = await crear();
    f.componentInstance.nuevoEntregable();
    f.detectChanges();
    const opciones = Array.from((f.nativeElement as HTMLElement).querySelectorAll('#ent-det option')).map((o) => (o as HTMLOptionElement).value);
    expect(opciones).toEqual([...DETECTORES]);
  });

  it('sin costos legibles (RLS) muestra «—» y no inventa cero', async () => {
    const f = await crear();
    expect(f.componentInstance.costoRol()).toBeNull();
    expect(f.componentInstance.usd(f.componentInstance.costoRol())).toBe('—');
  });

  it('valida: nombre obligatorio, hora válida y al menos un día', async () => {
    const f = await crear();
    const c = f.componentInstance;
    c.nuevoEntregable();
    await c.guardarEntregable();
    expect(c.errorForm()).toContain('nombre');
    c.form.patchValue({ nombre: 'Bitácora', hora_limite: '99:00' });
    await c.guardarEntregable();
    expect(c.errorForm()).toContain('hora');
    c.form.patchValue({ hora_limite: '17:00', dias: [] });
    await c.guardarEntregable();
    expect(c.errorForm()).toContain('día');
    expect(svc['entregableGuardar']).not.toHaveBeenCalled();
  });

  it('guarda un entregable semanal con sus días', async () => {
    const f = await crear();
    const c = f.componentInstance;
    c.nuevoEntregable();
    c.form.patchValue({ nombre: 'Informe semanal', frecuencia: 'semanal', dias: [5], hora_limite: '10:00', detector: 'informe_semanal_obra' });
    await c.guardarEntregable();
    expect(svc['entregableGuardar']).toHaveBeenCalledWith(expect.objectContaining({
      rol_id: 1, nombre: 'Informe semanal', frecuencia: 'semanal', dias: [5], hora_limite: '10:00', detector: 'informe_semanal_obra',
    }));
  });

  it('guarda tope y permiso de hora de la plantilla', async () => {
    const f = await crear();
    const c = f.componentInstance;
    c.tope.setValue(0.75);
    c.puedeHora.setValue(false);
    await c.guardarPlantilla();
    expect(svc['plantillaGuardar']).toHaveBeenCalledWith(1, { tope_diario_usd: 0.75, persona_puede_cambiar_hora: false });
  });
});
