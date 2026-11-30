// odoo-api/acciones-conduces.ts — #202: al emitir un conduce, almacenes y
// existencias se leen DIRECTO de Odoo (no del stock local de SGC). Validación
// en el servidor; si Odoo no responde se bloquea, salvo contingencia de almacén
// o el interruptor ODOO_CONDUCE_FALLBACK_SGC=true (emergencia).
import type { SupabaseClient } from "jsr:@supabase/supabase-js@2";
import type { OdooClient } from "../_shared/odoo-client.ts";
import { idSeguro, ParamError, PermisoError } from "./acciones.ts";
import {
  ConduceStockError, fallbackSgcHabilitado, MAX_ARTICULOS_DISPONIBLE, MAX_ITEMS_VALIDAR,
  MENSAJE_DEGRADADO, MENSAJE_FALLBACK_SGC, MENSAJE_ODOO_CAIDO, esOdooCaido, mensajeFaltantes, validarStockOdoo,
  type FaltanteEnriquecido, type ItemSalidaValidar,
} from "../_shared/odoo-stock-directo.ts";
import { disponibilidadPorProducto, existenciasPorProducto } from "../_shared/odoo-traslados.ts";
import { listarAlmacenesOdoo } from "../_shared/odoo-stock-directo.ts";
import { leerPickingConduce, type PickingConduce } from "../_shared/odoo-conduce-detalle.ts";

export const ACCIONES_CONDUCES = [
  "stock.disponible_bodega",
  "stock.disponible_productos",
  "stock.validar_salida",
  "salidas.emitir",
  "conduces.odoo_detalle",
] as const;
export type AccionConduce = typeof ACCIONES_CONDUCES[number];
export const esAccionConduce = (a: string): a is AccionConduce =>
  (ACCIONES_CONDUCES as readonly string[]).includes(a);

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const uuid = (v: unknown, campo: string): string => {
  if (typeof v !== "string" || !UUID.test(v)) throw new ParamError(`${campo} no es un ID válido.`);
  return v;
};

interface ItemIn { articulo_id: string; cantidad: number; talla?: string | null; unidad_capturada?: string | null; factor_aplicado?: number | null; origen_item_id?: string | null }

function leerItems(raw: unknown): ItemIn[] {
  if (!Array.isArray(raw) || raw.length < 1 || raw.length > MAX_ITEMS_VALIDAR) {
    throw new ParamError(`items debe ser una lista de 1 a ${MAX_ITEMS_VALIDAR} renglones.`);
  }
  const items: ItemIn[] = [];
  for (const r of raw) {
    if (!r || typeof r !== "object") throw new ParamError("Cada renglón es inválido.");
    const o = r as Record<string, unknown>;
    const articulo_id = uuid(o.articulo_id, "articulo_id");
    const cantidad = Number(o.cantidad);
    if (!Number.isFinite(cantidad) || cantidad <= 0) throw new ParamError("La cantidad debe ser mayor que cero.");
    items.push({
      articulo_id, cantidad,
      talla: typeof o.talla === "string" ? o.talla : null,
      unidad_capturada: typeof o.unidad_capturada === "string" ? o.unidad_capturada : null,
      factor_aplicado: o.factor_aplicado == null || o.factor_aplicado === "" ? 1 : Number(o.factor_aplicado),
      origen_item_id: typeof o.origen_item_id === "string" && UUID.test(o.origen_item_id) ? o.origen_item_id : null,
    });
  }
  return items;
}

export interface BodegaOdoo {
  id: string; nombre: string;
  odoo_location_id: number | null; odoo_warehouse_id: number | null;
  codigo_odoo: string | null; fuente_odoo: boolean; contingencia: boolean;
}
export interface ArticuloOdoo { id: string; nombre: string; odoo_product_id: number | null }

export interface SalidaOdoo {
  id: string; bodega_id: string; destino_almacen_id: string | null;
  lineas: Array<{ articulo_id: string; odoo_product_id: number | null }>;
}

