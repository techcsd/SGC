import { OdooStockRefrescoService } from './odoo-stock-refresco.service';
import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import {
  SolicitudMaterial,
  SolicitudMaterialFormData,
  AprobacionRequisicionResultado,
} from '../models/solicitud.model';
import { notificarSolicitud } from '../utils/notificar-solicitud.util';
import { NotificacionesService } from './notificaciones.service';

// usuarios is joined twice (solicitante_id, atendido_por) — the relationship must be
// disambiguated with !fkey_name or PostgREST rejects the embed as ambiguous.
// BC4 — the requester carries its role(s) ("Nombre · Rol"). usuarios_roles→usuarios
// is disambiguated (usuario_id vs asignado_por) to avoid an ambiguous embed.
const SELECT_QUERY =
  '*, proyecto:proyectos(nombre), ' +
  'solicitante:usuarios!solicitudes_material_solicitante_id_fkey(nombre, roles:usuarios_roles!usuarios_roles_usuario_id_fkey(rol:roles(codigo,nombre))), ' +
  'atendido:usuarios!solicitudes_material_atendido_por_fkey(nombre), ' +
  // BA6 — quién canceló/cerró (para "Cancelada: motivo · por X").
  // BV9 — fase derivada (columna computada requisicion_fase): pendiente/en_proceso/completada/rechazada.
  'cerrada:usuarios!solicitudes_material_cerrada_por_fkey(nombre), ' +
  // CX3.4 — dos FK de solicitud_material_items hacia articulos (articulo_id del
  // origen + articulo_despacho_id elegido al aprobar un renglón LIBRE): hay que
  // desambiguar ambos embeds con !fkey o PostgREST rechaza la consulta.
  'items:solicitud_material_items(*, articulo:articulos!solicitud_material_items_articulo_id_fkey(nombre), articulo_despacho:articulos!solicitud_material_items_articulo_despacho_id_fkey(nombre)), ' +
  'fase:requisicion_fase';

@Injectable({ providedIn: 'root' })
export class SolicitudesMaterialService {
  private supabase = inject(SupabaseService);

  /** EM14 — órdenes de compra de Odoo vinculadas a una requisición. */
  async ordenesOc(solicitudId: string): Promise<{ orden: string; vinculada_en: string; nota: string | null }[]> {
    const { data, error } = await this.supabase.client.rpc('requisicion_ordenes_de', { p_ref: solicitudId });
    if (error) throw new Error(error.message);
    return ((data as { ordenes?: { orden: string; vinculada_en: string; nota: string | null }[] })?.ordenes) ?? [];
  }

