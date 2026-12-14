import { TestBed } from '@angular/core/testing';
import { describe, it, expect, vi } from 'vitest';
import { VetoPersonalService, esErrorPersonaVetada, motivoDeErrorVeto, datosDeErrorVeto, vetoIdDeErrorVeto } from './veto-personal.service';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { VETO_CATEGORIAS, VETO_MOTIVO_MIN, vetoCategoriaLabel, vetoCoincideTexto } from '../models/veto-personal.model';

function crear(rpc: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>) {
  TestBed.configureTestingModule({
    providers: [{ provide: SupabaseService, useValue: { client: { rpc } } }],
  });
  return TestBed.inject(VetoPersonalService);
}

describe('ED — VetoPersonalService', () => {
  it('detecta el código estable persona_vetada y extrae el motivo del DETAIL', () => {
    const err = { message: 'persona_vetada', details: 'Robó material de la obra', code: 'P0001' };
    expect(esErrorPersonaVetada(err)).toBe(true);
    expect(motivoDeErrorVeto(err)).toBe('Robó material de la obra');
    expect(esErrorPersonaVetada({ message: 'otro error' })).toBe(false);
    expect(esErrorPersonaVetada(null)).toBe(false);
    expect(motivoDeErrorVeto({ details: '  ' })).toBeNull();
  });

  it('el motivo mínimo es 15 y la lista de categorías es cerrada', () => {
    expect(VETO_MOTIVO_MIN).toBe(15);
    expect(VETO_CATEGORIAS.map((c) => c.value)).toContain('otro');
    expect(vetoCategoriaLabel('robo_hurto')).toBe('Robo o hurto');
    expect(vetoCategoriaLabel('inexistente')).toBe('Otro');
  });

  it('vetar llama al RPC con ficha, categoría y motivo', async () => {
    const rpc = vi.fn(async () => ({ data: { veto_id: 'v1', notificados: 3 }, error: null }));
    const svc = crear(rpc);
    const r = await svc.vetar('p1', 'robo_hurto', 'Hechos concretos del caso');
    expect(r.veto_id).toBe('v1');
    expect(rpc).toHaveBeenCalledWith('personal_obra_vetar', { p_personal_obra_id: 'p1', p_categoria: 'robo_hurto', p_motivo: 'Hechos concretos del caso' });
  });

  it('levantar propaga el error del servidor', async () => {
    const svc = crear(async () => ({ data: null, error: { message: 'motivo_corto', code: '22023' } }));
    await expect(svc.levantar('v1', 'corto')).rejects.toMatchObject({ message: 'motivo_corto' });
  });

  it('cargarVetadosActivos global alimenta vetoDe(); por obra no pisa el cache global', async () => {
    const fila = { personal_id: 'p1', proyecto_id: 'o1', veto_id: 'v1', nombre: 'A B', categoria: 'otro', motivo: 'm'.repeat(15) };
    const svc = crear(async () => ({ data: [fila], error: null }));
    await svc.cargarVetadosActivos(null);
    expect(svc.vetoDe('p1')?.veto_id).toBe('v1');
    expect(svc.vetoDe('p2')).toBeUndefined();
    await svc.cargarVetadosActivos('o9'); // lista por obra: no cambia el cache global
    expect(svc.vetadosActivos().length).toBe(1);
  });

  it('registrarIntento nunca lanza (el rastro no debe tapar el aviso al usuario)', async () => {
    const svc = crear(async () => { throw new Error('red'); });
    await expect(svc.registrarIntento('cedula', '001', null, 'registro')).resolves.toBeUndefined();
  });

  it('consultarLote y listar pasan los parámetros esperados', async () => {
    const rpc = vi.fn(async () => ({ data: [], error: null }));
    const svc = crear(rpc);
    await svc.consultarLote([{ tipo_documento: 'cedula', documento_numero: '001' }], 'o1');
    await svc.listar('vigente', null, '  juan ');
    expect(rpc).toHaveBeenCalledWith('personal_obra_veto_consultar_lote', { p_rows: [{ tipo_documento: 'cedula', documento_numero: '001' }], p_proyecto_id: 'o1' });
    expect(rpc).toHaveBeenCalledWith('personal_obra_vetos_listar', { p_estado: 'vigente', p_proyecto_id: null, p_buscar: 'juan' });
  });
});

describe('EI5 — coincidencias del veto', () => {
  it('el trigger dice QUÉ dato coincidió (coincide:...) y no se confunde con un motivo', () => {
    const err = { message: 'persona_vetada', details: 'coincide:nombre,telefono', hint: 'veto-123' };
    expect(datosDeErrorVeto(err)).toEqual(['nombre', 'telefono']);
    expect(motivoDeErrorVeto(err)).toBeNull();
    expect(vetoIdDeErrorVeto(err)).toBe('veto-123');
    expect(datosDeErrorVeto({ details: 'un motivo cualquiera' })).toEqual([]);
  });

  it('vetoCoincideTexto junta documento/dígitos y traduce a lenguaje de persona', () => {
    expect(vetoCoincideTexto(['documento', 'documento_digitos', 'nombre'])).toBe('documento, nombre completo');
    expect(vetoCoincideTexto(['telefono'])).toBe('teléfono');
    expect(vetoCoincideTexto(null)).toBe('');
  });

  it('consultar manda teléfono y obra; crearExcepcion llama al RPC con el veto y el motivo', async () => {
    const rpc = vi.fn(async () => ({ data: 'exc-1', error: null }));
    const svc = crear(rpc);
    await svc.consultar('cedula', '001', 'Ana', 'Pérez', 'registro', '809-555-0100', 'o1');
    expect(rpc).toHaveBeenCalledWith('personal_obra_veto_consultar', {
      p_tipo: 'cedula', p_numero: '001', p_nombre: 'Ana', p_apellido: 'Pérez', p_contexto: 'registro', p_telefono: '809-555-0100', p_proyecto_id: 'o1',
    });
    const id = await svc.crearExcepcion('v1', 'es un homónimo verificado', 'cedula', '002', 'Ana', 'Pérez');
    expect(id).toBe('exc-1');
    expect(rpc).toHaveBeenCalledWith('personal_obra_veto_excepcion_crear', {
      p_veto_id: 'v1', p_motivo: 'es un homónimo verificado', p_tipo: 'cedula', p_numero: '002', p_nombre: 'Ana', p_apellido: 'Pérez',
    });
  });
});
