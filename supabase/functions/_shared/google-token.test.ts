import { assertEquals, assertRejects, assert } from "jsr:@std/assert@1";
import { GoogleTokenError, SCOPE_CALENDAR_READONLY, tokenGoogle } from "./google-token.ts";

async function saDePrueba(): Promise<string> {
  const kp = await crypto.subtle.generateKey(
    { name: "RSASSA-PKCS1-v1_5", modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]), hash: "SHA-256" }, true, ["sign", "verify"],
  );
  const pkcs8 = new Uint8Array(await crypto.subtle.exportKey("pkcs8", kp.privateKey));
  let bin = ""; for (const b of pkcs8) bin += String.fromCharCode(b);
  const pem = `-----BEGIN PRIVATE KEY-----\n${btoa(bin).replace(/(.{64})/g, "$1\n")}\n-----END PRIVATE KEY-----\n`;
  return JSON.stringify({ client_email: "sa@proyecto.iam.gserviceaccount.com", private_key: pem });
}

function decodificarClaims(assertion: string) {
  const p = assertion.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
  return JSON.parse(atob(p));
}

Deno.test("tokenGoogle: firma un JWT con sub y scope de solo lectura y devuelve el access_token", async () => {
  const saJson = await saDePrueba();
  let visto: { url: string; body: string } | null = null;
  const stub = ((url: string, init: RequestInit) => {
    visto = { url, body: String(init.body) };
    return Promise.resolve(new Response(JSON.stringify({ access_token: "tok-123" }), { status: 200 }));
  }) as unknown as typeof fetch;
  const t = await tokenGoogle({ saJson, subject: "ana@constructorasd.com", fetchFn: stub, ahora: 1_000_000 });
  assertEquals(t, "tok-123");
  assertEquals(visto!.url, "https://oauth2.googleapis.com/token");
  const assertion = new URLSearchParams(visto!.body).get("assertion")!;
  const c = decodificarClaims(assertion);
  assertEquals(c.sub, "ana@constructorasd.com");
  assertEquals(c.scope, SCOPE_CALENDAR_READONLY);
  assertEquals(c.iat, 1_000_000);
  assertEquals(c.exp, 1_003_600);
  assert(!c.scope.includes("calendar.events") && !c.scope.endsWith("/calendar"), "nunca scope de escritura");
});

Deno.test("tokenGoogle: respeta un scope distinto cuando se pide", async () => {
  const saJson = await saDePrueba();
  let body = "";
  const stub = ((_u: string, init: RequestInit) => { body = String(init.body); return Promise.resolve(new Response(JSON.stringify({ access_token: "x" }))); }) as unknown as typeof fetch;
  await tokenGoogle({ saJson, subject: "a@b.c", scope: "https://www.googleapis.com/auth/calendar.events", fetchFn: stub });
  assertEquals(decodificarClaims(new URLSearchParams(body).get("assertion")!).scope, "https://www.googleapis.com/auth/calendar.events");
});

Deno.test("tokenGoogle: un rechazo de Google lanza GoogleTokenError con el código OAuth", async () => {
  const saJson = await saDePrueba();
  const stub = (() => Promise.resolve(new Response(JSON.stringify({ error: "unauthorized_client", error_description: "x" }), { status: 401 }))) as unknown as typeof fetch;
  const e = await assertRejects(() => tokenGoogle({ saJson, subject: "a@b.c", fetchFn: stub }), GoogleTokenError);
  assertEquals((e as GoogleTokenError).codigo, "unauthorized_client");
  assertEquals((e as GoogleTokenError).status, 401);
  assert((e as GoogleTokenError).message.startsWith("google_token:"));
});