export interface AdminSgc {
  bodega(id: string): Promise<BodegaOdoo | null>;
  /** Conduce con las bodegas que lo involucran y los artículos (con su vínculo a Odoo). null si no existe. */
  salida?(id: string): Promise<SalidaOdoo | null>;
  articulos(ids: string[]): Promise<ArticuloOdoo[]>;
  /** Existencias de SGC (stock_por_bodega) por artículo: respaldo y fuente de las bodegas que no leen de Odoo. */
  stockSgc?(bodegaId: string, articuloIds: string[]): Promise<Map<string, number>>;
  /** DU — ¿se permite emitir validando contra el último stock conocido cuando Odoo no responde? */
  degradadoPermitido(): Promise<boolean>;
  /** EB-09 — ubicacion de Odoo de una sub-ubicacion ACTIVA de ESTE almacen (null si no existe / es de otro almacen / inactiva). */
  ubicacionOdoo?(bodegaId: string, ubicacionId: string): Promise<number | null>;
  /** DU — deja constancia del conduce emitido en modo degradado y avisa a Tecnología (best-effort). */
  registrarDegradado(salidaId: string, bodegaId: string): Promise<void>;
  registrarSalida(args: {
    fecha: string; bodega_id: string; proyecto_id: string | null; motivo: string;
    responsable: string | null; observaciones: string | null; creado_por: string;
    items: ItemIn[]; responsable_id: string | null; modo: "odoo" | "sgc" | "auto";
  }): Promise<string>;
}

// deno-lint-ignore no-explicit-any
type Any = any;

export function adminDesdeCliente(client: SupabaseClient): AdminSgc {
  return {
    async bodega(id) {
      const { data, error } = await client.from("bodegas").select("id, nombre, odoo_location_id, odoo_warehouse_id, codigo_odoo").eq("id", id).maybeSingle();
      if (error) throw new Error(`bodegas: ${error.message}`);
      if (!data) return null;
      const { data: corte } = await client.from("odoo_corte_bodega").select("fuente_odoo").eq("bodega_id", id).maybeSingle();
      const { data: cont } = await client.from("odoo_contingencias").select("id").eq("bodega_id", id).gt("vigente_hasta", new Date().toISOString()).limit(1);
      return {
        id: data.id, nombre: data.nombre,
        odoo_location_id: data.odoo_location_id ?? null,
        odoo_warehouse_id: data.odoo_warehouse_id ?? null,
        codigo_odoo: data.codigo_odoo ?? null,
        fuente_odoo: !!corte?.fuente_odoo,
        contingencia: !!(cont && cont.length),
      };
    },
    async salida(id) {
      const { data, error } = await client.from("salidas_inventario").select("id, bodega_id, destino_almacen_id").eq("id", id).maybeSingle();
      if (error) throw new Error(`salidas_inventario: ${error.message}`);
      if (!data) return null;
      const { data: det, error: e2 } = await client.from("detalle_salidas").select("articulo_id, articulos(odoo_product_id)").eq("salida_id", id);
      if (e2) throw new Error(`detalle_salidas: ${e2.message}`);
      return {
        id: data.id, bodega_id: data.bodega_id, destino_almacen_id: data.destino_almacen_id ?? null,
        lineas: ((det ?? []) as Any[]).map((d) => ({ articulo_id: d.articulo_id, odoo_product_id: d.articulos?.odoo_product_id ?? null })),
      };
    },
    async ubicacionOdoo(bodegaId, ubicacionId) {
      const { data, error } = await client.from("bodega_ubicaciones").select("odoo_location_id").eq("id", ubicacionId).eq("bodega_id", bodegaId).eq("activa", true).maybeSingle();
      if (error) throw new Error(`bodega_ubicaciones: ${error.message}`);
      return data?.odoo_location_id ? Number(data.odoo_location_id) : null;
    },
    async articulos(ids) {
      if (!ids.length) return [];
      const { data, error } = await client.from("articulos").select("id, nombre, odoo_product_id").in("id", ids);
      if (error) throw new Error(`articulos: ${error.message}`);
      return (data ?? []).map((a: Any) => ({ id: a.id, nombre: a.nombre, odoo_product_id: a.odoo_product_id ?? null }));
    },
    async stockSgc(bodegaId, articuloIds) {
      const mapa = new Map<string, number>();
      if (!articuloIds.length) return mapa;
      const { data, error } = await client.from("stock_por_bodega").select("articulo_id, cantidad").eq("bodega_id", bodegaId).in("articulo_id", articuloIds);
      if (error) throw new Error(`stock_por_bodega: ${error.message}`);
      for (const r of (data ?? []) as Any[]) mapa.set(String(r.articulo_id), Number(r.cantidad));
      return mapa;
    },
    async degradadoPermitido() {
      const { data, error } = await client.rpc("odoo_degradado_permitido");
      if (error) return false; // ante la duda, se bloquea (comportamiento 1.219.0)
      return !!(data as Any)?.permitido;
    },
    async registrarDegradado(salidaId, bodegaId) {
      await client.rpc("odoo_degradado_registrar", { p_salida: salidaId, p_bodega: bodegaId });
    },
    async registrarSalida(args) {
      const { data, error } = await client.rpc("registrar_salida_conduce_odoo", {
        p_fecha: args.fecha, p_bodega_id: args.bodega_id, p_proyecto_id: args.proyecto_id,
        p_motivo: args.motivo, p_responsable: args.responsable, p_observaciones: args.observaciones,
        p_creado_por: args.creado_por, p_items: args.items, p_responsable_id: args.responsable_id,
        p_modo: args.modo,
      });
      if (error) throw new ConduceStockError("datos", error.message);
      if (!data) throw new ConduceStockError("datos", "No se pudo registrar el conduce.");
      return String(data);
    },
  };
}

