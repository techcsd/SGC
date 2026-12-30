import { textoTranscripcion } from "../_shared/acta-reglas.ts";
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { envRequerido } from "../_shared/env.ts";
import { llamarClaude } from "../_shared/claude.ts";

// EK2 — «Pregúntale a la reunión»: responde SOLO con lo que dice el acta/transcripción de UNA reunión.
// Acceso: el JWT de quien pregunta; la lectura del acta pasa por la RLS (sgc.puede_ver_reunion: participantes, organizador, módulo reuniones).
const SUPABASE_URL = envRequerido("SUPABASE_URL");
const ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const MODELO = Deno.env.get("REUNION_MODEL") ?? Deno.env.get("ASSISTANT_MODEL") ?? "claude-sonnet-5";
// deno-lint-ignore no-explicit-any
type Any = any;

const SYSTEM = `Respondes preguntas sobre UNA reunión de Constructora SD usando únicamente la transcripción y el análisis que se te dan.
Si la respuesta no está en la reunión, di claramente «Eso no se dijo en la reunión». No inventes cifras, nombres ni fechas.
Cita el minuto entre corchetes cuando lo sepas, p. ej. [12:40]. Responde en español sencillo y breve.`;

Deno.serve(async (req: Request) => {
  const cors = construirCors(req);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "No autorizado." }, 401);
  const caller = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, db: { schema: "sgc" } });
  const { data: u } = await caller.auth.getUser();
  if (!u?.user) return json({ error: "No autorizado." }, 401);

  const body = await req.json().catch(() => ({}));
  const reunionId = String(body.reunion_id ?? "");
  const pregunta = String(body.pregunta ?? "").trim().slice(0, 600);
  if (!reunionId || pregunta.length < 3) return json({ error: "Escribe tu pregunta." }, 400);
  const key = Deno.env.get("ANTHROPIC_API_KEY");
  if (!key) return json({ error: "La IA todavía no está configurada. Ya avisamos a Tecnología." }, 503);

  const { data: acta } = await caller.from("reunion_actas").select("resumen, transcripcion, analisis").eq("reunion_id", reunionId).maybeSingle();
  const { data: reu } = await caller.from("reuniones").select("titulo, inicio").eq("id", reunionId).maybeSingle();
  if (!acta || !reu) return json({ error: "No tienes acceso a esta reunión o todavía no tiene acta." }, 403);
  const seg: Any[] = Array.isArray(acta.transcripcion) ? acta.transcripcion : [];
  const { data: quien } = await caller.from("reunion_hablantes").select("etiqueta, usuarios:usuario_id(nombre)").eq("reunion_id", reunionId);
  const nombres: Record<string, string> = Object.fromEntries((quien ?? []).map((h: Any) => [h.etiqueta, h.usuarios?.nombre ?? h.etiqueta]));
  const trans = textoTranscripcion(seg as { segundo: number; texto: string; hablante?: string }[], nombres);
  if (!trans && !acta.resumen) return json({ error: "Esta reunión todavía no tiene transcripción ni resumen." }, 409);

  // Historial corto opcional (últimos 6 turnos) para preguntas de seguimiento.
  const hist: Any[] = Array.isArray(body.historial) ? body.historial.slice(-6) : [];
  const mensajes = [
    { role: "user" as const, content: `Reunión: ${reu.titulo} (${String(reu.inicio).slice(0, 10)})\n\nRESUMEN:\n${acta.resumen ?? ""}\n\nANÁLISIS:\n${JSON.stringify(acta.analisis ?? {}).slice(0, 12000)}\n\nTRANSCRIPCIÓN:\n${trans.slice(0, 150000)}` },
    { role: "assistant" as const, content: "Entendido. Pregunta." },
    ...hist.filter((h) => (h.rol === "user" || h.rol === "assistant") && typeof h.texto === "string").map((h) => ({ role: h.rol as "user" | "assistant", content: String(h.texto).slice(0, 2000) })),
    { role: "user" as const, content: pregunta },
  ];
  try {
    const r = await llamarClaude({ apiKey: key, modelo: MODELO, mensajes, system: SYSTEM, maxTokens: 800 });
    return json({ respuesta: r.texto });
  } catch (e) {
    await caller.rpc("report_app_error", {
      p_error_type: "other", p_message: `reunion-preguntar: ${e instanceof Error ? e.message : String(e)}`.slice(0, 500), p_stack: null, p_context: { reunion_id: reunionId },
      p_device_brand: "edge", p_device_model: "reunion-preguntar", p_os_version: "deno", p_app_version: null, p_platform: "web", p_source: "web",
    }).then(() => undefined, () => undefined);
    return json({ error: "La IA no pudo responder ahora. Ya avisamos a Tecnología." }, 502);
  }
});
