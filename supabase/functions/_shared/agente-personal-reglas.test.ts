import { assert, assertEquals } from "jsr:@std/assert@1";
import {
  decidirEntrega, decidirInsistencia, desdeDePregunta, enSilencio, esCritico, horaElegida, nombreEnPregunta, NO_PERMISO,
  parsearRecordatorio, partesRD, puedeUsarIA, rdAUtc, reporteDebido, reportesDePlantillas, respuestaDesdeHechos,
  siguienteRepeticion, sumarHorasLaborables, tiposDePregunta, REPORTES_DEFECTO,
} from "./agente-personal-reglas.ts";

// RD = UTC-4. Helper: instante a partir de hora RD.
const rd = (fecha: string, hora: string) => rdAUtc(fecha, hora);
// 2026-12-18 es viernes; 2026-12-19 sábado; 2026-12-20 domingo; 2026-12-21 lunes.

Deno.test("partesRD: viernes 18-dic 07:00 RD", () => {
  const p = partesRD(rd("2026-12-18", "07:00"));
  assertEquals([p.fecha, p.hh, p.mm, p.isodow], ["2026-12-18", 7, 0, 5]);
});

Deno.test("silencio: 19:00–06:30 por defecto, cruza medianoche", () => {
  assertEquals(enSilencio(rd("2026-12-18", "18:59"), null), false);
  assertEquals(enSilencio(rd("2026-12-18", "19:00"), null), true);
  assertEquals(enSilencio(rd("2026-12-18", "23:30"), null), true);
  assertEquals(enSilencio(rd("2026-12-19", "06:29"), null), true);
  assertEquals(enSilencio(rd("2026-12-19", "06:30"), null), false);
});
Deno.test("silencio: domingo completo salvo que se desactive", () => {
  assertEquals(enSilencio(rd("2026-12-20", "12:00"), { domingo: true }), true);
  assertEquals(enSilencio(rd("2026-12-20", "12:00"), null), true);
  assertEquals(enSilencio(rd("2026-12-20", "12:00"), { domingo: false }), false);
});
Deno.test("silencio: ventana propia de la persona (21:00–07:00)", () => {
  const s = { desde: "21:00", hasta: "07:00", domingo: false };
  assertEquals(enSilencio(rd("2026-12-18", "20:00"), s), false);
  assertEquals(enSilencio(rd("2026-12-18", "21:30"), s), true);
  assertEquals(enSilencio(rd("2026-12-19", "06:59"), s), true);
  assertEquals(enSilencio(rd("2026-12-19", "07:00"), s), false);
});
Deno.test("crítico: vence en <1 h o urgente; vencido o lejano no", () => {
  const ahora = rd("2026-12-18", "20:00");
  assertEquals(esCritico(ahora, { vence_at: rd("2026-12-18", "20:45").toISOString() }), true);
  assertEquals(esCritico(ahora, { vence_at: rd("2026-12-18", "21:00").toISOString() }), false);
  assertEquals(esCritico(ahora, { vence_at: rd("2026-12-18", "19:00").toISOString() }), false);
  assertEquals(esCritico(ahora, { urgente: true }), true);
  assertEquals(esCritico(ahora, {}), false);
});
Deno.test("decidirEntrega: en silencio difiere salvo crítico", () => {
  const ahora = rd("2026-12-18", "22:00");
  assertEquals(decidirEntrega(ahora, null, {}), "diferir");
  assertEquals(decidirEntrega(ahora, null, { urgente: true }), "enviar");
  assertEquals(decidirEntrega(ahora, null, { vence_at: rd("2026-12-18", "22:30").toISOString() }), "enviar");
  assertEquals(decidirEntrega(rd("2026-12-18", "10:00"), null, {}), "enviar");
});

Deno.test("horas laborables: +4 h dentro del horario", () => {
  const r = sumarHorasLaborables(rd("2026-12-18", "09:00"), 4);
  assertEquals(partesRD(r).fecha + " " + partesRD(r).hh, "2026-12-18 13");
});
Deno.test("horas laborables: se corta a las 18:00 y sigue al día siguiente a las 08:00", () => {
  const r = sumarHorasLaborables(rd("2026-12-18", "16:00"), 4); // 2 h hoy + 2 h sábado
  assertEquals([partesRD(r).fecha, partesRD(r).hh], ["2026-12-19", 10]);
});
Deno.test("horas laborables: sábado tarde salta el domingo → lunes 08:00 + resto", () => {
  const r = sumarHorasLaborables(rd("2026-12-19", "17:00"), 4); // 1 h sáb + 3 h lunes
  assertEquals([partesRD(r).fecha, partesRD(r).hh], ["2026-12-21", 11]);
});
Deno.test("horas laborables: fuera de horario (23:00 / antes de 08:00 / domingo) arranca en el siguiente 08:00", () => {
  assertEquals(partesRD(sumarHorasLaborables(rd("2026-12-18", "23:00"), 4)).fecha + "T" + partesRD(sumarHorasLaborables(rd("2026-12-18", "23:00"), 4)).hh, "2026-12-19T12");
  assertEquals(partesRD(sumarHorasLaborables(rd("2026-12-18", "05:00"), 4)).hh, 12);
  const dom = sumarHorasLaborables(rd("2026-12-20", "10:00"), 4);
  assertEquals([partesRD(dom).fecha, partesRD(dom).hh], ["2026-12-21", 12]);
});

