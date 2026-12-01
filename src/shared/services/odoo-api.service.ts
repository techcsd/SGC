import { esErrorTransporte } from '../utils/edge.util';
import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { edgeErrorDetail } from '../utils/edge.util';
import {
  OdooAccion,
  OdooAccionEscritura,
  OdooComandoOcResultado,
  OdooOcVivo,
  OdooProducto,
  OdooProveedor,
  OdooProveedoresPagina,
  OdooProveedorEscritura,
  OdooProductoCompra,
  OdooRespuesta,
  OdooSalidaEmitida,
  OdooStockDisponibleBodega,
  OdooStockFiltro,
  OdooStockPagina,
  OdooStockProductosBodega,
  OdooCatalogoPagina,
  OdooCategoria,
  OdooUnidad,
  OdooProductoCreado,
  OdooUbicaciones,
  OdooAlmacen,
  OdooConduceDetalle,
} from '../models/odoo.model';

/**
 * PoC Odoo — transporte tipado al gateway `odoo-api` (solo lectura). El navegador
 * solo manda `accion` + parámetros; modelo/método/dominio los fija el servidor.
 * Sin fallback a tablas locales: si Odoo falla, el error sube tal cual para que
 * `app-error-state` lo presente por rol (BS2). El gateway cachea con TTL corto por
 * tipo de dato; cada respuesta declara cuándo se leyó de Odoo (`consultado_en`).
 */
const ACCIONES_ESCRITURA: ReadonlySet<string> = new Set(['compras.crear', 'compras.confirmar', 'compras.cancelar', 'proveedores.crear', 'proveedores.actualizar', 'productos.crear']);

@Injectable({ providedIn: 'root' })

export class OdooApiService {
  private supabase = inject(SupabaseService);

  async buscarProductos(termino: string, limite = 20): Promise<OdooProducto[]> {
    const r = await this.invocar<{ productos: OdooProducto[] }>('productos.buscar', { termino, limite });
    return r.data.productos;
  }

  listarProductos(filtro: { termino?: string; categoria_id?: number | null; pagina?: number; tamano?: number; refrescar?: boolean } = {}): Promise<OdooRespuesta<OdooCatalogoPagina>> {
    return this.invocar<OdooCatalogoPagina>('productos.listar', { ...filtro });
  }

  async listarCategorias(refrescar = false): Promise<OdooRespuesta<{ categorias: OdooCategoria[]; truncado: boolean }>> {
    return this.invocar<{ categorias: OdooCategoria[]; truncado: boolean }>('categorias.listar', { refrescar });
  }

  async listarUnidades(refrescar = false): Promise<OdooRespuesta<{ unidades: OdooUnidad[]; truncado: boolean }>> {
    return this.invocar<{ unidades: OdooUnidad[]; truncado: boolean }>('unidades.listar', { refrescar });
  }

  /** Existencia viva (stock.quant) de productos de Odoo en un almacén SGC homologado. */
  async disponibleProductos(bodegaId: string, productIds: number[], refrescar = true): Promise<OdooRespuesta<OdooStockProductosBodega>> {
    return this.invocar<OdooStockProductosBodega>('stock.disponible_productos', {
      bodega_id: bodegaId, product_ids: productIds, refrescar,
    });
  }

  async crearProductoDesdeSolicitud(solicitudId: string): Promise<OdooProductoCreado> {
    return (await this.invocar<OdooProductoCreado>('productos.crear', { solicitud_id: solicitudId })).data;
  }

  /** CY24 (#24, D1) — selector de producto Odoo en "crear OC": filtra por
   *  purchase_ok, no por type='product' (E2/E8 — un servicio también se compra). */
  async buscarProductosCompra(termino: string, limite = 20): Promise<OdooProductoCompra[]> {
    const r = await this.invocar<{ productos: OdooProductoCompra[] }>('productos.buscar_compra', { termino, limite });
    return r.data.productos;
  }

  listarUbicaciones(refrescar = false): Promise<OdooRespuesta<OdooUbicaciones>> {
    return this.invocar<OdooUbicaciones>('ubicaciones.listar', { refrescar });
  }

  consultarStock(filtro: OdooStockFiltro): Promise<OdooRespuesta<OdooStockPagina>> {
    return this.invocar<OdooStockPagina>('stock.consultar', { ...filtro });
  }

  /** Existencias vivas de Odoo para los artículos de un almacén SGC homologado. */
  /** EB-09 — con `ubicacionId` las existencias son las de ESA ubicación del almacén (no las del almacén completo). */
  async disponibleBodega(bodegaId: string, articuloIds: string[], refrescar = false, ubicacionId: string | null = null): Promise<OdooRespuesta<OdooStockDisponibleBodega>> {
    return this.invocar<OdooStockDisponibleBodega>('stock.disponible_bodega', {
      bodega_id: bodegaId, articulo_ids: articuloIds, refrescar, ...(ubicacionId ? { ubicacion_id: ubicacionId } : {}),
    });
  }

