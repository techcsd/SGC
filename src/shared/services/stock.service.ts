import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { StockPorBodega } from '../models/stock.model';

export interface ReposicionRow {
  articulo_id: string;
  nombre: string;
  codigo: string;
  unidad: string;
  minimo: number;
  actual: number;
  faltante: number;
}

@Injectable({ providedIn: 'root' })
export class StockService {
  private supabase = inject(SupabaseService);

  /** Todo el stock con renglón ≠ 0 (lo que no viene es 0). Se pagina: PostgREST corta cada respuesta
   *  en 1,000 filas y la tabla ya pasa de 4,000 (con renglones en 0), lo que dejaba artículos con
   *  «Stock actual» 0 aunque Odoo y la bodega tuvieran existencia. */
  async getAll(): Promise<StockPorBodega[]> {
    const todo: StockPorBodega[] = [];
    const PAGINA = 1000;
    for (let desde = 0; ; desde += PAGINA) {
      const { data, error } = await this.supabase.client
        .from('stock_por_bodega')
        .select('*, bodega:bodegas(nombre, es_prueba, activo)')
        .neq('cantidad', 0)
        .order('bodega_id')
        .order('articulo_id')
        .range(desde, desde + PAGINA - 1);
      if (error) throw new Error(error.message);
      const fila = (data ?? []) as unknown as StockPorBodega[];
      todo.push(...fila);
      if (fila.length < PAGINA) break;
    }
    return todo;
  }

  /** DT2 — excluye el stock de almacenes de PRUEBA salvo que el admin haya activado
   *  "Mostrar datos de prueba" (misma regla que el resto de la web). Evita que 3 obras
   *  de prueba con 1,000 c/u inflen el "Stock actual" (web=3,000 vs app=0). */
  soloReales(rows: StockPorBodega[], verPrueba: boolean): StockPorBodega[] {
    // Los almacenes desactivados (p. ej. «(fusionado)») no existen en Odoo: su saldo viejo inflaba el «Stock actual».
    return rows.filter((r) => r.bodega?.activo !== false && (verPrueba || !r.bodega?.es_prueba));
  }

  async getByArticulo(articuloId: string): Promise<StockPorBodega[]> {
    const { data, error } = await this.supabase.client
      .from('stock_por_bodega')
      .select('*, bodega:bodegas(nombre, es_prueba, activo)')
      .eq('articulo_id', articuloId);

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as StockPorBodega[];
  }

  /**
   * A3.1 — Reposición por almacén: artículos cuyo stock en ese almacén está en o
   * por debajo del mínimo (`articulos.stock_minimo`). Señal operativa para el
   * Guarda-Almacén — cantidades solamente, sin cuadre ni montos.
   */
  /** R10 — `bodegaId=null` → vista global (todas las bodegas, misma fórmula que Reportes). */
  async getReposicion(bodegaId: string | null): Promise<ReposicionRow[]> {
    // RPC security-definer: superpone el mínimo del kit del cuadre sobre el
    // stock_minimo del artículo, sin exponer cuadre ni montos (apta para obra).
    const { data, error } = await this.supabase.client.rpc('reposicion_almacen', { p_bodega_id: bodegaId });
    if (error) throw new Error(error.message);
    return ((data ?? []) as ReposicionRow[]).map((r) => ({
      ...r,
      minimo: Number(r.minimo),
      actual: Number(r.actual),
      faltante: Number(r.faltante),
    }));
  }

  /** T13b — stock disponible por artículo en una bodega (para el picker de salidas). */
  async getMapByBodega(bodegaId: string): Promise<Record<string, number>> {
    // EI12 — se pagina (PostgREST corta cada respuesta en 1000 filas) y no se piden los renglones en 0:
    // lo que no viene se entiende como 0.
    const map: Record<string, number> = {};
    const PAGINA = 1000;
    for (let desde = 0; ; desde += PAGINA) {
      const { data, error } = await this.supabase.client
        .from('stock_por_bodega')
        .select('articulo_id, cantidad')
        .eq('bodega_id', bodegaId)
        .neq('cantidad', 0)
        .order('articulo_id')
        .range(desde, desde + PAGINA - 1);
      if (error) throw new Error(error.message);
      const fila = (data ?? []) as { articulo_id: string; cantidad: number }[];
      for (const r of fila) map[r.articulo_id] = Number(r.cantidad);
      if (fila.length < PAGINA) break;
    }
    return map;
  }

  /** Z8 — sugerencias de reposición pospuestas todavía vigentes (para ocultarlas). */
  async getSnoozes(bodegaId: string | null): Promise<{ articulo_id: string }[]> {
    let q = this.supabase.client
      .from('reposicion_snooze')
      .select('articulo_id, bodega_id')
      .gte('snooze_until', new Date().toISOString().slice(0, 10));
    if (bodegaId) q = q.or(`bodega_id.eq.${bodegaId},bodega_id.is.null`);
    else q = q.is('bodega_id', null);
    const { data, error } = await q;
    if (error) return [];
    return (data ?? []) as { articulo_id: string }[];
  }

  /** Z8 — posponer una sugerencia N días con motivo. */
  async posponerReposicion(articuloId: string, bodegaId: string | null, dias: number, motivo: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('posponer_reposicion', {
      p_articulo_id: articuloId,
      p_bodega_id: bodegaId,
      p_dias: dias,
      p_motivo: motivo,
    });
    if (error) throw new Error(error.message);
  }

  /** Returns a map of articulo_id → total quantity across all bodegas */
  buildTotalMap(stock: StockPorBodega[]): Map<string, number> {
    const map = new Map<string, number>();
    for (const row of stock) {
      map.set(row.articulo_id, (map.get(row.articulo_id) ?? 0) + row.cantidad);
    }
    return map;
  }
}