Deno.test("insistencia: 3 preguntas y luego vence; antes de la hora espera", () => {
  const ahora = rd("2026-12-18", "10:00");
  const pasado = rd("2026-12-18", "09:00").toISOString(), futuro = rd("2026-12-18", "13:00").toISOString();
  assertEquals(decidirInsistencia({ intentos: 0, proximo_intento: pasado }, ahora), "preguntar");
  assertEquals(decidirInsistencia({ intentos: 2, proximo_intento: pasado }, ahora), "preguntar");
  assertEquals(decidirInsistencia({ intentos: 3, proximo_intento: pasado }, ahora), "vencer");
  assertEquals(decidirInsistencia({ intentos: 1, proximo_intento: futuro }, ahora), "esperar");
  assertEquals(decidirInsistencia({ intentos: 0, proximo_intento: null }, ahora), "preguntar");
});

Deno.test("tope diario y consentimiento de IA", () => {
  assertEquals(puedeUsarIA({ consentimiento: true, gastoHoyUsd: 0.1, topeUsd: 0.5 }), { ok: true, motivo: null });
  assertEquals(puedeUsarIA({ consentimiento: true, gastoHoyUsd: 0.5, topeUsd: 0.5 }).motivo, "tope_diario");
  assertEquals(puedeUsarIA({ consentimiento: true, gastoHoyUsd: 0, topeUsd: 0 }).motivo, "tope_diario");
  assertEquals(puedeUsarIA({ consentimiento: false, gastoHoyUsd: 0, topeUsd: 0.5 }).motivo, "sin_consentimiento");
});

Deno.test("reportes: ventana [hora, hora+2h) y días", () => {
  const manana = REPORTES_DEFECTO[0], dia = REPORTES_DEFECTO[1], semana = REPORTES_DEFECTO[2];
  assertEquals(reporteDebido(rd("2026-12-18", "06:59"), manana), null);
  assertEquals(reporteDebido(rd("2026-12-18", "07:00"), manana), "2026-12-18");
  assertEquals(reporteDebido(rd("2026-12-18", "08:59"), manana), "2026-12-18");
  assertEquals(reporteDebido(rd("2026-12-18", "09:00"), manana), null);
  assertEquals(reporteDebido(rd("2026-12-19", "07:30"), manana), "2026-12-19"); // sábado sí
  assertEquals(reporteDebido(rd("2026-12-20", "07:30"), manana), null); // domingo no
  assertEquals(reporteDebido(rd("2026-12-19", "18:30"), dia), null); // el del día es lun–vie
  assertEquals(reporteDebido(rd("2026-12-18", "18:30"), dia), "2026-12-18");
  assertEquals(reporteDebido(rd("2026-12-18", "16:00"), semana), "2026-12-18"); // viernes
  assertEquals(reporteDebido(rd("2026-12-17", "16:00"), semana), null);
});
Deno.test("reportes: la persona cambia la hora solo si la plantilla lo permite", () => {
  const manana = REPORTES_DEFECTO[0];
  assertEquals(reporteDebido(rd("2026-12-18", "06:00"), manana, { horaPersona: "06:00", puedeCambiarHora: true }), "2026-12-18");
  assertEquals(reporteDebido(rd("2026-12-18", "06:00"), manana, { horaPersona: "06:00", puedeCambiarHora: false }), null);
  assertEquals(horaElegida("06:00", "manana"), "06:00");
  assertEquals(horaElegida("06:00", "dia"), null);
  assertEquals(horaElegida({ dia: "17:30" }, "dia"), "17:30");
});
Deno.test("reportes: unión de plantillas, sin plantilla = por defecto, equipo del lunes", () => {
  assertEquals(reportesDePlantillas([]).length, 3);
  const r = reportesDePlantillas([{ reportes: [...REPORTES_DEFECTO, { tipo: "equipo", hora: "08:00", dias: [1] }] }, { reportes: REPORTES_DEFECTO }]);
  assertEquals(r.map((x) => x.tipo), ["manana", "dia", "semana", "equipo"]);
  assertEquals(reporteDebido(rd("2026-12-21", "08:10"), r[3]), "2026-12-21");
  assertEquals(reporteDebido(rd("2026-12-22", "08:10"), r[3]), null);
});

