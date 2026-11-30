// Conduces con ODOO como fuente única: nombre del almacén, cantidades de los pickings A/B y acceso por bodega.
import { assert, assertEquals, assertRejects } from "jsr:@std/assert@1";
import type { OdooClient } from "../_shared/odoo-client.ts";
import { DEFINICIONES_CONDUCES, type AdminSgc, almacenVisible } from "./acciones-conduces.ts";
import { ParamError, PermisoError } from "./acciones.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const BODEGA = "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa";
const DESTINO = "dddddddd-dddd-4ddd-8ddd-dddddddddddd";
const ART = "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb";
const SALIDA = "11111111-2222-4333-8444-555555555555"; // UUID v4 válido (la acción valida versión y variante)

/** Odoo simulado en memoria con lo que lee el gateway (almacenes, quants, pickings y movimientos). */
function odoo(o: { almacenes?: Any[]; pickings?: Any[]; moves?: Any[]; cae?: boolean } = {}) {
  const llamadas: string[] = [];
  const c = {
    companyId: 1,
    // deno-lint-ignore require-await
    async call(model: string, method: string, args: Any[] = []) {
      llamadas.push(`${model}.${method}`);
      if (o.cae) throw new Error("caído");
      if (model === "stock.warehouse") return o.almacenes ?? [{ id: 3, code: "BA", name: "Almacén Principal (Odoo)", lot_stock_id: [11, "BA/Stock"] }];
      if (model === "stock.quant") return [{ product_id: [7, "Cemento"], quantity: 12, reserved_quantity: 2 }];
      if (model === "stock.picking") {
        const like = String(args[0].find((d: Any) => d[0] === "origin")[2]).replace("%", "");
        return (o.pickings ?? []).filter((p) => p.origin.startsWith(like) && p.state !== "cancel");
      }
      if (model === "stock.move") { const ids = args[0].find((d: Any) => d[0] === "id")[2]; return (o.moves ?? []).filter((m) => ids.includes(m.id)); }
      throw new Error(`no simulado ${model}.${method}`);
    },
  };
  return { odoo: c as unknown as OdooClient, llamadas };
}

const adminFalso = (over: { warehouse?: number | null } = {}): AdminSgc => ({
  degradadoPermitido: () => Promise.resolve(false),
  registrarDegradado: () => Promise.resolve(),
  bodega: (id) => Promise.resolve({
    id, nombre: "Bodega SGC (nombre viejo)", odoo_location_id: 11, odoo_warehouse_id: over.warehouse === undefined ? 3 : over.warehouse,
    codigo_odoo: "BA", fuente_odoo: true, contingencia: false,
  }),
  articulos: () => Promise.resolve([{ id: ART, nombre: "Cemento", odoo_product_id: 7 }]),
  salida: (id) => Promise.resolve(id === SALIDA ? { id, bodega_id: BODEGA, destino_almacen_id: DESTINO, lineas: [{ articulo_id: ART, odoo_product_id: 7 }] } : null),
  registrarSalida: () => Promise.resolve(SALIDA),
});
const acceso = (permitidas: string[]) => (id: string) => Promise.resolve(permitidas.includes(id));
const picking = (id: number, origin: string, state = "done", move_ids = [id * 10]) => ({ id, name: `WH/INT/0000${id}`, state, origin, move_ids });
const move = (id: number, pk: number, pedido: number, hecho: number) => ({ id, picking_id: [pk, "x"], product_id: [7, "p"], product_uom_qty: pedido, quantity: hecho, state: "done" });

Deno.test("almacenVisible: usa el NOMBRE de Odoo; sin homologar o sin coincidencia cae al de SGC (marcado)", async () => {
  const b = await adminFalso().bodega(BODEGA) as Any;
  assertEquals((await almacenVisible(odoo().odoo, b)).nombre, "Almacén Principal (Odoo)");
  assertEquals((await almacenVisible(odoo().odoo, b)).origen_nombre, "odoo");
  const sin = await almacenVisible(odoo().odoo, { ...b, odoo_warehouse_id: null });
  assertEquals([sin.nombre, sin.origen_nombre], ["Bodega SGC (nombre viejo)", "sgc"]);
  const otro = await almacenVisible(odoo({ almacenes: [{ id: 99, code: "X", name: "Otro", lot_stock_id: false }] }).odoo, b);
  assertEquals(otro.origen_nombre, "sgc");
  const caido = await almacenVisible(odoo({ cae: true }).odoo, b); // el nombre nunca rompe la lectura
  assertEquals([caido.nombre, caido.origen_nombre], ["Bodega SGC (nombre viejo)", "sgc"]);
});

Deno.test("stock.disponible_bodega / _productos: el almacén lleva el nombre de Odoo", async () => {
  const ctx = { odoo: odoo().odoo, admin: adminFalso(), usuarioId: "u1", puedeVerBodega: acceso([BODEGA]) };
  const a = await DEFINICIONES_CONDUCES["stock.disponible_bodega"].ejecutar(ctx, { bodega_id: BODEGA, articulo_ids: [ART] }) as Any;
  assertEquals([a.almacen.nombre, a.almacen.origen_nombre], ["Almacén Principal (Odoo)", "odoo"]);
  const p = await DEFINICIONES_CONDUCES["stock.disponible_productos"].ejecutar(ctx, { bodega_id: BODEGA, product_ids: [7] }) as Any;
  assertEquals(p.almacen.nombre, "Almacén Principal (Odoo)");
});