  async vincularOc(solicitudId: string, ordenes: string[]): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_vincular_oc', { p_ref: solicitudId, p_po_names: ordenes });
    if (error) throw new Error(error.message);
  }

  async desvincularOc(solicitudId: string, orden: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_desvincular_oc', { p_ref: solicitudId, p_po_name: orden });
    if (error) throw new Error(error.message);
  }

  private notificaciones = inject(NotificacionesService);
  private refrescoStock = inject(OdooStockRefrescoService);

  /**
   * BF6 — directorio de usuarios (nombre + roles) para resolver el solicitante de
   * forma CONFIABLE. El embed `solicitante:usuarios!fk` pasa por la RLS de
   * `usuarios`: si el aprobador no puede ver esa fila, el embed vuelve null y sale
   * "Solicitante: —" (bug de REQ-000015). Esta RPC es SECURITY DEFINER y no
   * depende de esa RLS. Devuelve un mapa id → {nombre, roles}.
   */
  async usuariosDirectorio(): Promise<Map<string, { nombre: string; roles: string[] }>> {
    const { data, error } = await this.supabase.client.rpc('directorio_usuarios_detalle');
    if (error) throw new Error(error.message);
    const map = new Map<string, { nombre: string; roles: string[] }>();
    for (const u of (data ?? []) as { id: string; nombre: string; roles?: string[] | null }[]) {
      map.set(u.id, { nombre: u.nombre, roles: u.roles ?? [] });
    }
    return map;
  }

  /** BV11 — edita la fecha de necesidad (solicitante mientras no esté completada/
   *  rechazada, o inventario/flota). El servidor valida el gate y deja historial. */
  async setFechaNecesidad(id: string, fecha: string, motivo?: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_set_fecha_necesidad', {
      p_id: id,
      p_fecha: fecha,
      p_motivo: motivo ?? null,
    });
    if (error) throw new Error(error.message);
  }

  /** RLS scopes this: engineers see their own, Inventario staff/admin see all. */
  async getAll(): Promise<SolicitudMaterial[]> {
    const { data, error } = await this.supabase.client
      .from('solicitudes_material')
      .select(SELECT_QUERY)
      .order('created_at', { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as SolicitudMaterial[];
  }

  /** CT4/CT7 — el servidor detecta duplicado (mismo solicitante+obra+renglones en
   *  24h) y devuelve `duplicadaDe` sin crear otra fila; el llamador decide el aviso. */
  async create(payload: SolicitudMaterialFormData): Promise<{ solicitud: SolicitudMaterial; duplicadaDe: string | null; folio: string }> {
    const { data: resultado, error } = await this.supabase.client.rpc('crear_solicitud_material', {
      p_proyecto_id: payload.proyecto_id,
      p_solicitante_id: payload.solicitante_id,
      p_urgencia: payload.urgencia,
      p_notas: payload.notas,
      p_items: payload.items,
      p_fecha_necesidad: payload.fecha_necesidad ?? null, // BO8
    });

    if (error) throw new Error(error.message);
    const r = resultado as { id: string; duplicada_de: string | null; folio: string };

    const { data, error: fetchError } = await this.supabase.client
      .from('solicitudes_material')
      .select(SELECT_QUERY)
      .eq('id', r.id)
      .single();

    if (fetchError) throw new Error(fetchError.message);
    if (!r.duplicada_de) {
      notificarSolicitud(this.supabase.client, 'material', r.id, 'creada');
      this.notificaciones.refresh();
    }
    return { solicitud: data as unknown as SolicitudMaterial, duplicadaDe: r.duplicada_de, folio: r.folio };
  }

  /**
   * BB10 + BF6 — edita la requisición propia mientras esté pendiente O rechazada.
   * Si estaba rechazada, corregirla la REENVÍA (vuelve a 'pendiente' a la bandeja)
   * y se re-notifica a los aprobadores. La OBRA (proyecto_id) es editable.
   */
  async editar(
    solicitudId: string,
    payload: { urgencia?: string | null; notas?: string | null; items?: unknown[] | null; proyecto_id?: string | null },
  ): Promise<{ reenviada: boolean; version: number }> {
    const { data, error } = await this.supabase.client.rpc('editar_requisicion', {
      p_solicitud_id: solicitudId,
      p_urgencia: payload.urgencia ?? null,
      p_notas: payload.notas ?? null,
      p_items: payload.items ?? null,
      p_proyecto_id: payload.proyecto_id ?? null,
    });
    if (error) throw new Error(error.message);
    const res = (data ?? {}) as { reenviada?: boolean; version?: number };
    // BF6 — al reenviar una rechazada corregida, avisa de nuevo a los aprobadores.
    if (res.reenviada) notificarSolicitud(this.supabase.client, 'material', solicitudId, 'creada');
    this.notificaciones.refresh();
    return { reenviada: !!res.reenviada, version: Number(res.version ?? 0) };
  }

  /** BB10 — historial de ediciones de una requisición (qué cambió y cuándo). */
  async ediciones(solicitudId: string): Promise<
    { editado_por: string | null; editado_por_nombre: string | null; editado_at: string; cambios: unknown }[]
  > {
    const { data, error } = await this.supabase.client.rpc('requisicion_ediciones', { p_solicitud_id: solicitudId });
    if (error) throw new Error(error.message);
    return (data ?? []) as { editado_por: string | null; editado_por_nombre: string | null; editado_at: string; cambios: unknown }[];
  }

  // P2 — se eliminó el método deprecado `aprobar()` (RPC aprobar_solicitud_material):
  // la aprobación de requisiciones es SIEMPRE `aprobarRequisicion` (auto-división), en un
  // solo hogar (la bandeja Requisiciones). El RPC legacy queda huérfano en la BD (se puede
  // dropear en una limpieza posterior; no lo llama nadie).

  /**
   * A2 — Aprobación unificada de la Requisición con auto-división:
   *   parte en stock del almacén -> DESPACHO (salida/conduce);
   *   faltante -> SOLICITUD DE COMPRA automática (bandeja de Compras).
   * Un solo paso atómico. Devuelve el resumen de la división.
   */
  /** ED18b — proveedores activos para elegir en la aprobación de renglones a «Comprar» (opcional). */
  async listarProveedoresActivos(): Promise<{ id: string; nombre: string }[]> {
    const { data, error } = await this.supabase.client.from('proveedores').select('id,nombre').eq('activo', true).order('nombre');
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; nombre: string }[];
  }

  /**
   * ED18b — con proveedor elegido al aprobar, convierte la solicitud de compra recién creada en una OC en
   * borrador (aprobar_solicitud_compra, atómica). Los precios son los estimados del catálogo (0 si no hay);
   * Compras los ajusta antes de enviar la OC. Sin proveedor NO se llama: la solicitud queda pendiente.
   */
  async crearOcDesdeSolicitudCompra(
    solicitudCompraId: string, proveedorId: string, fechaEntrega: string | null,
    precioPorArticulo: Record<string, number | null | undefined>, fechaHoy: string,
  ): Promise<string> {
    const { data: its, error: e1 } = await this.supabase.client
      .from('solicitud_compra_items').select('descripcion,cantidad,articulo_id').eq('solicitud_id', solicitudCompraId);
    if (e1) throw new Error(e1.message);
    const items = (its ?? []).map((i: { descripcion: string; cantidad: number; articulo_id: string | null }) => {
      const precio = Number((i.articulo_id && precioPorArticulo[i.articulo_id]) || 0);
      return { articulo_id: i.articulo_id, descripcion: i.descripcion, cantidad: Number(i.cantidad), precio_unitario: precio, total: precio * Number(i.cantidad) };
    });
    const subtotal = items.reduce((a, i) => a + i.total, 0);
    const impuesto = Math.round(subtotal * 0.18 * 100) / 100;
    const { data, error } = await this.supabase.client.rpc('aprobar_solicitud_compra', {
      p_solicitud_id: solicitudCompraId, p_proveedor_id: proveedorId, p_fecha: fechaHoy,
      p_fecha_entrega_esperada: fechaEntrega, p_subtotal: subtotal, p_impuesto: impuesto,
      p_total: subtotal + impuesto, p_notas: 'Creada al aprobar la requisición (precios estimados: ajustar).', p_items: items,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  async aprobarRequisicion(
    id: string,
    payload: {
      /** ED18 — null solo si TODOS los renglones son modo 'comprar'. */
      bodega_id: string | null;
      fecha: string;
      responsable: string | null;
      /** BR2 — usuario responsable enlazado (además del snapshot de texto). */
      responsable_id?: string | null;
      observaciones: string | null;
      /** EB-09 — ubicación (sub-almacén de Odoo) de origen del conduce que genera; null = la del almacén. */
      ubicacion_origen_id?: string | null;
      items: { articulo_id: string | null; descripcion: string; unidad?: string | null; cantidad: number; talla?: string | null; item_id?: string | null; /** ED18 */ modo?: 'despachar' | 'comprar' }[];
      /** EF4 — true: lo que el almacén no alcance va a compra; false: queda pendiente en la requisición. */
      faltante_a_compra: boolean;
    },
  ): Promise<AprobacionRequisicionResultado> {
    // EG7 — Odoo manda: se refresca la cantidad real de estos artículos antes de validar (best-effort, no bloquea).
    await this.refrescoStock.refrescar(payload.bodega_id, payload.items.filter((i) => i.modo !== 'comprar').map((i) => i.articulo_id));
    const { data, error } = await this.supabase.client.rpc('aprobar_requisicion', {
      p_solicitud_id: id,
      p_bodega_id: payload.bodega_id,
      p_fecha: payload.fecha,
      p_responsable: payload.responsable,
      p_responsable_id: payload.responsable_id ?? null,
      p_observaciones: payload.observaciones,
      p_items: payload.items,
      p_faltante_a_compra: payload.faltante_a_compra,
    });

    if (error) throw new Error(error.message);
    // EB-09 — el conduce ya existe (RPC atómica): se le fija la ubicación de origen elegida. El trigger valida que sea de su almacén.
    // Un fallo aquí no revierte la aprobación: el conduce sale de la ubicación del almacén y se puede corregir antes de publicarse.
    const salidaCreada = (data as { salida_id?: string | null } | null)?.salida_id;
    if (payload.ubicacion_origen_id && salidaCreada) {
      await this.supabase.client.from('salidas_inventario').update({ ubicacion_origen_id: payload.ubicacion_origen_id }).eq('id', salidaCreada);
    }
    notificarSolicitud(this.supabase.client, 'material', id, 'aprobada');
    this.notificaciones.refresh();
    const r = (data ?? {}) as Partial<AprobacionRequisicionResultado>;
    return {
      salida_id: r.salida_id ?? null,
      solicitud_compra_id: r.solicitud_compra_id ?? null,
      despachado_total: Number(r.despachado_total ?? 0),
      faltante_total: Number(r.faltante_total ?? 0),
      a_compra_total: Number(r.a_compra_total ?? 0),
      renglones_comprar: Number(r.renglones_comprar ?? 0),
      renglones_despachar: Number(r.renglones_despachar ?? 0),
      faltante_a_compra: r.faltante_a_compra ?? true,
      a_compra: r.a_compra ?? [],
      pendiente: r.pendiente ?? [],
      pendiente_total: Number(r.pendiente_total ?? 0),
    };
  }

  /**
   * U25/V14 — registra un valor "Otro" (texto libre) para la inteligencia de
   * otros_valores (sugerir crear el artículo si se repite). No bloquea el flujo.
   */
  registrarOtro(valor: string, referenciaId: string | null): void {
    const v = (valor ?? '').trim();
    if (!v) return;
    this.supabase.client
      .rpc('registrar_otro_valor', {
        p_contexto: 'requisicion_material',
        p_valor: v,
        p_referencia_id: referenciaId,
      })
      .then(({ error }) => {
        if (error) console.error('registrar_otro_valor failed', error.message);
      });
  }

  async rechazar(id: string, notas?: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('rechazar_solicitud_material', {
      p_solicitud_id: id,
      p_notas: notas ?? null,
    });

    if (error) throw new Error(error.message);
    notificarSolicitud(this.supabase.client, 'material', id, 'rechazada');
    this.notificaciones.refresh();
  }

  // ── BA / Transporte v3 — despachos ─────────────────────────────────────────
  /** Avance por renglón (solicitado vs despachado) de una requisición. */
  /** DT3 — cambia el artículo de un renglón ya aprobado (solo si no tiene despacho). */
  async reemplazarArticuloRenglon(
    itemId: string, articuloId: string, motivo?: string | null,
  ): Promise<{ cambiado: boolean; renglones_compra_actualizados?: number; compra_ya_avanzo?: boolean; despachado_conservado?: number; motivo?: string }> {
    const { data, error } = await this.supabase.client.rpc('reemplazar_articulo_renglon_requisicion', {
      p_item_id: itemId, p_articulo_id: articuloId, p_motivo: motivo ?? null,
    });
    if (error) throw new Error(error.message);
    return data as { cambiado: boolean; renglones_compra_actualizados?: number; compra_ya_avanzo?: boolean; despachado_conservado?: number; motivo?: string };
  }

  async avance(id: string): Promise<RequisicionAvanceItem[]> {
    const { data, error } = await this.supabase.client.rpc('requisicion_avance', { p_solicitud_id: id });
    if (error) throw new Error(error.message);
    return (data ?? []) as RequisicionAvanceItem[];
  }

  /** BR5 — renglones pendientes (faltante) de una requisición, con nombre de artículo,
   *  para prellenar el conduce de compra en ferretería. */
  async pendientesParaCompra(reqId: string): Promise<{ articulo_id: string | null; nombre: string; pendiente: number }[]> {
    const { data, error } = await this.supabase.client.rpc('requisicion_pendiente_items', { p_solicitud_id: reqId });
    if (error) throw new Error(error.message);
    const rows = (data ?? []) as { articulo_id: string | null; pendiente: number }[];
    const ids = [...new Set(rows.map((r) => r.articulo_id).filter((x): x is string => !!x))];
    const nombres = new Map<string, string>();
    if (ids.length) {
      const { data: arts } = await this.supabase.client.schema('sgc').from('articulos').select('id,nombre').in('id', ids);
      for (const a of (arts ?? []) as { id: string; nombre: string }[]) nombres.set(a.id, a.nombre);
    }
    return rows.map((r) => ({
      articulo_id: r.articulo_id,
      nombre: (r.articulo_id && nombres.get(r.articulo_id)) || 'Artículo sin catálogo',
      pendiente: Number(r.pendiente ?? 0),
    }));
  }

  /** Cierre manual (por rol/autor/responsable — gate server-side). */
  async cerrar(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_cerrar', { p_solicitud_id: id });
    if (error) throw new Error(error.message);
    this.notificaciones.refresh();
  }

  /** Cancelación con motivo obligatorio. */
  async cancelar(id: string, motivo: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_cancelar', { p_solicitud_id: id, p_motivo: motivo });
    if (error) throw new Error(error.message);
    this.notificaciones.refresh();
  }

  /** BJ4 — quitar (cancelar) UNA línea de la requisición, con motivo. Deja el resto
   *  despachable y recalcula el estado de la requisición server-side. */
  async cancelarItem(itemId: string, motivo: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_cancelar_item', {
      p_item_id: itemId,
      p_motivo: motivo,
    });
    if (error) throw new Error(error.message);
    this.notificaciones.refresh();
  }

  /** Vincular un conduce suelto (salida) a esta requisición (rectificación). */
  async vincularConduce(id: string, salidaId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_vincular_conduce', { p_solicitud_id: id, p_salida_id: salidaId });
    if (error) throw new Error(error.message);
    this.notificaciones.refresh();
  }

  /** Conduces (salidas) sin vincular — candidatos para vincular a una requisición. */
  async conducesSinVincular(proyectoId?: string | null): Promise<ConduceSuelto[]> {
    const { data, error } = await this.supabase.client.rpc('conduces_sin_vincular', { p_proyecto_id: proyectoId ?? null });
    if (error) throw new Error(error.message);
    return (data ?? []) as ConduceSuelto[];
  }

  /** CJ5 — conduces EXTERNOS emitidos sin requisición (primero los de la obra). */
  async conducesExternosSinVincular(proyectoId?: string | null): Promise<ConduceExternoSuelto[]> {
    const { data, error } = await this.supabase.client.rpc('conduces_externos_sin_vincular', { p_proyecto_id: proyectoId ?? null });
    if (error) throw new Error(error.message);
    return (data ?? []) as ConduceExternoSuelto[];
  }

  /** CJ5 — vincula un conduce externo emitido a esta requisición. */
  async vincularConduceExterno(solicitudId: string, conduceExternoId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('requisicion_vincular_conduce_externo', {
      p_solicitud_id: solicitudId, p_conduce_externo_id: conduceExternoId,
    });
    if (error) throw new Error(error.message);
    this.notificaciones.refresh();
  }

  /** BV4 — cobertura IMPLÍCITA: movimientos (no ligados) cuyo material matcheó renglones
   *  de esta requisición y por eso bajan su pendiente. AT11: se muestra en el detalle. */
  async cobertura(id: string): Promise<RequisicionCoberturaItem[]> {
    const { data, error } = await this.supabase.client.rpc('requisicion_cobertura', { p_solicitud_id: id });
    if (error) throw new Error(error.message);
    return (data ?? []) as RequisicionCoberturaItem[];
  }

  /** BV4 — deshacer un match dudoso (revisar). El pendiente vuelve a subir solo. */
  async desvincularCobertura(coberturaId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('desvincular_cobertura', { p_id: coberturaId });
    if (error) throw new Error(error.message);
  }

  /** BV4 — requisiciones activas (pendiente/aprobada/parcial/por_despachar) de una obra,
   *  para avisar al crear un conduce/salida que su material podría cubrirlas. */
  async activasDeObra(proyectoId: string): Promise<{ id: string; folio: number | null }[]> {
    const { data, error } = await this.supabase.client
      .schema('sgc')
      .from('solicitudes_material')
      .select('id, folio')
      .eq('proyecto_id', proyectoId)
      .in('estado', ['pendiente', 'aprobada', 'parcial', 'por_despachar'])
      .order('fecha_necesidad', { ascending: true, nullsFirst: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; folio: number | null }[];
  }

  /** BV8 — materiales a cargo del usuario (recibido − devuelto en sus obras). */
  async materialesACargo(usuarioId?: string | null): Promise<MaterialACargo[]> {
    const { data, error } = await this.supabase.client.rpc('materiales_a_cargo', { p_usuario_id: usuarioId ?? null });
    if (error) throw new Error(error.message);
    return (data ?? []) as MaterialACargo[];
  }
}

/** BA — un conduce (salida) sin vincular a ninguna requisición. */
export interface ConduceSuelto {
  id: string;
  fecha: string;
  motivo: string | null;
  proyecto_id: string | null;
  estado: string | null;
  despachante_nombre: string | null;
  creado_en: string;
}

/** CJ5 — un conduce EXTERNO emitido sin requisición. */
export interface ConduceExternoSuelto {
  id: string;
  numero: number | null;
  estado: string;
  destino: string | null;
  origen: string | null;
  transporta: string | null;
  created_at: string;
  es_de_la_obra: boolean;
}

/** BA — un renglón del avance de despacho de una requisición. */
export interface RequisicionAvanceItem {
  articulo_id: string | null;
  descripcion: string;
  unidad: string | null;
  talla: string | null;
  solicitado: number;
  despachado: number;
  cubierto: number; // CD7 — cubierto por material llegado a la obra (baja el pendiente)
  pendiente: number;
  estado: 'pendiente' | 'despachada' | 'cancelada'; // BJ4 — estado por línea
  item_id: string; // BJ4 — para quitar la línea
}

/** BV4 — una cobertura implícita (movimiento que matcheó un renglón de la requisición). */
export interface RequisicionCoberturaItem {
  id: string;
  requisicion_item_id: string;
  renglon: string;
  movimiento_tipo: 'salida' | 'entrada';
  movimiento_id: string;
  cantidad: number;
  via: 'articulo' | 'nombre';
  score: number | null;
  revisar: boolean;
  created_at: string;
}

/** BV8 — un material a cargo del ingeniero (neto recibido − devuelto en su obra). */
export interface MaterialACargo {
  proyecto_id: string;
  proyecto: string;
  articulo_id: string;
  articulo: string;
  unidad: string | null;
  cantidad: number;
}
