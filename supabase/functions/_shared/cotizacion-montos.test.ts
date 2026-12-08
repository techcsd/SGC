import { assertEquals } from "jsr:@std/assert@1";
import { verificarMontos } from "./cotizacion-montos.ts";

Deno.test("sin subtotal impreso: usa la suma de renglones y cuadra con itbis+total", () => {
  const r = verificarMontos({
    articulos: [
      { descripcion: "AP", cantidad: 3, precio: 20000 },
      { descripcion: "Gateway", cantidad: 1, precio: 41694.92 },
    ],
    itbis: 18305.09,
    total: 120000.01,
  });
  assertEquals(r.subtotal_calculado, 101694.92);
  assertEquals(r.cuadra, true);
});

Deno.test("montos que no cuadran se marcan", () => {
  const r = verificarMontos({ articulos: [{ cantidad: 1, precio: 100 }], subtotal: 100, itbis: 18, total: 200 });
  assertEquals(r.cuadra, false);
});

Deno.test("sin renglones ni totales: cuadra desconocido", () => {
  const r = verificarMontos({ articulos: [] });
  assertEquals(r.subtotal_calculado, null);
  assertEquals(r.cuadra, null);
});

Deno.test("cantidad ausente cuenta como 1", () => {
  const r = verificarMontos({ articulos: [{ precio: 50 }] });
  assertEquals(r.subtotal_calculado, 50);
});
