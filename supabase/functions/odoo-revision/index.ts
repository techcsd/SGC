// odoo-revision/index.ts -- EG7: «Revisar en Odoo» (admin/Tecnología). SOLO LECTURA sobre Odoo. Devuelve lo que Chai debe depurar:
//   · negativos: saldos negativos en ubicaciones internas (SGC los muestra como 0),
//   · almacenes_sin_vincular: almacenes de Odoo que no tienen bodega en SGC,
//   · cuarentenas_activas: ubicaciones «Cuarentena SGC …» que siguen activas en Odoo,
//   · vinculos_archivados: artículos de SGC enlazados a un producto ARCHIVADO en Odoo (su stock real no se puede ver).
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";
import { configDesdeEntorno, OdooClient } from "../_shared/odoo-client.ts";
import { esUbicacionCuarentena } from "../_shared/odoo-stock-refresco.ts";
import { enTandas, vinculosArchivados } from "../_shared/odoo-vinculos.ts";

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");
const ANON_KEY = envRequerido("SUPABASE_ANON_KEY");

// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(edgeSeguro({ nombre: "odoo-revision" }, async (req) => {
  const cors = construirCors(req);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response("ok", { headers: cors });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  const auth = req.headers.get("Authorization") ?? "";
  if (!auth) return json({ ok: false, error: "No autenticado" }, 401);

  const user = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, db: { schema: "sgc" } });
  const { data: u } = await user.auth.getUser();
  if (!u?.user?.id) return json({ ok: false, error: "Sesión inválida" }, 401);
  // Solo admin / Tecnología (la RPC de duplicados ya lo exige; aquí se usa como puerta).
  const { error: eP } = await user.rpc("inventario_duplicados_odoo");
  if (eP) return json({ ok: false, error: "Sin permiso", error_code: "sin_permiso" }, 403);

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const odoo = new OdooClient(configDesdeEntorno());

  const g: Any[] = await odoo.call("stock.quant", "read_group", [[["quantity", "<", 0], ["location_id.usage", "=", "internal"]], ["quantity:sum"], ["location_id", "product_id"]], { lazy: false, limit: 500 });
  const negativos = (g ?? []).map((r: Any) => ({
    producto: String(r.product_id?.[1] ?? ""), ubicacion: String(r.location_id?.[1] ?? ""), cantidad: Number(r.quantity ?? 0),
  })).sort((a: Any, b: Any) => a.cantidad - b.cantidad);

  const whs: Any[] = await odoo.call("stock.warehouse", "search_read", [[]], { fields: ["id", "code", "name"], limit: 200 });
  const { data: vinc } = await admin.from("bodegas").select("odoo_warehouse_id").not("odoo_warehouse_id", "is", null);
  const vinculados = new Set(((vinc ?? []) as Any[]).map((b) => Number(b.odoo_warehouse_id)));
  const almacenes_sin_vincular = whs.filter((w) => !vinculados.has(Number(w.id))).map((w) => ({ id: w.id, codigo: w.code, nombre: w.name }));

  const locs: Any[] = await odoo.call("stock.location", "search_read", [[["complete_name", "ilike", "cuarentena"], ["active", "=", true]]], { fields: ["id", "complete_name"], limit: 200 });
  const cuarentenas_activas = locs.filter((l) => esUbicacionCuarentena(l.complete_name)).map((l) => ({ id: l.id, ubicacion: l.complete_name }));

  // Vínculos a productos archivados en Odoo (best-effort: si falla, el resto de la revisión sigue).
  let vinculos_archivados: ReturnType<typeof vinculosArchivados> = [];
  try {
    const { data: arts } = await admin.from("articulos").select("codigo, nombre, odoo_product_id").eq("activo", true).not("odoo_product_id", "is", null).range(0, 4999);
    const lista = ((arts ?? []) as Any[]).map((a) => ({ codigo: a.codigo, nombre: String(a.nombre ?? ""), odoo_product_id: Number(a.odoo_product_id) }));
    const archivados: Any[] = [];
    for (const ids of enTandas(lista.map((a) => a.odoo_product_id), 200)) {
      archivados.push(...(await odoo.call("product.product", "search_read", [[["id", "in", ids], ["active", "=", false]]], { fields: ["id", "name"], limit: 300 }) as Any[]));
    }
    vinculos_archivados = vinculosArchivados(lista, archivados);
  } catch (e) { console.error("[odoo-revision] vinculos", e instanceof Error ? e.message : e); }

  return json({ ok: true, negativos, almacenes_sin_vincular, cuarentenas_activas, vinculos_archivados });
}));