async function preparar(admin: AdminSgc, bodegaId: string, items: ItemIn[]): Promise<{
  bodega: BodegaOdoo; itemsOdoo: ItemSalidaValidar[]; sinHomologar: string[];
}> {
  const bodega = await admin.bodega(bodegaId);
  if (!bodega) throw new ConduceStockError("datos", "El almacén no existe.");
  const arts = await admin.articulos(items.map((i) => i.articulo_id));
  const porId = new Map(arts.map((a) => [a.id, a]));
  const itemsOdoo: ItemSalidaValidar[] = [];
  const sinHomologar: string[] = [];
  for (const i of items) {
    const a = porId.get(i.articulo_id);
    if (!a) throw new ConduceStockError("datos", "Hay un artículo que no existe en el catálogo.");
    if (!a.odoo_product_id) sinHomologar.push(a.nombre);
    itemsOdoo.push({ articulo_id: a.id, cantidad: i.cantidad, nombre: a.nombre, odoo_product_id: a.odoo_product_id });
  }
  return { bodega, itemsOdoo, sinHomologar };
}

/** EB-09 — si el conduce eligio una sub-ubicacion, las existencias se validan EN ESA ubicacion (no en todo el almacen). */
async function conUbicacion(admin: AdminSgc, bodega: BodegaOdoo, ubicacionId: string | null | undefined): Promise<BodegaOdoo> {
  if (!ubicacionId) return bodega;
  const loc = await admin.ubicacionOdoo?.(bodega.id, ubicacionId);
  if (!loc) throw new ConduceStockError("datos", "La ubicación de origen no pertenece a este almacén o está inactiva.");
  return { ...bodega, odoo_location_id: loc };
}
const ubicacionOpcional = (v: unknown, campo: string): string | null => (v == null || v === "" ? null : uuid(v, campo));

function exigirHomologacion(bodega: BodegaOdoo, sinHomologar: string[]): void {
  if (!bodega.odoo_location_id) {
    throw new ConduceStockError("no_homologado", `El almacén ${bodega.nombre} no está homologado con Odoo.`);
  }
  if (sinHomologar.length) {
    throw new ConduceStockError("no_homologado", `Estos artículos no están homologados con Odoo: ${sinHomologar.join(", ")}. Vincúlalos y reintenta.`);
  }
}

export interface ResultadoValidacion {
  ok: boolean;
  origen: "odoo" | "sgc" | "prueba";
  /** DU — true cuando se validó con stock local por caída de Odoo (modo degradado automático). */
  degradado?: boolean;
  aviso?: string;
  consultado_en?: string;
  faltantes: FaltanteEnriquecido[];
  disponible?: Record<string, number>;
}