  /** Almacenes de Odoo (nombre y código). El gateway los cachea 10 min; el cliente solo los pide una vez por pantalla. */
  async listarAlmacenes(): Promise<OdooAlmacen[]> {
    return (await this.invocar<{ almacenes: OdooAlmacen[] }>('almacenes.listar', {})).data.almacenes;
  }

  /** Lo que Odoo dice de UN conduce: nombre del almacén, pickings A/B y cantidades por artículo (en vivo, sin caché). */
  async detalleConduce(salidaId: string): Promise<OdooConduceDetalle> {
    return (await this.invocar<OdooConduceDetalle>('conduces.odoo_detalle', { salida_id: salidaId })).data;
  }

  async emitirSalida(params: Record<string, unknown>): Promise<OdooSalidaEmitida> {
    return (await this.invocar<OdooSalidaEmitida>('salidas.emitir', params)).data;
  }

  /** CY24 Fase C (D3/D5) — publica la OC en Odoo. Sin reintento automático: ante timeout la OC queda en `error` y el usuario pulsa Reintentar (es idempotente). */
  async publicarOrden(ordenId: string): Promise<OdooComandoOcResultado> {
    return (await this.invocar<OdooComandoOcResultado>('compras.crear', { orden_id: ordenId })).data;
  }

  async confirmarOrden(ordenId: string): Promise<OdooComandoOcResultado> {
    return (await this.invocar<OdooComandoOcResultado>('compras.confirmar', { orden_id: ordenId })).data;
  }

  async cancelarOrden(ordenId: string): Promise<OdooComandoOcResultado> {
    return (await this.invocar<OdooComandoOcResultado>('compras.cancelar', { orden_id: ordenId })).data;
  }

  /** Estado VIVO de varias OC en Odoo (una sola consulta, sin caché). SGC no lo guarda. */
  async obtenerOrdenes(odooIds: number[]): Promise<OdooOcVivo[]> {
    if (odooIds.length === 0) return [];
    return (await this.invocar<{ ordenes: OdooOcVivo[] }>('compras.obtener_varias', { orden_ids: odooIds })).data.ordenes;
  }

  /** Proveedores de Odoo (res.partner), búsqueda paginada en el servidor. */
  async buscarProveedores(filtro: { termino?: string; estado?: 'activos' | 'inactivos' | 'todos'; pagina?: number; tamano?: number }): Promise<OdooProveedoresPagina> {
    return (await this.invocar<OdooProveedoresPagina>('proveedores.buscar', { ...filtro })).data;
  }

  async obtenerProveedores(ids: number[]): Promise<OdooProveedor[]> {
    if (ids.length === 0) return [];
    return (await this.invocar<{ proveedores: OdooProveedor[] }>('proveedores.obtener_varios', { proveedor_ids: ids })).data.proveedores;
  }

  /** Crea el proveedor en Odoo (idempotente por RNC: si ya existe devuelve ese). */
  async crearProveedor(datos: OdooProveedorEscritura & { nombre: string }): Promise<{ proveedor: OdooProveedor; ya_existia: boolean }> {
    return (await this.invocar<{ proveedor: OdooProveedor; ya_existia: boolean }>('proveedores.crear', { ...datos })).data;
  }

  async actualizarProveedor(id: number, datos: OdooProveedorEscritura): Promise<OdooProveedor> {
    return (await this.invocar<{ proveedor: OdooProveedor }>('proveedores.actualizar', { proveedor_id: id, ...datos })).data.proveedor;
  }

  private async invocar<T>(accion: OdooAccion | OdooAccionEscritura, params: Record<string, unknown>): Promise<OdooRespuesta<T>> {
    // ED5 — blindaje de transporte SOLO para lecturas (1 reintento tras 1,5 s: da tiempo a que el worker frío
    // arranque). Las escrituras (OC, proveedores, productos) NO se reintentan solas: podrían duplicar.
    const esLectura = !ACCIONES_ESCRITURA.has(accion);
    let data: unknown;
    let error: unknown;
    for (let intento = 0; ; intento++) {
      ({ data, error } = await this.supabase.client.functions.invoke('odoo-api', { body: { accion, params } }));
      if (!error || !esLectura || intento >= 1 || !esErrorTransporte(error)) break;
      await new Promise((r) => setTimeout(r, 1500));
    }
    if (error) {
      const d = await edgeErrorDetail(error);
      const status = (error as { context?: { status?: number } }).context?.status;
      // 403 → el util de BS2 lo reconoce como acceso denegado (mensaje por rol).
      // El código técnico va entre corchetes: lo muestra solo `app-error-state` a desarrolladores.
      const detalle = d.code ? `${d.message} [${d.code}]` : d.message;
      throw new Error(status === 403 ? `forbidden: ${d.message}` : detalle);
    }
    if (!data || typeof data !== 'object' || !('data' in data)) {
      throw new Error('Respuesta inesperada del gateway de Odoo.');
    }
    return data as OdooRespuesta<T>;
  }
}
