import { assertEquals, assertStringIncludes } from "jsr:@std/assert@1";
import { clasificarFalloStt, mensajeEnEspera } from "./stt-limite.ts";

// El error real de prod (29-dic): reunión de 49 min contra un tope de 30 min de audio por hora.
const REAL = 'STT 429: {"error":{"message":"Rate limit reached for model `whisper-large-v3-turbo` in organization `org_x` service tier `on_demand` on seconds of audio per hour (ASPH): Limit 1800, Used 1794, Requested 299. Please try again in 9m46s. Need more tokens? Upgrade to Dev Tier today"}}';

Deno.test("un tope por hora es «esperar», no «sin saldo»", () => {
  assertEquals(clasificarFalloStt(REAL), "espera");
  assertEquals(clasificarFalloStt("STT 429: Too Many Requests"), "espera");
});

Deno.test("una parte que sola pasa del tope nunca va a entrar", () => {
  assertEquals(clasificarFalloStt('STT 429: {"error":{"message":"Rate limit reached on seconds of audio per hour (ASPH): Limit 1800, Used 0, Requested 2931."}}'), "demasiado_largo");
});

Deno.test("cuenta sin fondos, llave mala", () => {
  assertEquals(clasificarFalloStt('STT 429: {"error":{"code":"insufficient_quota"}}'), "sin_saldo");
  assertEquals(clasificarFalloStt('STT 401: {"error":{"code":"invalid_api_key"}}'), "otro");
});

Deno.test("el aviso dice el avance y que no hay que repetir nada", () => {
  const m = mensajeEnEspera(6, 10);
  assertStringIncludes(m, "6 de 10");
  assertStringIncludes(m, "sigue sola");
});
