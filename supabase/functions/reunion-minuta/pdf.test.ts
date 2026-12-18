import { assert, assertEquals } from "jsr:@std/assert@1";
import { PDFDocument } from "npm:pdf-lib@1.17.1";
import { construirPdfMinuta, limpiarWinAnsi } from "./pdf.ts";

const base = { titulo: "Reunión de seguimiento — Torre Alpha", fecha: "18/12/2026", obra: "Torre Alpha", organizador: "Xaviel", participantes: ["Carlos", "Ana"],
  resumen: "Se completó el vaciado de la losa → falta el curado. 🙂", acuerdos: [{ texto: "Pedir cotización", responsable: "Xaviel", fecha: "2026-12-19" }, { texto: "Enviar reporte", responsable: null, fecha: null }],
  decisiones: ["No iniciar el encofrado"], riesgos: ["Retraso de varillas"], preguntasAbiertas: ["¿Alcanza el presupuesto?"], aprobadaPor: "Xaviel" };

Deno.test("limpiarWinAnsi quita emojis y flechas pero conserva tildes y ñ", () => {
  assertEquals(limpiarWinAnsi("año → útil 🙂"), "año -> útil ");
});
Deno.test("construirPdfMinuta produce un PDF válido", async () => {
  const pdf = await construirPdfMinuta(base);
  assert(pdf.length > 500);
  assertEquals((await PDFDocument.load(pdf)).getPageCount(), 1);
});
Deno.test("una minuta larga se pagina", async () => {
  const pdf = await construirPdfMinuta({ ...base, resumen: "palabra ".repeat(1500) });
  assert((await PDFDocument.load(pdf)).getPageCount() > 1);
});
