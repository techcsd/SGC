// odoo-stock-refrescar/index.ts -- EG7: refresco PUNTUAL de la cantidad de unos artículos en un almacén, leída en vivo de Odoo.
// Problema que resuelve: el validador de existencias (aprobar requisición, app) compara contra la copia stock_por_bodega, que el
// conciliador actualiza cada 5 min. Si Odoo ya tiene el material, la persona no debe quedar bloqueada por una copia vieja.
//
//   POST { bodega_id: uuid, articulo_ids: uuid[] }   (JWT de cualquier usuario autenticado; solo LEE de Odoo y refresca la copia)
//   → { ok: true, odoo: true, actualizados }   |   { ok: true, odoo: false, motivo }  (Odoo no respondió: se usa la copia)
//
// SOLO LECTURA sobre Odoo (stock.quant). Suma las ubicaciones internas del árbol del almacén y EXCLUYE cualquier ubicación de
// cuarentena («Cuarentena SGC …»). Si Odoo no responde en 5 s no falla: devuelve odoo=false y el llamador sigue con la copia.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";
import { configDesdeEntorno, OdooClient } from "../_shared/odoo-client.ts";
import { sumarSinCuarentena } from "../_shared/odoo-stock-refresco.ts";

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");
const ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const MAX_ARTICULOS = 200;
const TIMEOUT_ODOO_MS = 5_000;

// deno-lint-ignore no-explicit-any
type Any = any;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

Deno.serve(edgeSeguro({ nombre: "odoo-stock-refrescar" }, async (req) => {
  const cors = construirCors(req);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader) return json({ ok: false, error: "No autenticado" }, 401);
  const userClient = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: u } = await userClient.auth.getUser();
  if (!u?.user?.id) return json({ ok: false, error: "Sesión inválida" }, 401);

  let body: Any;
  try { body = await req.json(); } catch { return json({ ok: false, error: "Cuerpo inválido" }, 400); }
  const bodegaId = String(body?.bodega_id ?? "");
  const articuloIds: string[] = Array.isArray(body?.articulo_ids) ? body.articulo_ids.map(String).filter((x: string) => UUID.test(x)) : [];
  if (!UUID.test(bodegaId) || articuloIds.length === 0) return json({ ok: false, error: "Faltan bodega_id o articulo_ids" }, 400);
  if (articuloIds.length > MAX_ARTICULOS) return json({ ok: false, error: `Máximo ${MAX_ARTICULOS} artículos por llamada` }, 400);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const { data: b } = await admin.from("bodegas").select("odoo_location_id, odoo_instancia_id").eq("id", bodegaId).maybeSingle();
  if (!b?.odoo_location_id) return json({ ok: true, odoo: false, motivo: "almacen_sin_vinculo_odoo" });
  const { data: arts } = await admin.from("articulos").select("odoo_product_id").in("id", articuloIds).not("odoo_product_id", "is", null);
  const productos: number[] = [...new Set(((arts ?? []) as Any[]).map((a) => Number(a.odoo_product_id)))];
  if (productos.length === 0) return json({ ok: true, odoo: false, motivo: "articulos_sin_homologar" });

  try {
    const odoo = new OdooClient(configDesdeEntorno());
    const g = await Promise.race([
      odoo.call("stock.quant", "read_group", [[
        ["location_id", "child_of", Number(b.odoo_location_id)],
        ["location_id.usage", "=", "internal"],
        ["product_id", "in", productos],
      ], ["quantity:sum"], ["location_id", "product_id"]], { lazy: false, limit: 20000 }),
      new Promise((_, rej) => setTimeout(() => rej(new Error("timeout_odoo")), TIMEOUT_ODOO_MS)),
    ]) as Any[];
    // Para excluir cuarentena hace falta el nombre de la ubicación: se resuelve por id.
    const locIds = [...new Set((g ?? []).map((r: Any) => r.location_id?.[0]).filter(Boolean))] as number[];
    const locs = locIds.length
      ? await odoo.call("stock.location", "search_read", [[["id", "in", locIds]]], { fields: ["complete_name"], limit: 1000 })
      : [];
    const nombres = new Map<number, string>((locs as Any[]).map((l) => [l.id, String(l.complete_name ?? "")]));
    const filas = sumarSinCuarentena(
      (g ?? []).map((r: Any) => ({ locationId: r.location_id?.[0], productId: r.product_id?.[0], cantidad: Number(r.quantity ?? 0) })),
      nombres,
    );
    const { data: n, error } = await admin.rpc("odoo_stock_refrescar_articulos", { p_bodega: bodegaId, p_productos: productos, p_filas: filas });
    if (error) return json({ ok: true, odoo: false, motivo: "no_se_pudo_actualizar_copia" });
    return json({ ok: true, odoo: true, actualizados: n ?? 0 });
  } catch (e) {
    const motivo = e instanceof Error && e.message === "timeout_odoo" ? "odoo_lento" : "odoo_no_disponible";
    console.error("[odoo-stock-refrescar]", e instanceof Error ? e.message : e);
    return json({ ok: true, odoo: false, motivo });
  }
}));