Deno.test("conduces.odoo_detalle: A y B publicados -> nombre del almacén y cantidades de Odoo por artículo", async () => {
  const { odoo: o } = odoo({
    pickings: [picking(1, `SGC-TRAS-${SALIDA}-A`), picking(2, `SGC-TRAS-${SALIDA}-B`)],
    moves: [move(10, 1, 10, 10), move(20, 2, 10, 8)],
  });
  const r = await DEFINICIONES_CONDUCES["conduces.odoo_detalle"].ejecutar(
    { odoo: o, admin: adminFalso(), usuarioId: "u1", puedeVerBodega: acceso([BODEGA]) }, { salida_id: SALIDA }) as Any;
  assertEquals(r.almacen.nombre, "Almacén Principal (Odoo)");
  assertEquals([r.picking_a.nombre, r.picking_a.estado, r.picking_b.nombre], ["WH/INT/00001", "done", "WH/INT/00002"]);
  assertEquals(r.lineas, [{ articulo_id: ART, producto_odoo_id: 7, a: { pedido: 10, hecho: 10 }, b: { pedido: 10, hecho: 8 } }]);
  assert(typeof r.consultado_en === "string");
});

Deno.test("conduces.odoo_detalle: dos líneas con el mismo producto de Odoo NO reciben la cantidad sumada (se queda SGC)", async () => {
  const admin = adminFalso();
  admin.salida = (id) => Promise.resolve({ id, bodega_id: BODEGA, destino_almacen_id: null, lineas: [
    { articulo_id: ART, odoo_product_id: 7 }, { articulo_id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", odoo_product_id: 7 },
  ] });
  const { odoo: o } = odoo({ pickings: [picking(1, `SGC-TRAS-${SALIDA}-A`)], moves: [move(10, 1, 10, 10)] });
  const r = await DEFINICIONES_CONDUCES["conduces.odoo_detalle"].ejecutar(
    { odoo: o, admin, usuarioId: "u1", puedeVerBodega: acceso([BODEGA]) }, { salida_id: SALIDA }) as Any;
  assertEquals(r.lineas.map((l: Any) => [l.a, l.b]), [[null, null], [null, null]]);
  assertEquals(r.picking_a.nombre, "WH/INT/00001"); // el picking sí se informa
});

Deno.test("conduces.odoo_detalle: aún sin picking en Odoo -> a/b null (el cliente muestra SGC etiquetado)", async () => {
  const r = await DEFINICIONES_CONDUCES["conduces.odoo_detalle"].ejecutar(
    { odoo: odoo().odoo, admin: adminFalso(), usuarioId: "u1", puedeVerBodega: acceso([BODEGA]) }, { salida_id: SALIDA }) as Any;
  assertEquals([r.picking_a, r.picking_b, r.lineas[0].a, r.lineas[0].b], [null, null, null, null]);
});

Deno.test("conduces.odoo_detalle: bodega sin homologar -> homologada=false y nombre de SGC", async () => {
  const r = await DEFINICIONES_CONDUCES["conduces.odoo_detalle"].ejecutar(
    { odoo: odoo().odoo, admin: adminFalso({ warehouse: null }), usuarioId: "u1", puedeVerBodega: acceso([BODEGA]) }, { salida_id: SALIDA }) as Any;
  assertEquals([r.homologada, r.almacen.nombre, r.almacen.origen_nombre], [false, "Bodega SGC (nombre viejo)", "sgc"]);
});

Deno.test("conduces.odoo_detalle: acceso a origen O destino basta; sin ninguno -> PermisoError; sin dependencia -> deniega", async () => {
  const ejecutar = (puede?: (id: string) => Promise<boolean>) => DEFINICIONES_CONDUCES["conduces.odoo_detalle"].ejecutar(
    { odoo: odoo().odoo, admin: adminFalso(), usuarioId: "u1", puedeVerBodega: puede }, { salida_id: SALIDA });
  await ejecutar(acceso([DESTINO])); // quien recibe en el destino también puede ver el conduce
  await assertRejects(() => ejecutar(acceso([])), PermisoError);
  await assertRejects(() => ejecutar(undefined), PermisoError);
});

Deno.test("conduces.odoo_detalle: conduce inexistente -> ParamError; id inválido -> ParamError", async () => {
  const ctx = { odoo: odoo().odoo, admin: adminFalso(), usuarioId: "u1", puedeVerBodega: acceso([BODEGA]) };
  await assertRejects(() => DEFINICIONES_CONDUCES["conduces.odoo_detalle"].ejecutar(ctx, { salida_id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc" }), ParamError);
  let lanzo = false;
  try { DEFINICIONES_CONDUCES["conduces.odoo_detalle"].normalizar({ salida_id: "no-uuid" }); } catch { lanzo = true; }
  assertEquals(lanzo, true);
});

Deno.test("acciones de stock y emisión exigen acceso a la bodega (fail closed) y no leen Odoo si se deniega", async () => {
  const { odoo: o, llamadas } = odoo();
  const ctx = (puede?: (id: string) => Promise<boolean>) => ({ odoo: o, admin: adminFalso(), usuarioId: "u1", puedeVerBodega: puede });
  const items = [{ articulo_id: ART, cantidad: 1 }];
  for (const puede of [acceso([]), undefined]) {
    await assertRejects(() => DEFINICIONES_CONDUCES["stock.disponible_bodega"].ejecutar(ctx(puede), { bodega_id: BODEGA, articulo_ids: [ART] }), PermisoError);
    await assertRejects(() => DEFINICIONES_CONDUCES["stock.disponible_productos"].ejecutar(ctx(puede), { bodega_id: BODEGA, product_ids: [7] }), PermisoError);
    await assertRejects(() => DEFINICIONES_CONDUCES["stock.validar_salida"].ejecutar(ctx(puede), { bodega_id: BODEGA, items }), PermisoError);
    await assertRejects(() => DEFINICIONES_CONDUCES["salidas.emitir"].ejecutar(ctx(puede), DEFINICIONES_CONDUCES["salidas.emitir"].normalizar({
      fecha: "2026-11-29", bodega_id: BODEGA, motivo: "uso_proyecto", items })), PermisoError);
  }
  assertEquals(llamadas, []);
});

// ── Por el handler: módulo, 403 sin_acceso_bodega y nombre de Odoo en la respuesta ──
import { type Deps, manejar } from "./handler.ts";
import { ACCIONES, type Accion } from "./acciones.ts";
import { CacheOdoo } from "../_shared/odoo-cache.ts";
import { LimitePorUsuario } from "../_shared/odoo-limite.ts";
import { CircuitoOdoo } from "../_shared/odoo-circuito.ts";
import { SemaforoOdoo } from "../_shared/odoo-semaforo.ts";

/** Cliente supabase mínimo: lo que lee adminDesdeCliente para un conduce. */
function supabaseFalso() {
  const filas: Record<string, Any> = {
    salidas_inventario: { id: SALIDA, bodega_id: BODEGA, destino_almacen_id: DESTINO },
    detalle_salidas: [{ articulo_id: ART, articulos: { odoo_product_id: 7 } }],
    bodegas: { id: BODEGA, nombre: "Bodega SGC (nombre viejo)", odoo_location_id: 11, odoo_warehouse_id: 3, codigo_odoo: "BA" },
    odoo_corte_bodega: { fuente_odoo: true },
    odoo_contingencias: [],
  };
  const from = (t: string) => {
    const q: Any = { select: () => q, eq: () => q, gt: () => q, limit: () => q, in: () => q, maybeSingle: () => Promise.resolve({ data: filas[t], error: null }),
      // deno-lint-ignore no-thenable
      then: (r: Any) => Promise.resolve({ data: filas[t], error: null }).then(r) };
    return q;
  };
  return { from, rpc: () => Promise.resolve({ data: null, error: null }) } as Any;
}

function deps(x: { modulos?: string[]; puede?: (id: string) => boolean } = {}): Deps {
  const d: Any = {
    autenticar: () => Promise.resolve({ usuario_id: "u1", es_admin: false, modulos: x.modulos ?? ["inventario"] }),
    odoo: () => odoo({ pickings: [picking(1, `SGC-TRAS-${SALIDA}-A`)], moves: [move(10, 1, 10, 10)] }).odoo,
    caches: Object.fromEntries(ACCIONES.map((a) => [a, new CacheOdoo(0)])) as Record<Accion, CacheOdoo>,
    limite: new LimitePorUsuario(), circuito: new CircuitoOdoo(100, 30_000), semaforo: new SemaforoOdoo(100),
    origenes: [], admin: () => supabaseFalso(),
    puedeVerBodega: (_auth: string, id: string) => Promise.resolve((x.puede ?? (() => true))(id)),
  };
  return d as Deps;
}
const pedir = (d: Deps) => manejar(new Request("https://x/odoo-api", { method: "POST", headers: { Authorization: "Bearer t" }, body: JSON.stringify({ accion: "conduces.odoo_detalle", params: { salida_id: SALIDA } }) }), d);

Deno.test("handler conduces.odoo_detalle: 200 con el nombre de Odoo y el picking A", async () => {
  const r = await pedir(deps());
  assertEquals(r.status, 200);
  const j = await r.json();
  assertEquals([j.data.almacen.nombre, j.data.picking_a.nombre, j.data.picking_b], ["Almacén Principal (Odoo)", "WH/INT/00001", null]);
});

Deno.test("handler conduces.odoo_detalle: sin módulo inventario -> 403; sin acceso a la bodega -> 403 sin_acceso_bodega", async () => {
  assertEquals((await pedir(deps({ modulos: ["compras"] }))).status, 403);
  const r = await pedir(deps({ puede: () => false }));
  assertEquals(r.status, 403);
  assertEquals((await r.json()).error_code, "sin_acceso_bodega");
});
