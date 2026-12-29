import { assert, assertEquals } from "jsr:@std/assert@1";
import { errorCalendar } from "./calendar-error.ts";
import { GoogleTokenError } from "./google-token.ts";

Deno.test("cuenta organizadora inexistente o sin permiso = no conectado, sin texto técnico", () => {
  for (const codigo of ["invalid_grant", "unauthorized_client", "invalid_client"]) {
    const r = errorCalendar(new GoogleTokenError(codigo, 400, `{"error":"${codigo}","error_description":"Invalid email or User ID"}`));
    assertEquals(r.estado, "no_conectado");
    assert(!/invalid|token|\{/i.test(r.mensaje), r.mensaje);
  }
});

Deno.test("cualquier otro fallo = error reintentable, sin texto técnico", () => {
  for (const e of [new Error("Invalid Value: start.dateTime"), new GoogleTokenError("desconocido", 500, "{}")]) {
    const r = errorCalendar(e);
    assertEquals(r.estado, "error");
    assert(!/invalid|token|dateTime|\{/i.test(r.mensaje), r.mensaje);
  }
});
