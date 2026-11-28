import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** DS-06 — cuenta analítica de Odoo vinculada a un proyecto (tabla hija). */
export interface CuentaAnaliticaFila {
  id: string;
  proyecto_id: string;
  odoo_analytic_id: number;
  /** W3 — nombre de la cuenta en Odoo (se llena en la homologación). */
  odoo_analytic_nombre: string | null;
  rol: 'principal' | 'adicional';
  confirmado: boolean;
  confirmado_en: string | null;
  evidencia: Record<string, unknown>;
  proyectos: { codigo: string; nombre: string } | null;
}

/** DS-05 — bodega con su código de almacén de Odoo. */
/** EB F3 - ubicacion (sub-almacen) de Odoo bajo un almacen de SGC. */
export interface BodegaUbicacionFila {
  id: string;
  bodega_id: string;
  odoo_location_id: number;
  padre_id: string | null;
  nombre: string;
  ruta: string | null;
  principal: boolean;
  activa: boolean;
}

/** EB F3 - obra y su ubicacion en Odoo (sin fila = pendiente de ubicacion de obra). */
export interface ObraUbicacionFila {
  proyecto_id: string;
  nombre: string;
  odoo_location_id: number | null;
  /** De dónde sale la ubicación: fila propia de la obra, o el almacén de la obra (que ya está vinculado con Odoo). */
  via?: 'obra' | 'almacen' | null;
}

export interface BodegaOdooFila {
  id: string;
  nombre: string;
  activo: boolean;
  codigo_odoo: string | null;
  odoo_warehouse_id: number | null;
}

/** DS-07 — propuesta de vínculo artículo SGC ↔ producto Odoo, pendiente de aprobación. */
export interface PropuestaCatalogoFila {
  id: string;
  odoo_product_id: number;
  nombre_odoo: string;
  categoria_odoo: string | null;
  uom_odoo: string | null;
  metodo: 'codigo' | 'nombre' | 'similitud';
  score: number;
  estado: 'propuesta' | 'aprobada' | 'rechazada';
  articulos: { codigo: string | null; nombre: string } | null;
}

/** DS-07 — propuesta de vínculo categoría/unidad SGC ↔ Odoo, pendiente de aprobación humana. */
export interface PropuestaMaestroFila {
  id: string;
  tipo: 'categoria' | 'unidad';
  sgc_id: number;
  odoo_id: number;
  nombre_odoo: string;
  detalle_odoo: string | null;
  datos: Record<string, unknown>;
  metodo: 'nombre' | 'sinonimo' | 'similitud';
  score: number;
  estado: 'propuesta' | 'aprobada' | 'rechazada';
  /** Se completa en el cliente con el nombre del registro de SGC. */
  nombre_sgc?: string;
}

/**
 * Homologación SGC ↔ Odoo (almacenes y cuentas analíticas). La confirmación pasa por el RPC
 * `odoo_analitica_confirmar` (solo admin; deja quién y cuándo). TODO: catálogo de productos (DS-07).
 */
@Injectable({ providedIn: 'root' })
export class OdooHomologacionService {
  private supabase = inject(SupabaseService);

  async cuentasAnaliticas(): Promise<CuentaAnaliticaFila[]> {
    const { data, error } = await this.supabase.client
      .from('proyecto_odoo_analiticas')
      .select('id, proyecto_id, odoo_analytic_id, odoo_analytic_nombre, rol, confirmado, confirmado_en, evidencia, proyectos(codigo, nombre)')
      .order('confirmado', { ascending: true })
      .order('odoo_analytic_id');
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as CuentaAnaliticaFila[];
  }

  async bodegas(): Promise<BodegaOdooFila[]> {
    const { data, error } = await this.supabase.client
      .from('bodegas')
      .select('id, nombre, activo, codigo_odoo, odoo_warehouse_id')
      .eq('es_prueba', false)
      .order('nombre');
    if (error) throw new Error(error.message);
    return (data ?? []) as BodegaOdooFila[];
  }

  async ubicacionesBodega(): Promise<BodegaUbicacionFila[]> {
    const { data, error } = await this.supabase.client
      .from('bodega_ubicaciones')
      .select('id, bodega_id, odoo_location_id, padre_id, nombre, ruta, principal, activa')
      .eq('activa', true)
      .order('ruta');
    if (error) throw new Error(error.message);
    return (data ?? []) as BodegaUbicacionFila[];
  }

