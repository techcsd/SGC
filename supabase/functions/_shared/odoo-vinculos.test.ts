import { assertEquals } from "jsr:@std/assert@1";
import { enTandas, vinculosArchivados } from "./odoo-vinculos.ts";

Deno.test("vinculosArchivados: solo los enlazados a un producto archivado, ordenados por código", () => {
  const r = vinculosArchivados(
    [{ codigo: "CSD-04-008", nombre: "CABEZAL", odoo_product_id: 1500 }, { codigo: "ALM-001", nombre: "MARTILLO", odoo_product_id: 7 }, { codigo: "ALM-018", nombre: "LENTES", odoo_product_id: 1546 }],
    [{ id: 1546, name: "LENTES de SEGURIDAD " }, { id: 1500, name: "CABEZAL AJUSTABLE CSD" }],
  );
  assertEquals(r.map((x) => x.codigo), ["ALM-018", "CSD-04-008"]);
  assertEquals(r[0].odoo_nombre, "LENTES de SEGURIDAD");
});

Deno.test("vinculosArchivados: sin archivados → lista vacía", () => {
  assertEquals(vinculosArchivados([{ codigo: "A", nombre: "x", odoo_product_id: 1 }], []), []);
});

Deno.test("enTandas parte en bloques y tolera tamaño 0", () => {
  assertEquals(enTandas([1, 2, 3, 4, 5], 2), [[1, 2], [3, 4], [5]]);
  assertEquals(enTandas([1, 2], 0), [[1], [2]]);
  assertEquals(enTandas([], 3), []);
});