async function validarContraOdoo(
  odoo: OdooClient, admin: AdminSgc, bodega: BodegaOdoo, itemsOdoo: ItemSalidaValidar[], sinHomologar: string[],
): Promise<ResultadoValidacion> {
  exigirHomologacion(bodega, sinHomologar);
  try {
    const faltantes = await validarStockOdoo(odoo, bodega.odoo_location_id!, itemsOdoo);
    if (faltantes.length) throw new ConduceStockError("sin_stock", mensajeFaltantes(faltantes), faltantes);
    return { ok: true, origen: "odoo", consultado_en: new Date().toISOString(), faltantes: [] };
  } catch (e) {
    if (e instanceof ConduceStockError) throw e;
    if (esOdooCaido(e)) {
      if (bodega.contingencia || fallbackSgcHabilitado()) {
        return { ok: true, origen: "sgc", aviso: MENSAJE_FALLBACK_SGC, faltantes: [] };
      }
      // DU — degradación automática (solo caída de Odoo, nunca "sin stock"): último sondeo bueno reciente.
      if (await admin.degradadoPermitido()) {
        return { ok: true, origen: "sgc", degradado: true, aviso: MENSAJE_DEGRADADO, faltantes: [] };
      }
      throw new ConduceStockError("odoo_caido", MENSAJE_ODOO_CAIDO);
    }
    throw e;
  }
}

const r6 = (n: number) => Math.round(n * 1e6) / 1e6;

interface Ctx {
  odoo: OdooClient; admin: AdminSgc; usuarioId: string;
  /** ¿Puede el usuario (con SU JWT) operar esta bodega? Sin esta dependencia se deniega (fail closed). */
  puedeVerBodega?: (bodegaId: string) => Promise<boolean>;
}
const MENSAJE_SIN_ACCESO = "No tienes acceso a la bodega de este conduce.";

/** Exige acceso a TODAS las bodegas dadas. */
async function exigirAcceso(ctx: Ctx, ids: Array<string | null | undefined>): Promise<void> {
  if (!ctx.puedeVerBodega) throw new PermisoError(MENSAJE_SIN_ACCESO);
  for (const id of new Set(ids.filter((v): v is string => !!v))) {
    if (!(await ctx.puedeVerBodega(id))) throw new PermisoError(MENSAJE_SIN_ACCESO);
  }
}

/** Exige acceso a AL MENOS UNA bodega (quien recibe en el destino también puede ver el conduce). */
async function exigirAlgunAcceso(ctx: Ctx, ids: Array<string | null | undefined>): Promise<void> {
  if (!ctx.puedeVerBodega) throw new PermisoError(MENSAJE_SIN_ACCESO);
  for (const id of new Set(ids.filter((v): v is string => !!v))) {
    if (await ctx.puedeVerBodega(id)) return;
  }
  throw new PermisoError(MENSAJE_SIN_ACCESO);
}

export interface AlmacenVisible { warehouse_id: number | null; codigo: string | null; nombre: string; origen_nombre: "odoo" | "sgc" }

/**
 * Nombre del almacén según ODOO (fuente única). Si la bodega no está homologada o Odoo no lo devuelve, cae al nombre de SGC
 * marcado `origen_nombre: "sgc"`: el nombre nunca bloquea una lectura que sí funcionó.
 */
export async function almacenVisible(odoo: OdooClient, bodega: BodegaOdoo): Promise<AlmacenVisible> {
  const sgc: AlmacenVisible = { warehouse_id: bodega.odoo_warehouse_id, codigo: bodega.codigo_odoo, nombre: bodega.nombre, origen_nombre: "sgc" };
  if (!bodega.odoo_warehouse_id) return sgc;
  try {
    const a = (await listarAlmacenesOdoo(odoo, odoo.companyId)).find((x) => x.warehouse_id === bodega.odoo_warehouse_id);
    return a ? { warehouse_id: a.warehouse_id, codigo: a.codigo, nombre: a.nombre, origen_nombre: "odoo" } : sgc;
  } catch (e) {
    console.error("[odoo-api] almacenVisible: no se pudo leer el nombre del almacén en Odoo:", e instanceof Error ? e.message : e);
    return sgc;
  }
}

/** Forma histórica de `almacen` en las respuestas de stock, con el nombre de Odoo. */
async function almacenDe(ctx: Ctx, bodega: BodegaOdoo) {
  const a = await almacenVisible(ctx.odoo, bodega);
  return { nombre: a.nombre, origen_nombre: a.origen_nombre, codigo_odoo: a.codigo ?? bodega.codigo_odoo, location_id: bodega.odoo_location_id, warehouse_id: bodega.odoo_warehouse_id };
}

