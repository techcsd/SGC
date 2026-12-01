import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach } from 'vitest';
import { UserService } from './user.service';
import { SupabaseService } from './supabase.service';
import { I18nService } from '../../../shared/i18n/i18n.service';

// ED9 — espejo de sgc.puede_rrhh_sensible: SIN bypass de admin ni de módulo padre.
function conRoles(roles: { codigo: string; modulos?: string[]; permisos?: Record<string, string> }[]) {
  TestBed.configureTestingModule({
    providers: [
      { provide: SupabaseService, useValue: { client: {} } },
      { provide: I18nService, useValue: { t: (s: string) => s } },
    ],
  });
  const svc = TestBed.inject(UserService);
  (svc as unknown as { _profile: { set: (v: unknown) => void } })._profile.set({
    roles: roles.map((r) => ({ rol: { codigo: r.codigo, modulos: r.modulos ?? [], permisos: r.permisos ?? {} } })),
  });
  return svc;
}

describe('UserService · RRHH sensibles (ED9)', () => {
  beforeEach(() => TestBed.resetTestingModule());

  it('admin SIN rol rrhh/gerencia/direccion NO ve Nómina (por diseño)', () => {
    const s = conRoles([{ codigo: 'admin', modulos: ['rrhh', 'admin'] }]);
    expect(s.puedeVerSubmodulo('rrhh.nomina')).toBe(false);
    expect(s.puedeVerSubmodulo('rrhh.empleados')).toBe(true); // no sensible: sigue con bypass
  });

  it('jefe_rrhh por permiso granular ve y opera', () => {
    const s = conRoles([{ codigo: 'jefe_rrhh', permisos: { 'rrhh.nomina': 'operar' } }]);
    expect(s.puedeVerSubmodulo('rrhh.nomina')).toBe(true);
    expect(s.puedeOperarSubmodulo('rrhh.nomina')).toBe(true);
  });

  it('el módulo rrhh completo NO basta para un sensible', () => {
    const s = conRoles([{ codigo: 'asistente', modulos: ['rrhh'] }]);
    expect(s.puedeVerSubmodulo('rrhh.nomina')).toBe(false);
  });

  it('roles rrhh/gerencia/direccion ven todo lo sensible', () => {
    for (const r of ['rrhh', 'gerencia', 'direccion']) {
      const s = conRoles([{ codigo: r }]);
      TestBed.resetTestingModule();
      expect(s.puedeVerSubmodulo('rrhh.nomina')).toBe(true);
    }
  });

  it('permiso ver: ve pero no opera', () => {
    const s = conRoles([{ codigo: 'x', permisos: { 'rrhh.contratos': 'ver' } }]);
    expect(s.puedeVerSubmodulo('rrhh.contratos')).toBe(true);
    expect(s.puedeOperarSubmodulo('rrhh.contratos')).toBe(false);
  });
});
