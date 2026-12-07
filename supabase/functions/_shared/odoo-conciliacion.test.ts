import { assertEquals } from "jsr:@std/assert@1";
import { avanzarMarca, claveDiscrepancia, conciliarSaldos, conciliarSalidas, contarPorTipo, fueraDeCanal, type PickingOdoo, type SalidaConciliable } from "./odoo-conciliacion.ts";

const salida = (o: Partial<SalidaConciliable> = {}): SalidaConciliable => ({
  id: "s1", estado: "despachado", esPrueba: false, despachadaEn: "2026-11-10T00:00:00Z",
  lineas: [{ odooProductId: 7, cantidad: 10, cantidadRecibida: null }], ...o,
});
const pick = (origin: string, o: Partial<PickingOdoo> = {}): PickingOdoo => ({ id: Math.floor(Math.random() * 1e6), origin, state: "done", writeDate: "2026-11-10", writeUid: 1, moves: [{ productId: 7, cantidad: 10 }], ...o });
const tipos = (d: Array<{ tipo: string }>) => d.map((x) => x.tipo);
const ahora = new Date("2026-11-11T00:00:00Z");

Deno.test("salida despachada con A validado y cantidades iguales: sin discrepancias", () => {
  assertEquals(conciliarSalidas([salida()], [pick("SGC-TRAS-s1-A")], ahora), []);
});
Deno.test("sin A, A sin validar y cantidades distintas se reportan", () => {
  assertEquals(tipos(conciliarSalidas([salida()], [], ahora)), ["sin_picking_a"]);
  assertEquals(tipos(conciliarSalidas([salida()], [pick("SGC-TRAS-s1-A", { state: "assigned" })], ahora)), ["picking_a_no_validado"]);
  assertEquals(tipos(conciliarSalidas([salida()], [pick("SGC-TRAS-s1-A", { moves: [{ productId: 7, cantidad: 9 }] })], ahora)), ["cantidad_distinta"]);
});
Deno.test("entregada: exige B con lo recibido (NULL = enviado)", () => {
  const s = salida({ estado: "entregado" });
  assertEquals(tipos(conciliarSalidas([s], [pick("SGC-TRAS-s1-A")], ahora)), ["sin_picking_b"]);
  assertEquals(conciliarSalidas([s], [pick("SGC-TRAS-s1-A"), pick("SGC-TRAS-s1-B")], ahora), []);
  const inc = salida({ estado: "entregado_incompleto", lineas: [{ odooProductId: 7, cantidad: 10, cantidadRecibida: 6 }] });
  assertEquals(conciliarSalidas([inc], [pick("SGC-TRAS-s1-A"), pick("SGC-TRAS-s1-B", { moves: [{ productId: 7, cantidad: 6 }] })], ahora), []);
});
Deno.test("transito vencido a las 72 h; antes no", () => {
  const A = pick("SGC-TRAS-s1-A");
  assertEquals(tipos(conciliarSalidas([salida({ despachadaEn: "2026-11-07T00:00:00Z" })], [A], ahora)), ["transito_vencido"]);
  assertEquals(conciliarSalidas([salida({ despachadaEn: "2026-11-09T12:00:00Z" })], [A], ahora), []);
});
Deno.test("picking huerfano (sin salida) y devolucion -D1 de una salida conocida", () => {
  assertEquals(tipos(conciliarSalidas([], [pick("SGC-TRAS-x-A")], ahora)), ["picking_huerfano"]);
  assertEquals(conciliarSalidas([salida({ estado: "entregado" })], [pick("SGC-TRAS-s1-A"), pick("SGC-TRAS-s1-B"), pick("SGC-TRAS-s1-A-D1")], ahora), []);
});
Deno.test("anuladas y de prueba se ignoran", () => {
  assertEquals(conciliarSalidas([salida({ estado: "anulado" }), salida({ id: "s2", esPrueba: true })], [], ahora), []);
});
Deno.test("fuera de canal: picking SGC tocado por otro usuario y movimiento validado sin origen SGC", () => {
  const d = fueraDeCanal([pick("SGC-TRAS-s1-A", { writeUid: 99 }), pick("SGC-TRAS-s2-A", { writeUid: 1 }), pick("WH/INT/55")], 1);
  assertEquals(d.length, 2);
});
Deno.test("un picking cancelado sin salida no cuenta como huerfano", () => {
  assertEquals(conciliarSalidas([], [pick("SGC-TRAS-x-A", { state: "cancel" })], ahora), []);
});

