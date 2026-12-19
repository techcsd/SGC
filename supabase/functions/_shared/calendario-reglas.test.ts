import { assertEquals, assert } from "jsr:@std/assert@1";
import {
  canalPorVencer, clasificarErrorApi, clasificarErrorToken, decidirVentana, esCorreoEmpresa, iguales, mapearEvento,
} from "./calendario-reglas.ts";

const U = "00000000-0000-0000-0000-000000000001";

Deno.test("esCorreoEmpresa: solo @constructorasd.com (sin importar mayúsculas)", () => {
  assert(esCorreoEmpresa("Ana@ConstructoraSD.com"));
  assert(!esCorreoEmpresa("ana@gmail.com"));
  assert(!esCorreoEmpresa("x@personal.constructorasd.local"));
  assert(!esCorreoEmpresa(null));
});

Deno.test("mapearEvento: evento normal con hora, Meet y asistentes", () => {
  const r = mapearEvento({
    id: "e1", status: "confirmed", summary: "Reunión de obra", location: "Oficina",
    start: { dateTime: "2026-12-20T10:00:00-04:00" }, end: { dateTime: "2026-12-20T11:00:00-04:00" },
    hangoutLink: "https://meet.google.com/abc", organizer: { email: "jefe@constructorasd.com" },
    attendees: [{ email: "a@x.com", displayName: "A", responseStatus: "accepted" }], recurringEventId: "serie1",
    updated: "2026-12-18T12:00:00Z",
  }, U);
  assertEquals(r.accion, "guardar");
  if (r.accion !== "guardar") return;
  assertEquals(r.fila.titulo, "Reunión de obra");
  assertEquals(r.fila.inicio, "2026-12-20T14:00:00.000Z");
  assertEquals(r.fila.todo_el_dia, false);
  assertEquals(r.fila.enlace_meet, "https://meet.google.com/abc");
  assertEquals(r.fila.asistentes.length, 1);
  assertEquals(r.fila.recurrencia, "serie1");
  assertEquals(r.fila.estado, "confirmado");
});

Deno.test("mapearEvento: privado/confidencial queda como «Ocupado» sin lugar, asistentes, organizador ni enlace", () => {
  for (const visibility of ["private", "confidential"]) {
    const r = mapearEvento({
      id: "p1", status: "confirmed", visibility, summary: "Cita médica", location: "Clínica",
      start: { dateTime: "2026-12-20T10:00:00-04:00" }, end: { dateTime: "2026-12-20T11:00:00-04:00" },
      hangoutLink: "https://meet.google.com/x", organizer: { email: "o@x.com" }, attendees: [{ email: "b@x.com" }],
    }, U);
    assertEquals(r.accion, "guardar");
    if (r.accion !== "guardar") return;
    assertEquals(r.fila.titulo, "Ocupado");
    assertEquals(r.fila.privado, true);
    assertEquals(r.fila.lugar, null);
    assertEquals(r.fila.organizador, null);
    assertEquals(r.fila.enlace_meet, null);
    assertEquals(r.fila.asistentes, []);
    assertEquals(r.fila.recurrencia, null);
  }
});

Deno.test("mapearEvento: todo el día usa la medianoche de RD y el fin exclusivo de Google", () => {
  const r = mapearEvento({ id: "d1", start: { date: "2026-12-25" }, end: { date: "2026-12-26" }, summary: "Navidad" }, U);
  assertEquals(r.accion, "guardar");
  if (r.accion !== "guardar") return;
  assertEquals(r.fila.todo_el_dia, true);
  assertEquals(r.fila.inicio, "2026-12-25T04:00:00.000Z");
  assertEquals(r.fila.fin, "2026-12-26T04:00:00.000Z");
});

Deno.test("mapearEvento: cancelado, sin fecha o rechazado por la persona => borrar; sin id => ignorar", () => {
  assertEquals(mapearEvento({ id: "c1", status: "cancelled" }, U), { accion: "borrar", google_id: "c1" });
  assertEquals(mapearEvento({ id: "c2", status: "confirmed" }, U), { accion: "borrar", google_id: "c2" });
  assertEquals(mapearEvento({
    id: "c3", start: { dateTime: "2026-12-20T10:00:00-04:00" }, attendees: [{ email: "yo@x.com", self: true, responseStatus: "declined" }],
  }, U), { accion: "borrar", google_id: "c3" });
  assertEquals(mapearEvento({ summary: "x" }, U), { accion: "ignorar" });
});

Deno.test("mapearEvento: tentativo y sin título", () => {
  const r = mapearEvento({ id: "t1", status: "tentative", start: { dateTime: "2026-12-20T10:00:00Z" } }, U);
  assertEquals(r.accion, "guardar");
  if (r.accion !== "guardar") return;
  assertEquals(r.fila.estado, "tentativo");
  assertEquals(r.fila.titulo, "(sin título)");
});

Deno.test("decidirVentana: con token es incremental; sin token es completa -30/+180 días", () => {
  assertEquals(decidirVentana("tok"), { tipo: "incremental", syncToken: "tok" });
  const ahora = Date.UTC(2026, 11, 18);
  const v = decidirVentana(null, ahora);
  assertEquals(v.tipo, "completa");
  if (v.tipo !== "completa") return;
  assertEquals(new Date(v.timeMin).toISOString(), "2026-11-18T00:00:00.000Z");
  assertEquals(new Date(v.timeMax).toISOString(), "2027-06-16T00:00:00.000Z");
});

Deno.test("clasificarErrorApi: 410 => resync; cuota/5xx => reintentar; 403 => sin_permiso; otro => error", () => {
  assertEquals(clasificarErrorApi({ status: 410 }), { cual: "resync" });
  assertEquals(clasificarErrorApi({ status: 429 }), { cual: "reintentar" });
  assertEquals(clasificarErrorApi({ status: 403, razon: "rateLimitExceeded" }), { cual: "reintentar" });
  assertEquals(clasificarErrorApi({ status: 503 }), { cual: "reintentar" });
  assertEquals(clasificarErrorApi({ status: 403, razon: "forbidden" }), { cual: "sin_permiso" });
  assertEquals(clasificarErrorApi({ status: 400 }), { cual: "error" });
});

Deno.test("clasificarErrorToken: invalid_grant/unauthorized_client => sin_permiso", () => {
  assertEquals(clasificarErrorToken("unauthorized_client"), { cual: "sin_permiso" });
  assertEquals(clasificarErrorToken("invalid_grant"), { cual: "sin_permiso" });
  assertEquals(clasificarErrorToken("server_error"), { cual: "error" });
});

Deno.test("iguales: tiempo constante, rechaza vacíos y distintos", () => {
  assert(iguales("abc-123", "abc-123"));
  assert(!iguales("abc-123", "abc-124"));
  assert(!iguales("abc", "abcd"));
  assert(!iguales("", ""));
  assert(!iguales(null, "x"));
});

Deno.test("canalPorVencer: dentro de 36 h sí; lejos no; sin canal no", () => {
  const ahora = Date.UTC(2026, 11, 18, 12);
  assert(canalPorVencer(new Date(ahora + 10 * 3_600_000).toISOString(), ahora));
  assert(!canalPorVencer(new Date(ahora + 100 * 3_600_000).toISOString(), ahora));
  assert(canalPorVencer(new Date(ahora - 1000).toISOString(), ahora));
  assert(!canalPorVencer(null, ahora));
});
