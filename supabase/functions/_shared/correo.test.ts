import { assertEquals } from "jsr:@std/assert@1";
import { _reiniciarCortacircuitos, clasificarRespuesta, decidirPresupuesto, enviarCorreo, esCorreoEntregable, inicioDiaRD, parsearRemitente } from "./correo.ts";

// sb falso: llaves de ambos proveedores y orden por defecto.
function sbFalso(llaves: Record<string, string | null> = { resend: "rk", brevo: "bk" }) {
  const avisos: string[] = [];
  return {
    avisos,
    rpc: (fn: string, args?: { p_proveedor?: string }) => {
      if (fn === "get_resend_api_key") return Promise.resolve({ data: llaves.resend });
      if (fn === "get_correo_api_key") return Promise.resolve({ data: llaves[args!.p_proveedor!] ?? null });
      if (fn === "usuarios_con_modulo") return Promise.resolve({ data: [{ usuario_id: "u1" }] });
      if (fn === "notificar") { avisos.push((args as unknown as { p_titulo: string }).p_titulo); return Promise.resolve({ data: null }); }
      return Promise.resolve({ data: null });
    },
    from: () => ({ select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: null }) }) }) }),
  };
}
const correo = { from: "SGC <n@x.com>", to: ["a@b.com"], subject: "s", html: "<p>h</p>" };

function mockFetch(resp: (url: string) => { status: number; body?: string }) {
  const llamadas: string[] = [];
  const orig = globalThis.fetch;
  globalThis.fetch = ((url: string) => {
    llamadas.push(url);
    const r = resp(url);
    return Promise.resolve(new Response(r.body ?? "", { status: r.status }));
  }) as typeof fetch;
  return { llamadas, restaurar: () => { globalThis.fetch = orig; } };
}

Deno.test("clasifica cuota, 5xx, llave y contenido", () => {
  assertEquals(clasificarRespuesta("resend", 429, "You have reached your monthly email sending quota").clase, "cuota");
  assertEquals(clasificarRespuesta("resend", 503, "").clase, "transitorio");
  assertEquals(clasificarRespuesta("resend", 401, "").clase, "llave");
  assertEquals(clasificarRespuesta("resend", 422, "invalid to").clase, "contenido");
  assertEquals(clasificarRespuesta("brevo", 402, "").clase, "cuota");
});

Deno.test("parsea el remitente", () => {
  assertEquals(parsearRemitente('"SGC" <n@x.com>'), { name: "SGC", email: "n@x.com" });
  assertEquals(parsearRemitente("n@x.com"), { email: "n@x.com" });
});

Deno.test("cuota de Resend → conmuta a Brevo", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch((u) => u.includes("resend") ? { status: 429, body: "reached your monthly" } : { status: 201 });
  const sb = sbFalso();
  const r = await enviarCorreo(sb, correo);
  m.restaurar();
  assertEquals([r.ok, r.proveedor], [true, "brevo"]);
  assertEquals(sb.avisos, ["Correo: respaldo activo"]);
});

Deno.test("5xx de Resend → conmuta", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch((u) => u.includes("resend") ? { status: 503 } : { status: 201 });
  const r = await enviarCorreo(sbFalso(), correo);
  m.restaurar();
  assertEquals(r.proveedor, "brevo");
});

Deno.test("422 destinatario inválido NO conmuta", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch(() => ({ status: 422, body: "invalid to" }));
  const r = await enviarCorreo(sbFalso(), correo);
  m.restaurar();
  assertEquals([r.ok, r.clase, m.llamadas.length], [false, "contenido", 1]);
});

Deno.test("fallan ambos → no ok y avisa", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch(() => ({ status: 503 }));
  const sb = sbFalso();
  const r = await enviarCorreo(sb, correo);
  m.restaurar();
  assertEquals(r.ok, false);
  assertEquals(sb.avisos, ["Correo: fallan todos los proveedores"]);
});

Deno.test("cortacircuitos: tras cuota, el siguiente envío salta Resend", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch((u) => u.includes("resend") ? { status: 429, body: "reached your daily" } : { status: 201 });
  await enviarCorreo(sbFalso(), correo);
  const antes = m.llamadas.filter((u) => u.includes("resend")).length;
  await enviarCorreo(sbFalso(), correo);
  m.restaurar();
  assertEquals(m.llamadas.filter((u) => u.includes("resend")).length, antes);
});