Deno.test("repetición diaria: conserva la hora RD y salta a la próxima futura", () => {
  const cuando = rd("2026-12-18", "08:00");
  const n = siguienteRepeticion(cuando, { tipo: "diaria" }, rd("2026-12-18", "08:05"))!;
  assertEquals([partesRD(n).fecha, partesRD(n).hh], ["2026-12-19", 8]);
  // si el motor estuvo apagado 3 días: no reenvía las perdidas, sigue la futura
  const n2 = siguienteRepeticion(cuando, { tipo: "diaria" }, rd("2026-12-21", "09:00"))!;
  assertEquals(partesRD(n2).fecha, "2026-12-22");
});
Deno.test("repetición semanal y por días", () => {
  const cuando = rd("2026-12-18", "09:30"); // viernes
  assertEquals(partesRD(siguienteRepeticion(cuando, { tipo: "semanal" }, rd("2026-12-18", "09:31"))!).fecha, "2026-12-25");
  const d = siguienteRepeticion(cuando, { tipo: "dias", dias: [1, 3] }, rd("2026-12-18", "09:31"))!;
  assertEquals([partesRD(d).fecha, partesRD(d).isodow, partesRD(d).hh, partesRD(d).mm], ["2026-12-21", 1, 9, 30]);
  assertEquals(siguienteRepeticion(cuando, null, rd("2026-12-18", "10:00")), null);
  assertEquals(siguienteRepeticion(cuando, { tipo: "dias", dias: [] }, rd("2026-12-18", "10:00")), null);
});

Deno.test("parser: mañana a las 8 …", () => {
  const ahora = rd("2026-12-18", "15:00");
  const p = parsearRecordatorio("Recuérdame mañana a las 8 llamar al proveedor", ahora)!;
  assertEquals([partesRD(p.cuando).fecha, partesRD(p.cuando).hh], ["2026-12-19", 8]);
  assertEquals(p.texto, "llamar al proveedor");
  assertEquals(p.repetir, null);
});
Deno.test("parser: en 2 horas / en 30 minutos", () => {
  const ahora = rd("2026-12-18", "15:00");
  const p = parsearRecordatorio("avísame en 2 horas que revise el concreto", ahora)!;
  assertEquals(p.cuando.getTime() - ahora.getTime(), 2 * 3_600_000);
  assertEquals(p.texto, "revise el concreto");
  const q = parsearRecordatorio("avisame en 30 minutos de la reunion", ahora)!;
  assertEquals(q.cuando.getTime() - ahora.getTime(), 30 * 60_000);
  assertEquals(q.texto, "la reunion");
});
Deno.test("parser: el lunes a las 9 am", () => {
  const ahora = rd("2026-12-18", "15:00"); // viernes
  const p = parsearRecordatorio("acuérdame el lunes a las 9 am de enviar el informe", ahora)!;
  assertEquals([partesRD(p.cuando).fecha, partesRD(p.cuando).hh, partesRD(p.cuando).isodow], ["2026-12-21", 9, 1]);
  assertEquals(p.texto, "enviar el informe");
});
Deno.test("parser: «el viernes» dicho viernes ya pasada la hora → próxima semana", () => {
  const ahora = rd("2026-12-18", "15:00");
  const p = parsearRecordatorio("recuérdame el viernes a las 8 am revisar", ahora)!;
  assertEquals(partesRD(p.cuando).fecha, "2026-12-25");
});
Deno.test("parser: pm explícito, tarde, y 1–6 sin marca = tarde", () => {
  const ahora = rd("2026-12-18", "08:00");
  assertEquals(partesRD(parsearRecordatorio("recuérdame hoy a las 4 pm x", ahora)!.cuando).hh, 16);
  assertEquals(partesRD(parsearRecordatorio("recuérdame hoy a las 5 de la tarde x", ahora)!.cuando).hh, 17);
  assertEquals(partesRD(parsearRecordatorio("recuérdame hoy a las 3 x", ahora)!.cuando).hh, 15);
  assertEquals(partesRD(parsearRecordatorio("recuérdame hoy a las 10:30 x", ahora)!.cuando).hh, 10);
});
Deno.test("parser: repeticiones diaria y semanal", () => {
  const ahora = rd("2026-12-18", "15:00");
  const d = parsearRecordatorio("recuérdame todos los días a las 7 tomar agua", ahora)!;
  assertEquals(d.repetir, { tipo: "diaria" });
  assertEquals([partesRD(d.cuando).fecha, partesRD(d.cuando).hh], ["2026-12-19", 7]);
  const s = parsearRecordatorio("recuérdame cada lunes a las 8 revisar el cronograma", ahora)!;
  assertEquals(s.repetir, { tipo: "semanal" });
  assertEquals([partesRD(s.cuando).fecha, partesRD(s.cuando).hh], ["2026-12-21", 8]);
  assertEquals(s.texto, "revisar el cronograma");
});
Deno.test("parser: sin cuándo → null; hora pasada de hoy → null", () => {
  const ahora = rd("2026-12-18", "15:00");
  assertEquals(parsearRecordatorio("recuérdame llamar al ingeniero", ahora), null);
  assertEquals(parsearRecordatorio("recuérdame hoy a las 8 am algo", ahora), null);
});

