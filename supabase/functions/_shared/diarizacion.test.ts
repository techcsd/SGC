import { assertEquals } from "jsr:@std/assert@1";
import { leerParte, resolverDiarizacion, segmentosDePartes, transcribirConVoces } from "./diarizacion.ts";

const env = (o: Record<string, string>) => (k: string) => o[k];

Deno.test("apagado sin proveedor o sin clave", () => {
  assertEquals(resolverDiarizacion(env({})), null);
  assertEquals(resolverDiarizacion(env({ STT_DIARIZE_PROVIDER: "assemblyai" })), null);
  assertEquals(resolverDiarizacion(env({ ASSEMBLYAI_API_KEY: "k" })), null);
  assertEquals(resolverDiarizacion(env({ STT_DIARIZE_PROVIDER: "assemblyai", ASSEMBLYAI_API_KEY: "k" })), { apiKey: "k" });
});

Deno.test("sube, pide voces en español y devuelve por turno", async () => {
  const vistos: unknown[] = [];
  const falso = ((url: string, init?: RequestInit) => {
    const u = String(url);
    if (u.endsWith("/upload")) return Promise.resolve(Response.json({ upload_url: "x" }));
    if (init?.method === "POST") { vistos.push(JSON.parse(String(init.body))); return Promise.resolve(Response.json({ id: "1" })); }
    return Promise.resolve(Response.json({ status: "completed", utterances: [{ speaker: "A", start: 2500, text: "hola" }] }));
  }) as typeof fetch;
  const r = await transcribirConVoces(new Blob(["a"]), { apiKey: "k" }, ["Claude"], { fetch: falso, esperaMs: 0 });
  assertEquals(r, [{ inicio: 2.5, hablante: "A", texto: "hola" }]);
  assertEquals((vistos[0] as Record<string, unknown>).language_code, "es");
  assertEquals((vistos[0] as Record<string, unknown>).speaker_labels, true);
});

Deno.test("una parte sin voces sigue siendo texto; con voces lleva etiqueta por tramo", () => {
  assertEquals(leerParte("hola"), "hola");
  const voces = 'VOCES:[{"inicio":1,"hablante":"A","texto":"x"}]';
  assertEquals(segmentosDePartes([{ inicio: 0, texto: "hola" }, { inicio: 300, texto: voces }]), [
    { segundo: 0, texto: "hola" }, { segundo: 301, texto: "x", hablante: "Voz A · tramo 2" },
  ]);
  assertEquals(segmentosDePartes([{ inicio: 0, texto: voces }]), [{ segundo: 1, texto: "x", hablante: "Voz A" }]);
});
