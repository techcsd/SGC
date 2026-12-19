import { assertEquals } from "jsr:@std/assert@1";
import { filtrarPorProducto, normalizarPreferencia, type PreferenciaMensajes } from "./push-producto.ts";

const prefs = (m: Record<string, PreferenciaMensajes> = {}) => new Map(Object.entries(m));
const dev = (usuario_id: string, producto: string) => ({ usuario_id, producto });

Deno.test("mensaje: con CSD Chat activo va solo a CSD Chat (auto)", () => {
  const todos = [dev("u1", "csd_app"), dev("u1", "csd_chat"), dev("u1", "sgc_web")];
  assertEquals(filtrarPorProducto("mensaje", todos, prefs()).map((d) => d.producto), ["csd_chat"]);
});

Deno.test("mensaje: sin CSD Chat va a CSD App y a la web (sin cambio)", () => {
  const todos = [dev("u1", "csd_app"), dev("u1", "sgc_web")];
  assertEquals(filtrarPorProducto("mensaje", todos, prefs()).map((d) => d.producto), ["csd_app", "sgc_web"]);
});

Deno.test("otros avisos nunca van a CSD Chat", () => {
  const todos = [dev("u1", "csd_app"), dev("u1", "csd_chat")];
  assertEquals(filtrarPorProducto("tarea", todos, prefs()).map((d) => d.producto), ["csd_app"]);
  assertEquals(filtrarPorProducto(null, todos, prefs()).map((d) => d.producto), ["csd_app"]);
});

Deno.test("preferencia 'csd_app' manda los mensajes a CSD App aunque tenga CSD Chat", () => {
  const todos = [dev("u1", "csd_app"), dev("u1", "csd_chat")];
  assertEquals(filtrarPorProducto("mensaje", todos, prefs({ u1: "csd_app" })).map((d) => d.producto), ["csd_app"]);
});

Deno.test("preferencia 'ambas' manda a todos", () => {
  const todos = [dev("u1", "csd_app"), dev("u1", "csd_chat")];
  assertEquals(filtrarPorProducto("mensaje", todos, prefs({ u1: "ambas" })).length, 2);
});

Deno.test("preferencia 'csd_chat' sin dispositivo de chat cae a CSD App (no se queda sin aviso)", () => {
  const todos = [dev("u1", "csd_app")];
  assertEquals(filtrarPorProducto("mensaje", todos, prefs({ u1: "csd_chat" })).length, 1);
});

Deno.test("cada persona se decide por separado", () => {
  const todos = [dev("u1", "csd_app"), dev("u1", "csd_chat"), dev("u2", "csd_app")];
  const r = filtrarPorProducto("mensaje", todos, prefs());
  assertEquals(r.map((d) => `${d.usuario_id}:${d.producto}`), ["u1:csd_chat", "u2:csd_app"]);
});

Deno.test("dispositivos viejos sin producto cuentan como csd_app", () => {
  assertEquals(filtrarPorProducto("mensaje", [{ usuario_id: "u1" }], prefs()).length, 1);
});

Deno.test("normalizarPreferencia ignora valores raros", () => {
  assertEquals(normalizarPreferencia("loquesea"), "auto");
  assertEquals(normalizarPreferencia("ambas"), "ambas");
  assertEquals(normalizarPreferencia(undefined), "auto");
});