const disponibleBodega = {
  normalizar(p: Record<string, unknown>) {
    const bodega_id = uuid(p.bodega_id, "bodega_id");
    if (!Array.isArray(p.articulo_ids) || p.articulo_ids.length < 1 || p.articulo_ids.length > MAX_ARTICULOS_DISPONIBLE) {
      throw new ParamError(`articulo_ids debe ser una lista de 1 a ${MAX_ARTICULOS_DISPONIBLE} IDs.`);
    }
    const articulo_ids = [...new Set((p.articulo_ids as unknown[]).map((v, i) => uuid(v, `articulo_ids[${i}]`)))];
    return { bodega_id, articulo_ids, ubicacion_id: ubicacionOpcional(p.ubicacion_id, "ubicacion_id") };
  },
  async ejecutar(ctx: Ctx, p: { bodega_id: string; articulo_ids: string[]; ubicacion_id?: string | null }) {
    await exigirAcceso(ctx, [p.bodega_id]);
    const bodega0 = await ctx.admin.bodega(p.bodega_id);
    if (!bodega0) throw new ConduceStockError("datos", "El almacén no existe.");
    const bodega = await conUbicacion(ctx.admin, bodega0, p.ubicacion_id);
    const arts = await ctx.admin.articulos(p.articulo_ids);
    // El front no decide la fuente: siempre recibe la misma forma, venga de SGC (tablas) u Odoo (en vivo).
    const filasSgc = async () => {
      const mapa = (await ctx.admin.stockSgc?.(bodega.id, p.articulo_ids)) ?? new Map<string, number>();
      return arts.map((a) => ({ articulo_id: a.id, nombre: a.nombre, odoo_product_id: a.odoo_product_id, disponible: r6(mapa.get(a.id) ?? 0) }));
    };
    const respuestaSgc = async (extra: { aviso?: "contingencia" | "degradado"; degradado?: boolean } = {}) => ({
      origen: "sgc" as const, fuente_odoo: bodega.fuente_odoo, homologada: !!bodega.odoo_location_id,
      contingencia: bodega.contingencia, consultado_en: null, filas: await filasSgc(), ...extra,
    });
    if (!bodega.fuente_odoo || !bodega.odoo_location_id) return respuestaSgc();
    const conId = arts.filter((a) => a.odoo_product_id);
    let mapa: Map<number, number>;
    try {
      mapa = conId.length
        ? await disponibilidadPorProducto(ctx.odoo, bodega.odoo_location_id, conId.map((a) => a.odoo_product_id!))
        : new Map<number, number>();
    } catch (e) {
      if (!esOdooCaido(e)) throw e;
      // Mismas reglas que salidas.emitir: contingencia vigente o fallback activo -> stock de SGC; si no, el último sondeo bueno (DU); si no, se bloquea.
      if (bodega.contingencia || fallbackSgcHabilitado()) return respuestaSgc({ aviso: "contingencia" });
      if (await ctx.admin.degradadoPermitido()) return respuestaSgc({ aviso: "degradado", degradado: true });
      throw new ConduceStockError("odoo_caido", MENSAJE_ODOO_CAIDO);
    }
    return {
      origen: "odoo" as const, fuente_odoo: true, homologada: true, contingencia: bodega.contingencia,
      consultado_en: new Date().toISOString(),
      almacen: await almacenDe(ctx, bodega),
      filas: arts.map((a) => ({
        articulo_id: a.id, nombre: a.nombre, odoo_product_id: a.odoo_product_id,
        disponible: a.odoo_product_id ? r6(mapa.get(a.odoo_product_id) ?? 0) : 0,
      })),
    };
  },
};

const validarSalida = {
  normalizar(p: Record<string, unknown>) {
    return { bodega_id: uuid(p.bodega_id, "bodega_id"), items: leerItems(p.items), ubicacion_id: ubicacionOpcional(p.ubicacion_id, "ubicacion_id") };
  },
  async ejecutar(ctx: Ctx, p: { bodega_id: string; items: ItemIn[]; ubicacion_id?: string | null }) {
    await exigirAcceso(ctx, [p.bodega_id]);
    const prep = await preparar(ctx.admin, p.bodega_id, p.items);
    const { itemsOdoo, sinHomologar } = prep;
    const bodega = await conUbicacion(ctx.admin, prep.bodega, p.ubicacion_id);
    if (!bodega.fuente_odoo) return { ok: true, origen: "sgc" as const, faltantes: [] };
    return await validarContraOdoo(ctx.odoo, ctx.admin, bodega, itemsOdoo, sinHomologar);
  },
};