Deno.test("el umbral de transito es parametrizable", () => {
  const A = pick("SGC-TRAS-s1-A");
  const s = salida({ despachadaEn: "2026-11-09T12:00:00Z" }); // 36 h
  assertEquals(conciliarSalidas([s], [A], ahora, 24).map((d) => d.tipo), ["transito_vencido"]);
  assertEquals(conciliarSalidas([s], [A], ahora, 72), []);
});
Deno.test("saldo SGC vs quant por ubicacion y producto", () => {
  const sgc = [{ bodegaId: "b1", bodega: "Central", locationId: 8, articuloId: "a1", productId: 7, cantidad: 10 }, { bodegaId: "b1", bodega: "Central", locationId: 8, articuloId: "a2", productId: 9, cantidad: 0 }];
  assertEquals(conciliarSaldos(sgc, [{ locationId: 8, productId: 7, cantidad: 10 }]), []); // a2: 0 vs ausente = 0
  const d = conciliarSaldos(sgc, [{ locationId: 8, productId: 7, cantidad: 9 }]);
  assertEquals(d.map((x) => x.tipo), ["saldo_distinto"]);
  assertEquals(d[0].clave, "b1:a1");
});
Deno.test("claves estables, conteo y marca de agua", () => {
  assertEquals(claveDiscrepancia({ tipo: "sin_picking_b", salidaId: "s1", detalle: "x" }), "sin_picking_b|s1|");
  assertEquals(claveDiscrepancia({ tipo: "saldo_distinto", clave: "b1:a1", detalle: "x" }), "saldo_distinto||" + "|b1:a1");
  assertEquals(contarPorTipo([{ tipo: "sin_picking_a", detalle: "" }, { tipo: "sin_picking_a", detalle: "" }, { tipo: "fuera_de_canal", detalle: "" }]), { sin_picking_a: 2, fuera_de_canal: 1 });
  assertEquals(avanzarMarca([pick("SGC-TRAS-a-A", { writeDate: "2026-11-10 10:00:00" }), pick("SGC-TRAS-b-A", { writeDate: "2026-11-11 09:00:00" })], null), "2026-11-11 09:00:00");
  assertEquals(avanzarMarca([], "2026-11-01 00:00:00"), "2026-11-01 00:00:00");
});
Deno.test("pickings de prueba de contrato (SGC-TRAS-TEST-*) no cuentan como huerfanos", () => {
  assertEquals(conciliarSalidas([], [pick("SGC-TRAS-TEST-abc-A")], ahora), []);
});
Deno.test("W3: pickings de una salida anulada/de prueba (A, devolucion -D1, complemento -C, faltante -F) NO son huerfanos; los de una salida desconocida si", () => {
  const uuid = "0ce4f1a2-0b1c-4d3e-8f50-123456789abc";
  const salidas = [salida({ id: uuid, estado: "anulado" })];
  const picks = [pick(`SGC-TRAS-${uuid}-A`), pick(`SGC-TRAS-${uuid}-A-D1`), pick(`SGC-TRAS-${uuid}-A-Cab12`), pick(`SGC-TRAS-${uuid}-B-Cab12-D1`), pick(`SGC-TRAS-${uuid}-F7`)];
  assertEquals(conciliarSalidas(salidas, picks, ahora), []);
  assertEquals(tipos(conciliarSalidas(salidas, [pick("SGC-TRAS-9999f1a2-0b1c-4d3e-8f50-123456789abc-A-D1")], ahora)), ["picking_huerfano"]);
  const prueba = [salida({ id: uuid, esPrueba: true })];
  assertEquals(conciliarSalidas(prueba, picks.slice(0, 2), ahora), []);
});

Deno.test("fuera de canal ignora pickings de prueba y cancelados", () => {
  assertEquals(fueraDeCanal([pick("SGC-TRAS-prueba-d08-x", { writeUid: 99, state: "cancel" }), pick("SGC-TRAS-TEST-1-A", { writeUid: 99 }), pick("WH/INT/9", { state: "cancel" })], 1), []);
});

Deno.test("EB-10: agregarPorProducto suma las ubicaciones hijas por producto (stock global del almacen)", async () => {
  const { agregarPorProducto } = await import("./odoo-conciliacion.ts");
  const r = agregarPorProducto([
    { locationId: 8, productId: 743, cantidad: 5 }, { locationId: 90, productId: 743, cantidad: 20 },
    { locationId: 91, productId: 743, cantidad: 1 }, { locationId: 90, productId: 12, cantidad: 3 },
  ]);
  const por = Object.fromEntries(r.map((x) => [x.productId, x.cantidad]));
  if (por[743] !== 26 || por[12] !== 3 || r.length !== 2) throw new Error(`agregado incorrecto: ${JSON.stringify(por)}`);
});

Deno.test("EB-10: leerQuantsArbol pide child_of (no igualdad) y leerArbolUbicaciones solo internas activas", async () => {
  const { leerQuantsArbol, leerArbolUbicaciones } = await import("./odoo-conciliacion.ts");
  const llamadas: unknown[][] = [];
  const c = { call: (modelo: string, metodo: string, args: unknown[]) => { llamadas.push([modelo, metodo, JSON.stringify(args)]);
    return Promise.resolve(metodo === "read_group" ? [{ location_id: [90, "x"], product_id: [743, "p"], quantity: 20 }] : [{ id: 8, name: "A", complete_name: "WH/A", location_id: [7, "WH"] }, { id: 90, name: "M", complete_name: "WH/A/M", location_id: [8, "WH/A"] }]); } };
  // deno-lint-ignore no-explicit-any
  const q = await leerQuantsArbol(c as any, 8);
  if (q.length !== 1 || q[0].locationId !== 90) throw new Error("quants arbol");
  if (!String(llamadas[0][2]).includes("child_of")) throw new Error("debe usar child_of");
  // deno-lint-ignore no-explicit-any
  const u = await leerArbolUbicaciones(c as any, 8);
  if (u[0].padre_odoo_location_id !== null || u[1].padre_odoo_location_id !== 8) throw new Error("padres: " + JSON.stringify(u));
});

Deno.test("EG8: A cancelado en un conduce activo es «picking_a_cancelado», no «no validado»", () => {
  assertEquals(tipos(conciliarSalidas([salida()], [pick("SGC-TRAS-s1-A", { state: "cancel" })], ahora)), ["picking_a_cancelado"]);
});

Deno.test("EG8: conduce anulado con A cancelado no genera hallazgo", () => {
  assertEquals(tipos(conciliarSalidas([salida({ estado: "anulado" })], [pick("SGC-TRAS-s1-A", { state: "cancel" })], ahora)), []);
});