Deno.test("sin llave de Brevo se comporta como antes (solo Resend)", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch(() => ({ status: 429, body: "reached your monthly" }));
  const r = await enviarCorreo(sbFalso({ resend: "rk", brevo: null }), correo);
  m.restaurar();
  assertEquals([r.ok, r.clase, r.cuota], [false, "cuota", "cuota_mensual"]);
});

Deno.test("adjunto íntegro en Brevo", async () => {
  _reiniciarCortacircuitos();
  let cuerpo = "";
  const orig = globalThis.fetch;
  globalThis.fetch = ((u: string, init?: RequestInit) => {
    if (u.includes("brevo")) { cuerpo = String(init?.body); return Promise.resolve(new Response("", { status: 201 })); }
    return Promise.resolve(new Response("reached your monthly", { status: 429 }));
  }) as typeof fetch;
  await enviarCorreo(sbFalso(), { ...correo, attachments: [{ filename: "r.pdf", content: "QUJD" }] });
  globalThis.fetch = orig;
  assertEquals(JSON.parse(cuerpo).attachment, [{ name: "r.pdf", content: "QUJD" }]);
});

Deno.test("EF9: solo buzones reales", () => {
  assertEquals(esCorreoEntregable("ana@constructorasd.com"), true);
  assertEquals(esCorreoEntregable("qa_admin@constructorasd.com"), false);
  assertEquals(esCorreoEntregable("chofer@csd.local"), false);
  assertEquals(esCorreoEntregable("test.user@gmail.com"), false);
  assertEquals(esCorreoEntregable("no-es-correo"), false);
  assertEquals(esCorreoEntregable(null), false);
});

Deno.test("EF10: presupuesto diario por clase (tope 80)", () => {
  assertEquals(decidirPresupuesto("critico", 500, 20, 80), true); // el crítico siempre sale
  assertEquals(decidirPresupuesto("accionable", 50, 6, 80), true); // 56 = 70 %
  assertEquals(decidirPresupuesto("accionable", 51, 6, 80), false);
  assertEquals(decidirPresupuesto("informativo", 36, 4, 80), true); // 40 = 50 %
  assertEquals(decidirPresupuesto("informativo", 37, 4, 80), false);
});

Deno.test("EF10: el día se cuenta en hora de República Dominicana", () => {
  // 2026-12-04 02:00 UTC = 3-dic 22:00 en RD → el día empieza el 3-dic 04:00 UTC
  assertEquals(inicioDiaRD(new Date("2026-12-04T02:00:00Z")).toISOString(), "2026-12-03T04:00:00.000Z");
  assertEquals(inicioDiaRD(new Date("2026-12-04T15:00:00Z")).toISOString(), "2026-12-04T04:00:00.000Z");
});

Deno.test("EF10: pasado el tope, informativo se pospone (cuota diaria) y no llega a ningún proveedor", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch(() => ({ status: 200 }));
  const sb = {
    rpc: () => Promise.resolve({ data: "k" }),
    from: (t: string) => t === "parametros"
      ? { select: () => ({ eq: () => ({ maybeSingle: () => Promise.resolve({ data: { valor: "80" } }) }) }) }
      : { select: () => ({ gte: () => Promise.resolve({ data: [{ destinatarios: 40 }], error: null }) }), insert: () => Promise.resolve({ error: null }) },
  };
  const r = await enviarCorreo(sb, { ...correo, to: ["a@b.com", "c@d.com"] }, { clase: "informativo", tipo: "x" });
  m.restaurar();
  assertEquals(r.ok, false);
  assertEquals(r.clase, "cuota");
  assertEquals(r.cuota, "cuota_diaria");
  assertEquals(m.llamadas.length, 0);
});

Deno.test("EF9: la capa única descarta destinatarios no entregables", async () => {
  _reiniciarCortacircuitos();
  const m = mockFetch(() => ({ status: 200 }));
  const r = await enviarCorreo(sbFalso(), { ...correo, to: ["qa_x@constructorasd.com", "u@csd.local"] });
  m.restaurar();
  assertEquals(r.ok, false);
  assertEquals(r.texto, "sin_destinatarios_entregables");
  assertEquals(m.llamadas.length, 0);
});