const emitir = {
  normalizar(p: Record<string, unknown>) {
    const fecha = String(p.fecha ?? "");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new ParamError("fecha no es válida.");
    const motivo = String(p.motivo ?? "").trim();
    if (!motivo) throw new ParamError("El motivo es obligatorio.");
    return {
      fecha,
      bodega_id: uuid(p.bodega_id, "bodega_id"),
      proyecto_id: p.proyecto_id == null || p.proyecto_id === "" ? null : uuid(p.proyecto_id, "proyecto_id"),
      motivo,
      responsable: p.responsable == null ? null : String(p.responsable),
      responsable_id: p.responsable_id == null || p.responsable_id === "" ? null : uuid(p.responsable_id, "responsable_id"),
      observaciones: p.observaciones == null ? null : String(p.observaciones),
      items: leerItems(p.items),
      ubicacion_origen_id: ubicacionOpcional(p.ubicacion_origen_id, "ubicacion_origen_id"),
    };
  },
  async ejecutar(ctx: Ctx, p: ReturnType<typeof emitir.normalizar>) {
    await exigirAcceso(ctx, [p.bodega_id]);
    const prep = await preparar(ctx.admin, p.bodega_id, p.items);
    const { itemsOdoo, sinHomologar } = prep;
    const bodega = await conUbicacion(ctx.admin, prep.bodega, p.ubicacion_origen_id);
    let modo: "odoo" | "sgc" | "auto" = "auto";
    let validacion: ResultadoValidacion = { ok: true, origen: "sgc", faltantes: [] };
    if (bodega.fuente_odoo) {
      validacion = await validarContraOdoo(ctx.odoo, ctx.admin, bodega, itemsOdoo, sinHomologar);
      modo = validacion.origen === "odoo" ? "odoo" : "sgc";
    }
    const salida_id = await ctx.admin.registrarSalida({
      fecha: p.fecha, bodega_id: p.bodega_id, proyecto_id: p.proyecto_id, motivo: p.motivo,
      responsable: p.responsable, observaciones: p.observaciones, creado_por: ctx.usuarioId,
      items: p.items, responsable_id: p.responsable_id, modo,
    });
    if (validacion.degradado) {
      try { await ctx.admin.registrarDegradado(salida_id, p.bodega_id); } catch { /* best-effort: el conduce ya existe */ }
    }
    return { salida_id, validacion: validacion.origen, aviso: validacion.aviso ?? null, consultado_en: validacion.consultado_en ?? null };
  },
};


const disponibleProductos = {
  normalizar(p: Record<string, unknown>) {
    const bodega_id = uuid(p.bodega_id, "bodega_id");
    if (!Array.isArray(p.product_ids) || p.product_ids.length < 1 || p.product_ids.length > MAX_ARTICULOS_DISPONIBLE) {
      throw new ParamError(`product_ids debe ser una lista de 1 a ${MAX_ARTICULOS_DISPONIBLE} IDs.`);
    }
    const product_ids = [...new Set(p.product_ids.map((v) => {
      const id = idSeguro(v, "product_ids");
      if (!id) throw new ParamError("product_ids no es un ID de Odoo válido.");
      return id;
    }))].sort((a, b) => a - b);
    return { bodega_id, product_ids };
  },
  async ejecutar(ctx: Ctx, p: { bodega_id: string; product_ids: number[] }) {
    await exigirAcceso(ctx, [p.bodega_id]);
    const bodega = await ctx.admin.bodega(p.bodega_id);
    if (!bodega) throw new ConduceStockError("datos", "El almacén no existe.");
    if (!bodega.fuente_odoo || !bodega.odoo_location_id) {
      return {
        origen: "sgc" as const, fuente_odoo: bodega.fuente_odoo, homologada: !!bodega.odoo_location_id,
        contingencia: bodega.contingencia, consultado_en: null,
        filas: p.product_ids.map((producto_id) => ({ producto_id, disponible: 0, fisica: 0, reservada: 0 })),
      };
    }
    const mapa = await existenciasPorProducto(ctx.odoo, bodega.odoo_location_id, p.product_ids);
    return {
      origen: "odoo" as const, fuente_odoo: true, homologada: true, contingencia: bodega.contingencia,
      consultado_en: new Date().toISOString(),
      almacen: await almacenDe(ctx, bodega),
      filas: p.product_ids.map((producto_id) => {
        const e = mapa.get(producto_id);
        return { producto_id, disponible: r6(e?.disponible ?? 0), fisica: r6(e?.fisica ?? 0), reservada: r6(e?.reservada ?? 0) };
      }),
    };
  },
};

