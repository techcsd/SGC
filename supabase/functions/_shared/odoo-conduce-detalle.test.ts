import { assertEquals } from "jsr:@std/assert@1";
import { leerPickingConduce } from "./odoo-conduce-detalle.ts";
import type { LlamadorOdoo } from "./odoo-traslados.ts";

// deno-lint-ignore no-explicit-any
type Any = any;
const S = "11111111-2222-3333-4444-555555555555";
const OTRO = "99999999-2222-3333-4444-555555555555";

interface P { id: number; name: string; state: string; origin: string; move_ids: number[] }
interface M { id: number; picking_id: [number, string]; product_id: [number, string]; product_uom_qty: number; quantity: number; state: string }

function odoo(pickings: P[], moves: M[]) {
  const llamadas: string[] = [];
  const c: LlamadorOdoo = {
    // deno-lint-ignore require-await
    async call(model, method, args = []) {
      llamadas.push(`${model}.${method}`);
      const dom = args[0] as Any[];
      if (model === "stock.picking") {
        const like = String(dom.find((d: Any) => d[0] === "origin")[2]).replace("%", "");
        return pickings.filter((p) => p.origin.startsWith(like) && p.state !== "cancel");
      }
      const ids = dom.find((d: Any) => d[0] === "id")[2] as number[];
      return moves.filter((m) => ids.includes(m.id) && m.state !== "cancel");
    },
  };
  return { c, llamadas };
}
const mv = (id: number, pk: number, prod: number, pedido: number, hecho: number, state = "done"): M =>
  ({ id, picking_id: [pk, "x"], product_id: [prod, "p"], product_uom_qty: pedido, quantity: hecho, state });

Deno.test("sin picking en Odoo -> null (aún no se publicó)", async () => {
  assertEquals(await leerPickingConduce(odoo([], []).c, S, "A"), null);
});

Deno.test("A validado: nombre, estado y cantidades hechas por producto", async () => {
  const { c } = odoo([{ id: 1, name: "WH/INT/00001", state: "done", origin: `SGC-TRAS-${S}-A`, move_ids: [10, 11] }], [mv(10, 1, 7, 10, 10), mv(11, 1, 9, 4, 4)]);
  const r = await leerPickingConduce(c, S, "A");
  assertEquals([r?.nombre, r?.estado, r?.con_devolucion], ["WH/INT/00001", "done", false]);
  assertEquals(r?.lineas, [{ producto_odoo_id: 7, pedido: 10, hecho: 10 }, { producto_odoo_id: 9, pedido: 4, hecho: 4 }]);
});

Deno.test("picking sin validar: pedido sí, hecho 0 (quantity es solo reserva)", async () => {
  const { c } = odoo([{ id: 1, name: "P/1", state: "assigned", origin: `SGC-TRAS-${S}-A`, move_ids: [10] }], [mv(10, 1, 7, 10, 10, "assigned")]);
  assertEquals((await leerPickingConduce(c, S, "A"))?.lineas, [{ producto_odoo_id: 7, pedido: 10, hecho: 0 }]);
});

Deno.test("complemento -C suma; devolución -D no suma pero se avisa; cancelados se ignoran", async () => {
  const { c } = odoo([
    { id: 1, name: "P/1", state: "done", origin: `SGC-TRAS-${S}-A`, move_ids: [10] },
    { id: 2, name: "P/2", state: "done", origin: `SGC-TRAS-${S}-A-Cabc`, move_ids: [20] },
    { id: 3, name: "P/3", state: "done", origin: `SGC-TRAS-${S}-A-D1`, move_ids: [30] },
    { id: 4, name: "P/4", state: "cancel", origin: `SGC-TRAS-${S}-A`, move_ids: [40] },
  ], [mv(10, 1, 7, 10, 10), mv(20, 2, 7, 2, 2), mv(30, 3, 7, 12, 12), mv(40, 4, 7, 99, 0, "cancel")]);
  const r = await leerPickingConduce(c, S, "A");
  assertEquals([r?.picking_id, r?.con_devolucion, r?.lineas], [1, true, [{ producto_odoo_id: 7, pedido: 12, hecho: 12 }]]);
});

Deno.test("solo se leen pickings de ESTE conduce y de ESTE paso (nunca otro conduce ni B al pedir A)", async () => {
  const { c } = odoo([
    { id: 1, name: "P/1", state: "done", origin: `SGC-TRAS-${OTRO}-A`, move_ids: [10] },
    { id: 2, name: "P/2", state: "done", origin: `SGC-TRAS-${S}-B`, move_ids: [20] },
  ], [mv(10, 1, 7, 10, 10), mv(20, 2, 7, 5, 5)]);
  assertEquals(await leerPickingConduce(c, S, "A"), null);
  assertEquals((await leerPickingConduce(c, S, "B"))?.picking_id, 2);
});

Deno.test("sin movimientos no consulta stock.move", async () => {
  const { c, llamadas } = odoo([{ id: 1, name: "P/1", state: "draft", origin: `SGC-TRAS-${S}-A`, move_ids: [] }], []);
  assertEquals((await leerPickingConduce(c, S, "A"))?.lineas, []);
  assertEquals(llamadas, ["stock.picking.search_read"]);
});
