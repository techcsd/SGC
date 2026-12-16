import { TestBed } from '@angular/core/testing';
import { describe, expect, it } from 'vitest';
import { StockService } from './stock.service';
import { SupabaseService } from '../../app/core/services/supabase.service';

// Regresión Raykler: PostgREST corta cada respuesta en 1,000 filas; getAll() debe paginar.
function fakeSupabase(total: number) {
  const llamadas: [number, number][] = [];
  const filas = Array.from({ length: total }, (_, i) => ({ articulo_id: `a${i}`, bodega_id: 'b', cantidad: 1 }));
  const q: Record<string, unknown> = {};
  q['select'] = () => q;
  q['neq'] = () => q;
  q['order'] = () => q;
  q['range'] = (d: number, h: number) => {
    llamadas.push([d, h]);
    return Promise.resolve({ data: filas.slice(d, h + 1), error: null });
  };
  return { client: { from: () => q }, llamadas };
}

describe('StockService.getAll', () => {
  it('trae todas las filas aunque pasen de 1,000', async () => {
    const sb = fakeSupabase(2300);
    TestBed.configureTestingModule({ providers: [{ provide: SupabaseService, useValue: sb }] });
    const r = await TestBed.inject(StockService).getAll();
    expect(r.length).toBe(2300);
    expect(sb.llamadas).toEqual([[0, 999], [1000, 1999], [2000, 2999]]);
  });
});