  async marcarUbicacionPrincipal(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('bodega_ubicacion_marcar_principal', { p_ubicacion: id });
    if (error) throw new Error(error.message);
  }

  async obrasUbicacion(): Promise<ObraUbicacionFila[]> {
    const [{ data: obras, error: e1 }, { data: ubic, error: e2 }, { data: alm, error: e3 }] = await Promise.all([
      this.supabase.client.from('proyectos').select('id, nombre').eq('es_prueba', false).order('nombre'),
      this.supabase.client.from('obra_ubicaciones').select('proyecto_id, odoo_location_id').eq('activa', true),
      this.supabase.client.from('bodegas').select('proyecto_id, odoo_location_id').eq('activo', true).not('proyecto_id', 'is', null).not('odoo_location_id', 'is', null),
    ]);
    if (e1) throw new Error(e1.message);
    if (e2) throw new Error(e2.message);
    if (e3) throw new Error(e3.message);
    const propia = new Map((ubic ?? []).map((u) => [u.proyecto_id as string, u.odoo_location_id as number]));
    // El conduce a una obra sin fila propia va al almacén de la obra (odoo-sync): esa obra YA tiene ubicación en Odoo.
    const almacen = new Map<string, number>();
    for (const b of alm ?? []) if (!almacen.has(b.proyecto_id as string)) almacen.set(b.proyecto_id as string, b.odoo_location_id as number);
    return (obras ?? []).map((o) => {
      const id = o.id as string;
      const loc = propia.get(id) ?? almacen.get(id) ?? null;
      return { proyecto_id: id, nombre: o.nombre as string, odoo_location_id: loc, via: propia.has(id) ? 'obra' : almacen.has(id) ? 'almacen' : null } as ObraUbicacionFila;
    });
  }

  async propuestasCatalogo(): Promise<PropuestaCatalogoFila[]> {
    const { data, error } = await this.supabase.client
      .from('odoo_homologacion_propuestas')
      .select('id, odoo_product_id, nombre_odoo, categoria_odoo, uom_odoo, metodo, score, estado, articulos(codigo, nombre)')
      .eq('estado', 'propuesta')
      .order('score', { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as PropuestaCatalogoFila[];
  }

  async decidirPropuesta(id: string, aprobar: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('odoo_propuesta_decidir', { p_id: id, p_aprobar: aprobar });
    if (error) throw new Error(error.message);
  }

  /** DS-07: propuestas de categorías y unidades pendientes, con el nombre del registro de SGC. */
  async propuestasMaestros(): Promise<PropuestaMaestroFila[]> {
    const { data, error } = await this.supabase.client
      .from('odoo_homologacion_maestros')
      .select('id, tipo, sgc_id, odoo_id, nombre_odoo, detalle_odoo, datos, metodo, score, estado')
      .eq('estado', 'propuesta')
      .order('tipo')
      .order('score', { ascending: false })
      .limit(300);
    if (error) throw new Error(error.message);
    const filas = (data ?? []) as unknown as PropuestaMaestroFila[];
    const [cat, uni] = await Promise.all([
      this.supabase.client.from('categorias_inventario').select('id, nombre'),
      this.supabase.client.from('unidades').select('id, nombre'),
    ]);
    const nombres = (r: { data: unknown }) => new Map(((r.data ?? []) as { id: number; nombre: string }[]).map((x) => [x.id, x.nombre]));
    const nc = nombres(cat);
    const nu = nombres(uni);
    return filas.map((f) => ({ ...f, nombre_sgc: (f.tipo === 'categoria' ? nc : nu).get(f.sgc_id) ?? `#${f.sgc_id}` }));
  }

  /** Aprobar vincula el registro de SGC con el de Odoo; rechazar solo marca la propuesta. Nada se vincula sin esta decisión. */
  async decidirMaestro(id: string, aprobar: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('odoo_maestro_propuesta_decidir', { p_id: id, p_aprobar: aprobar });
    if (error) throw new Error(error.message);
  }

  async confirmarCuenta(id: string, confirmar: boolean): Promise<void> {
    const { error } = await this.supabase.client.rpc('odoo_analitica_confirmar', { p_id: id, p_confirmar: confirmar });
    if (error) throw new Error(error.message);
  }
}
