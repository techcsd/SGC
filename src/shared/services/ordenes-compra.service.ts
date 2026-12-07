import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { OrdenCompra, OrdenCompraItem, OrdenEstado } from '../models/orden-compra.model';
import { OdooProductoCompra } from '../models/odoo.model';

export interface OrdenCompraPayload {
  proveedor_id: string;
  proyecto_id?: string | null;
  estado: OrdenEstado;
  fecha: string;
  fecha_entrega_esperada?: string | null;
  subtotal: number;
  impuesto: number;
  total: number;
  notas?: string | null;
  // Z6
  destino?: 'proyecto' | 'oficina';
  aplica_impuesto?: boolean;
  es_prueba?: boolean;
}

/** W3 (DS-06) — cuenta analítica de Odoo de una obra; `nombre` se llena en la homologación. */
export interface CuentaAnaliticaOc {
  odoo_analytic_id: number;
  rol: string;
  confirmado: boolean;
  nombre: string | null;
}

@Injectable({ providedIn: 'root' })
export class OrdenesCompraService {
  private supabase = inject(SupabaseService);

  async getAll(): Promise<OrdenCompra[]> {
    const { data, error } = await this.supabase.client
      .schema('sgc')
      .from('ordenes_compra')
      .select('*, proveedor:proveedores(nombre), proyecto:proyectos(nombre)')
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as OrdenCompra[];
  }

  async getById(id: string): Promise<OrdenCompra> {
    const { data, error } = await this.supabase.client
      .schema('sgc')
      .from('ordenes_compra')
      .select('*, proveedor:proveedores(nombre), proyecto:proyectos(nombre), items:orden_compra_items(*)')
      .eq('id', id)
      .single();

    if (error) throw new Error(error.message);
    return data as unknown as OrdenCompra;
  }

  async create(
    orden: OrdenCompraPayload,
    items: Omit<OrdenCompraItem, 'id' | 'orden_id'>[],
    creadoPor: string | null,
  ): Promise<OrdenCompra> {
    const { data: ordenId, error } = await this.supabase.client.rpc('crear_orden_compra', {
      p_proveedor_id: orden.proveedor_id,
      p_proyecto_id: orden.proyecto_id ?? null,
      p_estado: orden.estado,
      p_fecha: orden.fecha,
      p_fecha_entrega_esperada: orden.fecha_entrega_esperada ?? null,
      p_subtotal: orden.subtotal,
      p_impuesto: orden.impuesto,
      p_total: orden.total,
      p_notas: orden.notas ?? null,
      p_creado_por: creadoPor,
      p_items: items,
      p_destino: orden.destino ?? 'proyecto',
      p_aplica_impuesto: orden.aplica_impuesto ?? true,
      p_es_prueba: orden.es_prueba ?? false,
    });

    if (error) throw new Error(error.message);
    return this.getById(ordenId as string);
  }

  /**
   * EF3 — edita una OC en borrador no publicada en Odoo (RPC atómica: cabecera + renglones; el servidor recalcula totales).
   * Los renglones con `id` se actualizan, los sin `id` se agregan y los que no vienen se eliminan.
   */
  async actualizar(
    id: string,
    orden: {
      proveedor_id: string;
      proyecto_id: string | null;
      fecha: string;
      fecha_entrega_esperada: string | null;
      notas: string | null;
      destino: 'proyecto' | 'oficina';
      aplica_impuesto: boolean;
    },
    items: { id?: string | null; articulo_id: string | null; descripcion: string; cantidad: number; precio_unitario: number }[],
  ): Promise<OrdenCompra> {
    const { error } = await this.supabase.client.rpc('oc_actualizar', {
      p_orden_id: id,
      p_proveedor_id: orden.proveedor_id,
      p_proyecto_id: orden.proyecto_id,
      p_fecha: orden.fecha,
      p_fecha_entrega_esperada: orden.fecha_entrega_esperada,
      p_notas: orden.notas,
      p_destino: orden.destino,
      p_aplica_impuesto: orden.aplica_impuesto,
      p_items: items,
    });
    if (error) throw new Error(error.message);
    return this.getById(id);
  }

  /** Transition validity (borrador -> aprobada|cancelada, aprobada -> recibida|cancelada) is enforced server-side.
   *  CT3c — pasar a "recibida" con reconciliación incompleta exige `motivo` (solo admin; el servidor lo valida igual). */
  async updateEstado(id: string, estado: OrdenEstado, motivo?: string | null): Promise<void> {
    const { error } = await this.supabase.client
      .schema('sgc')
      .rpc('actualizar_estado_orden', { p_orden_id: id, p_nuevo_estado: estado, p_motivo: motivo ?? null });

    if (error) throw new Error(error.message);
  }

  /**
   * QA-076b — vincula un renglón capturado a mano (articulo_id null, p.ej. una OC
   * nacida de una requisición con texto libre) a un artículo del catálogo. Sin esto
   * el renglón nunca entra al select de Inventario > Entradas (solo lista catálogo)
   * y la orden queda permanentemente "sin forma de recibirse" (reporte de Raykler,
   * OC-202610-0006 — "BOTA DE GOMA # 44/45" nunca tuvieron artículo). Update directo:
   * la RLS de orden_compra_items ya permite UPDATE a tiene_modulo('compras').
   */
  async vincularArticulo(itemId: string, articuloId: string): Promise<void> {
    const { error } = await this.supabase.client
      .schema('sgc')
      .from('orden_compra_items')
      .update({ articulo_id: articuloId })
      .eq('id', itemId);

    if (error) throw new Error(error.message);
  }

  /** CY24 (#24, D6) — feature flag del selector de producto Odoo en "crear OC".
   *  Apagado por defecto: con el flag apagado el flujo es idéntico al de hoy. */
  async odooCompraPilotoHabilitado(): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('odoo_compras_piloto_habilitado');
    if (error) return false;
    return data === true;
  }

  /** CY24 (#24, D7) — escribe la identidad Odoo de un renglón YA creado (no se
   *  toca crear_orden_compra, D7). Guarda el snapshot completo (AT11). */
  async vincularProductoOdoo(itemId: string, producto: OdooProductoCompra): Promise<void> {
    const { error } = await this.supabase.client.rpc('vincular_item_producto_odoo', {
      p_item_id: itemId,
      p_odoo_product_id: producto.id,
      p_odoo_uom_id: producto.unidad_compra_id,
      p_odoo_snapshot: producto,
    });
    if (error) throw new Error(error.message);
  }
  /** W2 (DS-06) — cuentas analíticas de Odoo de la obra (para elegir cuando hay más de una). */
  async cuentasAnaliticasProyecto(proyectoId: string): Promise<CuentaAnaliticaOc[]> {
    const { data, error } = await this.supabase.client.rpc('proyecto_cuentas_analiticas_para_oc', { p_proyecto_id: proyectoId });
    if (error) throw new Error(error.message);
    return (data ?? []) as CuentaAnaliticaOc[];
  }

  /** W2 (DS-06) — guarda la cuenta analítica elegida en la OC (validada contra la obra en el servidor). */
  async elegirCuentaAnalitica(ordenId: string, analyticId: number | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('oc_elegir_cuenta_analitica', { p_orden_id: ordenId, p_analytic_id: analyticId });
    if (error) throw new Error(error.message);
  }
}
