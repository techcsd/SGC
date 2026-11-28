import { assertEquals } from "jsr:@std/assert@1";
import { clasificarErrorResend } from "./resend-cuota.ts";

Deno.test("cuota mensual y diaria se distinguen", () => {
  assertEquals(clasificarErrorResend("You have reached your monthly email sending quota"), "cuota_mensual");
  assertEquals(clasificarErrorResend("daily_quota_exceeded: You have reached your daily email sending quota"), "cuota_diaria");
});
Deno.test("otros errores no son cuota", () => {
  assertEquals(clasificarErrorResend("invalid_from_address"), "otro");
  assertEquals(clasificarErrorResend(""), "otro");
});
