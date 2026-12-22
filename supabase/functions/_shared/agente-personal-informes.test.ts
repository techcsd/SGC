import { assert, assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { mdAHtml, mdDia, mdEquipo, mdManana, mdSemana, resumenCorto, sinNovedadDia, sinNovedadManana, tituloInforme, type DatosInforme } from "./agente-personal-informes.ts";
import { rdAUtc } from "./agente-personal-reglas.ts";

const hora = (h: string) => rdAUtc("2026-12-18", h).toISOString();
const base: DatosInforme = {
  nombre: "Rafael Pérez", ahora: rdAUtc("2026-12-18", "07:00"),
  agendaHoy: [], agendaManana: [], entregasDeHoy: [], entregadasHoy: [], pendientes: [], entregasManana: [],
  recordatoriosHoy: [], recordatoriosManana: [], borradoresPorAprobar: 0,
  preguntas: { recibidas: 0, abiertas: 0, respondidas: 0, hechas: 0 },
};

Deno.test("mañana: agenda, entregables del día, recordatorios y borradores", () => {
  const md = mdManana({
    ...base,
    agendaHoy: [{ titulo: "Reunión de obra", inicio: hora("09:00"), lugar: "Oficina" }],
    entregasDeHoy: [{ nombre: "Bitácora diaria", estado: "pendiente", vence_at: hora("17:00") }],
    recordatoriosHoy: [{ texto: "Llamar al proveedor", cuando: hora("10:30") }],
    borradoresPorAprobar: 2,
  });
  assertStringIncludes(md, "Buenos días, Rafael");
  assertStringIncludes(md, "9:00 a. m. · Reunión de obra (Oficina)");
  assertStringIncludes(md, "Bitácora diaria — vence 5:00 p. m.");
  assertStringIncludes(md, "10:30 a. m. · Llamar al proveedor");
  assertStringIncludes(md, "2 borradores");
});
Deno.test("mañana: sin calendario (null) omite la sección de agenda", () => {
  const md = mdManana({ ...base, agendaHoy: null });
  assert(!md.includes("Tu agenda"));
  assertStringIncludes(md, "Nada vence hoy.");
});
Deno.test("día: entregó / falta / mañana / preguntas", () => {
  const md = mdDia({
    ...base,
    entregadasHoy: [{ nombre: "Bitácora diaria", estado: "entregado", vence_at: hora("17:00"), entregado_at: hora("16:40") }],
    pendientes: [{ nombre: "Requisición semanal", estado: "atrasado", vence_at: hora("12:00") }],
    entregasManana: [{ nombre: "Bitácora diaria", estado: "pendiente", vence_at: hora("17:00") }],
    preguntas: { recibidas: 2, abiertas: 1, respondidas: 1, hechas: 0 },
  });
  assertStringIncludes(md, "Bitácora diaria — 4:40 p. m.");
  assertStringIncludes(md, "Requisición semanal — vence (atrasado) 12:00 p. m.");
  assertStringIncludes(md, "Hoy te hicieron 2 preguntas: 1 respondida y 1 abierta.");
});
Deno.test("semana y equipo", () => {
  const s = mdSemana({ ...base, semana: { entregadas: 5, atrasadas: 1, pendientes: 2, hechosPorTipo: { bitacora_dia: 5 }, preguntasResueltas: 3 } });
  assertStringIncludes(s, "Entregas cumplidas: 5");
  assertStringIncludes(s, "Bitácoras: 5");
  const e = mdEquipo("Ana", [
    { nombre: "Luis", roles: "Capataz", entregadas_semana: 4, pendientes: 1, atrasadas: 0, preguntas_sin_respuesta: 0 },
    { nombre: "Eva", roles: "Ingeniero", entregadas_semana: 2, pendientes: 1, atrasadas: 2, preguntas_sin_respuesta: 1 },
  ]);
  assert(!e.includes("Luis"), "quien no tiene novedades no se lista (solo se cuenta)");
  assertStringIncludes(e, "Eva: 2 entregas atrasadas y 1 pregunta sin responder");
  assertStringIncludes(e, "1 persona sin novedades");
  assert(!e.includes("|"), "sin tabla en texto crudo (EM13)");
  assertStringIncludes(mdEquipo("Ana", []), "Nadie de tu equipo");
});
Deno.test("título, resumen corto y html", () => {
  assertEquals(tituloInforme("dia", "2026-12-18"), "Tu resumen del día · 18/12");
  assertEquals(tituloInforme("semana", "2026-12-18"), "Tu semana · 18/12/2026");
  assertStringIncludes(resumenCorto("## T\n\nHola Rafael\n- uno\n- dos"), "Hola Rafael");
  const h = mdAHtml("## T\n\n- a <b>\n\n| x | y |\n|---|---|\n| 1 | 2 |");
  assertStringIncludes(h, "<li>a &lt;b&gt;</li>");
  assertStringIncludes(h, "<td>1</td>");
});

Deno.test("EM13d: sin nada que decir no se manda; con un ticket sí", () => {
  assert(sinNovedadManana(base));
  assert(sinNovedadDia(base));
  assert(!sinNovedadManana({ ...base, extras: [{ titulo: "Tickets de Soporte abiertos", lineas: ["RP-00061 · Error"] }] }));
  const md = mdManana({ ...base, extras: [{ titulo: "Tickets de Soporte abiertos", lineas: ["RP-00061 · Error"] }] });
  assertStringIncludes(md, "### Tickets de Soporte abiertos");
  assertStringIncludes(md, "RP-00061 · Error");
});
