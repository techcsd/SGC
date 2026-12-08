import { describe, it, expect } from 'vitest';
import { EDGE_POR_AGENTE } from './agentes.service';

// EH1 — las claves llevan guion bajo y las edges guion; el bug original invocaba `agente-resumen_raykler` (404).
describe('EDGE_POR_AGENTE', () => {
  it('cada edge es agente-<clave con guiones> y nunca lleva guion bajo', () => {
    for (const [clave, edge] of Object.entries(EDGE_POR_AGENTE)) {
      expect(edge).toBe(`agente-${clave.replace(/_/g, '-')}`);
      expect(edge).not.toContain('_');
    }
  });

  it('los agentes de ámbito (Flota/Inventario) son ejecutables a mano', () => {
    for (const c of ['vigia_flota', 'auditor_combustible', 'vigia_almacen', 'conciliador_odoo', 'resumen_raykler']) {
      expect(EDGE_POR_AGENTE).toHaveProperty(c);
    }
  });

  it('los que exigen secreto de cron o no tienen edge no se ofrecen', () => {
    for (const c of ['vigia', 'cronista', 'pendientes', 'escriba', 'ingeniero', 'guardian']) {
      expect(EDGE_POR_AGENTE).not.toHaveProperty(c);
    }
  });
});
