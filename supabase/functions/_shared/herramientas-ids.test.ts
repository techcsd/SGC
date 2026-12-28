import { assert, assertEquals } from "jsr:@std/assert@1";
import { TOOLS, validarIdsUuid } from "./herramientas.ts";

Deno.test("EM18: 'placeholder' como id se rechaza antes de llegar a la base", () => {
  const m = validarIdsUuid("proponer_decision_requisicion", { solicitud_id: "placeholder", decision: "aprobar" });
  assert(m && m.includes("solicitud_id"));
});
Deno.test("EM18: uuid real pasa; ids vacíos o no-id no se tocan", () => {
  assertEquals(validarIdsUuid("proponer_decision_requisicion", { solicitud_id: "0f8fad5b-d9cb-469f-a165-70867728950e" }), null);
  assertEquals(validarIdsUuid("x", { notas: "placeholder", bodega_id: "" }), null);
});
Deno.test("EM18: reportes aceptan código RP en `id`", () => {
  assertEquals(validarIdsUuid("detalle_reporte_soporte", { id: "RP-00061" }), null);
  assert(validarIdsUuid("proponer_cancelar_reunion", { id: "RP-00061" }) !== null);
});
Deno.test("EM18: las correcciones nuevas preparan borrador con «antes → después», nunca escriben directo", () => {
  for (const n of ["proponer_correccion_echada", "proponer_correccion_bitacora", "proponer_edicion_contrato_alquiler"]) {
    const t = TOOLS.find((x) => x.name === n);
    assert(t?.write?.previa, n);
    assert(!t.escrituraDirecta, n);
    const p = { id: "x", cambios: { notas: "y" } };
    assertEquals(t.write.previa.map(p).p_aplicar, false);
    assertEquals(t.write.execMap(p, {} as never).p_aplicar, true);
  }
});
