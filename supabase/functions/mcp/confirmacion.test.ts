import { assert, assertEquals } from "jsr:@std/assert@1";
import { pedirConfirmacion, textoCambios } from "./confirmacion.ts";

Deno.test("EM18: sin elicitation se mantiene el enlace", () => {
  assertEquals(pedirConfirmacion(undefined, undefined, undefined), "enlace");
  assertEquals(pedirConfirmacion({}, { confirmar: {} }, { confirmar: true }), "enlace");
});
Deno.test("EM18: con elicitation pregunta primero y solo aplica con un sí explícito", () => {
  const cap = { elicitation: {} };
  assertEquals(pedirConfirmacion(cap, undefined, undefined), "preguntar");
  assertEquals(pedirConfirmacion(cap, { confirmar: {} }, undefined), "enlace"); // rechazó o canceló
  assertEquals(pedirConfirmacion(cap, { confirmar: {} }, { confirmar: false }), "enlace");
  assertEquals(pedirConfirmacion(cap, { confirmar: {} }, { confirmar: true }), "aplicar");
});
Deno.test("EM18: el mensaje muestra antes → después", () => {
  assert(textoCambios({ notas: null }, { notas: "x" }).includes("notas: — → x"));
});
