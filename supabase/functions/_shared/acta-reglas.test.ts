import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { construirPromptStt, maxTokensActa, normalizarAcuerdos, sinDuplicar, sistemaActa, textoTranscripcion, unirSegmentos } from "./acta-reglas.ts";

Deno.test("el prompt de dictado se recorta y prioriza participantes y obra", () => {
  const p = construirPromptStt({ participantes: ["Eduardo NG"], obra: "Torre Sol", extra: ["CRM"], glosario: ["Claude Enterprise", "crm"], otros: Array.from({ length: 200 }, (_, i) => `Persona ${i}`) });
  assert(p.length <= 600);
  assert(p.startsWith("Eduardo NG, Torre Sol, CRM, Claude Enterprise, Persona 0"));
});

Deno.test("el SYSTEM lleva el glosario y la regla de responsables", () => {
  const s = sistemaActa(["Claude"]);
  assertStringIncludes(s, "Claude");
  assertStringIncludes(s, "por_confirmar");
});

Deno.test("solo «lo_dijo» con id válido asigna responsable", () => {
  const ids = new Map([["u1", "Xaviel"]]);
  const r = normalizarAcuerdos([
    { texto: "a", responsable_id: "u1", responsable_estado: "lo_dijo" },
    { texto: "b", responsable_id: "u1", responsable_estado: "por_confirmar" },
    { texto: "c", responsable_id: "u1" },
    { texto: "d", responsable_id: "inventado", responsable_nombre: "Juan", responsable_estado: "lo_dijo" },
    { texto: "e", fecha: "mañana" },
    { texto: "" },
  ], ids);
  assertEquals(r.map((a) => [a.responsable_id, a.responsable_sugerido, a.responsable_estado]), [
    ["u1", null, "lo_dijo"], [null, "Xaviel", "por_confirmar"], [null, "Xaviel", "por_confirmar"], [null, "Juan", "lo_dijo"], [null, null, null],
  ]);
  assertEquals(r[4].fecha, null);
});

Deno.test("no se repite un acuerdo que ya tiene tarea", () => {
  assertEquals(sinDuplicar([{ texto: "Enviar el organigrama." }, { texto: "Otro" }], ["enviar el  Organigrama"]).map((a) => a.texto), ["Otro"]);
});

Deno.test("tokens según duración y nombres en la transcripción", () => {
  assertEquals(maxTokensActa(30 * 60), 12000);
  assertEquals(maxTokensActa(49 * 60), 16000);
  assertEquals(textoTranscripcion([{ segundo: 65, texto: "hola", hablante: "Voz A" }, { segundo: 70, texto: "adiós" }], { "Voz A": "Eduardo" }),
    "[01:05] Eduardo: hola\n\n[01:10] adiós");
});

Deno.test("otra grabación de la misma reunión se suma al acta; rehacer la misma la reemplaza", () => {
  const primera = unirSegmentos([], [{ segundo: 0, texto: "a" }], "g1", false);
  const dos = unirSegmentos(primera, [{ segundo: 0, texto: "b" }], "g2", false);
  assertEquals(dos.map((x) => [x.texto, x.segundo, x.grabacion]), [["a", 0, "g1"], ["b", 300, "g2"]]);
  assertEquals(unirSegmentos(dos, [{ segundo: 0, texto: "b2" }], "g2", true).map((x) => x.texto), ["a", "b2"]);
  // Acta anterior a esta versión (sin marca): una grabación nueva se suma; la que ya se procesó la reemplaza.
  assertEquals(unirSegmentos([{ segundo: 0, texto: "vieja" }], [{ segundo: 0, texto: "n" }], "g9", false).length, 2);
  assertEquals(unirSegmentos([{ segundo: 0, texto: "vieja" }], [{ segundo: 0, texto: "n" }], "g9", true).length, 1);
});
