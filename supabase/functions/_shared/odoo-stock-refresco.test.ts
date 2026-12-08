import { assertEquals } from "jsr:@std/assert@1";
import { esUbicacionCuarentena, sumarSinCuarentena } from "./odoo-stock-refresco.ts";

Deno.test("EG7: la cuarentena SGC no suma al stock real", () => {
  const nombres = new Map([[10, "WH/Stock"], [11, "WH/Stock/Pasillo A"], [12, "WH/Cuarentena SGC WH"]]);
  const r = sumarSinCuarentena([
    { locationId: 10, productId: 1, cantidad: 5 },
    { locationId: 11, productId: 1, cantidad: 2 },
    { locationId: 12, productId: 1, cantidad: 99 },
    { locationId: 10, productId: 2, cantidad: 0 },
  ], nombres);
  assertEquals(r, [{ odoo_product_id: 1, cantidad: 7 }, { odoo_product_id: 2, cantidad: 0 }]);
});

Deno.test("EG7: detecta cuarentena por nombre, sin confundir ubicaciones normales", () => {
  assertEquals(esUbicacionCuarentena("ADM911/Cuarentena SGC ADM11"), true);
  assertEquals(esUbicacionCuarentena("WH/Stock"), false);
  assertEquals(esUbicacionCuarentena(undefined), false);
});