interface LineaVista { articulo_id: string; producto_odoo_id: number | null; a: { pedido: number; hecho: number } | null; b: { pedido: number; hecho: number } | null }

const cantidadDe = (pk: PickingConduce | null, productoId: number | null): { pedido: number; hecho: number } | null => {
  if (!pk || !productoId) return null;
  const l = pk.lineas.find((x) => x.producto_odoo_id === productoId);
  return l ? { pedido: l.pedido, hecho: l.hecho } : null;
};

/**
 * Lo que ODOO dice de un conduce ya existente (nombre del almacén, pickings A/B y cantidades por artículo), en vivo y sin caché.
 * No escribe nada. `a`/`b` = null mientras Odoo no tenga el picking (pendiente de publicar): el cliente muestra los datos de SGC etiquetados.
 */
const odooDetalle = {
  normalizar: (p: Record<string, unknown>) => ({ salida_id: uuid(p.salida_id, "salida_id") }),
  async ejecutar(ctx: Ctx, p: { salida_id: string }) {
    if (!ctx.admin.salida) throw new Error("AdminSgc.salida no está disponible.");
    const s = await ctx.admin.salida(p.salida_id);
    if (!s) throw new ParamError("El conduce no existe.");
    await exigirAlgunAcceso(ctx, [s.bodega_id, s.destino_almacen_id]);
    const bodega = await ctx.admin.bodega(s.bodega_id);
    if (!bodega) throw new ConduceStockError("datos", "El almacén no existe.");
    const [almacen, a, b] = await Promise.all([
      almacenVisible(ctx.odoo, bodega),
      leerPickingConduce(ctx.odoo, p.salida_id, "A"),
      leerPickingConduce(ctx.odoo, p.salida_id, "B"),
    ]);
    // Odoo suma por producto: si varias líneas (o artículos SGC) apuntan al mismo producto no se puede atribuir la cantidad a una sola
    // línea sin inflarla; esas líneas quedan sin dato de Odoo y el cliente muestra el de SGC.
    const lineasPorProducto = new Map<number, number>();
    for (const l of s.lineas) if (l.odoo_product_id) lineasPorProducto.set(l.odoo_product_id, (lineasPorProducto.get(l.odoo_product_id) ?? 0) + 1);
    const atribuible = (productoId: number | null) => !!productoId && lineasPorProducto.get(productoId) === 1;
    const lineas: LineaVista[] = s.lineas.map((l) => ({
      articulo_id: l.articulo_id, producto_odoo_id: l.odoo_product_id,
      a: atribuible(l.odoo_product_id) ? cantidadDe(a, l.odoo_product_id) : null,
      b: atribuible(l.odoo_product_id) ? cantidadDe(b, l.odoo_product_id) : null,
    }));
    const resumen = (pk: PickingConduce | null) => (pk ? { picking_id: pk.picking_id, nombre: pk.nombre, estado: pk.estado, con_devolucion: pk.con_devolucion } : null);
    return { almacen, homologada: !!bodega.odoo_warehouse_id, picking_a: resumen(a), picking_b: resumen(b), lineas, consultado_en: new Date().toISOString() };
  },
};

export const DEFINICIONES_CONDUCES = {
  "stock.disponible_bodega": disponibleBodega,
  "stock.disponible_productos": disponibleProductos,
  "stock.validar_salida": validarSalida,
  "salidas.emitir": emitir,
  "conduces.odoo_detalle": odooDetalle,
};