Deno.test("parser: fecha de calendario no se adivina (→ null, la resuelve la IA o se pregunta)", () => {
  const ahora = rd("2026-12-18", "15:00");
  assertEquals(parsearRecordatorio("avísame el 24 de diciembre a las 3 de la tarde que llame", ahora), null);
  assertEquals(parsearRecordatorio("recuérdame 24/12 a las 9 algo", ahora), null);
});

Deno.test("pregunta: tipo de dato, desde cuándo y nombre", () => {
  assertEquals(tiposDePregunta("¿Rafael mandó la bitácora de hoy?"), ["bitacora_dia"]);
  assertEquals(tiposDePregunta("¿ya entregó la requisición?"), ["requisicion_semana"]);
  assertEquals(tiposDePregunta("¿Mandó el informe semanal?"), ["informe_semanal_obra"]);
  assertEquals(tiposDePregunta("hola"), []);
  const ahora = rd("2026-12-18", "15:00");
  assertEquals(desdeDePregunta("la bitácora de hoy", ahora).toISOString(), rd("2026-12-18", "00:00").toISOString());
  assertEquals(desdeDePregunta("esta semana", ahora).toISOString(), rd("2026-12-14", "00:00").toISOString());
  assertEquals(nombreEnPregunta("¿Rafael Pérez mandó la bitácora de hoy?"), "Rafael Pérez");
  assertEquals(nombreEnPregunta("dime si Ana ya entregó el informe"), "Ana");
  assertEquals(nombreEnPregunta("¿qué tengo pendiente?"), null);
});

Deno.test("respuesta: sin permiso = texto exacto y NADA más", () => {
  const r = respuestaDesdeHechos({
    nombre: "Rafael", bloqueado: true, ahora: rd("2026-12-18", "15:00"),
    permitidos: [{ tipo: "bitacora_dia", resumen: "Parte diario del 18/12", ocurrido_at: rd("2026-12-18", "10:00").toISOString() }],
    entregas: [{ nombre: "Bitácora diaria", estado: "pendiente", vence_at: null, entregado_at: null }],
  });
  assertEquals(r, NO_PERMISO);
  assertEquals(r, "No tengo permiso para decirte eso.");
});
Deno.test("respuesta: con permiso contesta con el hecho; si no hay hecho, con la entrega; si nada, null", () => {
  const ahora = rd("2026-12-18", "15:00");
  const si = respuestaDesdeHechos({
    nombre: "Rafael", bloqueado: false, ahora,
    permitidos: [{ tipo: "bitacora_dia", resumen: "Parte diario del 18/12", ocurrido_at: rd("2026-12-18", "10:05").toISOString() }], entregas: [],
  })!;
  assert(si.startsWith("Sí. Rafael registró «Parte diario del 18/12» hoy a las 10:05 a. m."), si);
  const aun = respuestaDesdeHechos({
    nombre: "Rafael", bloqueado: false, ahora, permitidos: [],
    entregas: [{ nombre: "Bitácora diaria", estado: "pendiente", vence_at: rd("2026-12-18", "17:00").toISOString(), entregado_at: null }],
  })!;
  assert(aun.startsWith("Todavía no. «Bitácora diaria» de Rafael sigue pendiente. Vence hoy a las 5:00 p. m."), aun);
  assertEquals(respuestaDesdeHechos({ nombre: "Rafael", bloqueado: false, ahora, permitidos: [], entregas: [] }), null);
});
