import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { envRequerido } from "../_shared/env.ts";

// ============================================================================
// Alquiler de maquinaria (hotfix EM10f) — lectura del HORÓMETRO por foto con visión.
//
//   El operador toma una foto del horómetro; esta edge la manda a un modelo de visión de Anthropic
//   (la misma ANTHROPIC_API_KEY que `leer-recibo`) y devuelve el número leído con su confianza.
//   La app lo muestra y la persona lo CONFIRMA o lo corrige: nunca se guarda solo.
//
//   Entrada (POST, JWT del usuario):  { imagen: { data: '<base64>', mime: 'image/jpeg' }, contrato_id?: uuid }
//   Salida:  { ok: true, horometro: number|null, confianza: 0..1, texto: string|null, modelo }
//            { ok: false, error, error_code? }   (200 si no se pudo leer: la app deja escribirlo a mano)
//
//   Acceso: gestor de Alquiler u operador del contrato (si se manda contrato_id). Consentimiento de IA (CI10):
//   se exige a todos EXCEPTO a la persona externa de alquiler (alquiler_es_externo), que no tiene Perfil › Privacidad.
//   Secrets: ANTHROPIC_API_KEY (obligatorio) · ALQUILER_HOROMETRO_MODEL (opcional).
// ============================================================================

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const MODEL = Deno.env.get("ALQUILER_HOROMETRO_MODEL") ?? Deno.env.get("LEER_RECIBO_MODEL") ?? "claude-haiku-4-5-20251001";
const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SUPABASE_ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PRECIO_IN = 1.0 / 1_000_000;
const PRECIO_OUT = 5.0 / 1_000_000;
const MAX_BASE64 = 7_000_000; // ~5 MB de imagen

// deno-lint-ignore no-explicit-any
type Any = any;

const SYSTEM = `Eres un lector de horómetros de maquinaria pesada (telehandler, retroexcavadora, grúa, etc.).
Recibes UNA foto del tablero o del horómetro y devuelves SOLO un objeto JSON válido, sin texto adicional ni markdown.
Formato EXACTO:
{ "horometro": number|null, "confianza": number, "texto": string|null }
Reglas:
- "horometro" son las HORAS TOTALES DE MOTOR que marca el contador (puede tener 1 decimal, p. ej. 1234.5). Punto decimal, sin separador de miles.
- IGNORA el odómetro en kilómetros, la hora del reloj, la fecha, el nivel de combustible y las RPM.
- Si hay un dígito de decimales en una ventanita distinta (blanca/roja), inclúyelo como decimal.
- "texto" es lo que lees tal cual (los dígitos que ves) o null.
- "confianza" 0..1: qué tan seguro estás del número EXACTO. Si la foto está borrosa, cortada, con reflejo o no se ven todos los dígitos, baja la confianza.
- Si no hay un horómetro legible, "horometro": null y "confianza": 0. NUNCA inventes dígitos.`;

async function leerParametro(svc: Any, clave: string, def: number): Promise<number> {
  const { data } = await svc.schema("sgc").from("parametros").select("valor").eq("clave", clave).maybeSingle();
  const n = data?.valor ? Number(data.valor) : NaN;
  return Number.isFinite(n) ? n : def;
}

Deno.serve(async (req) => {
  const corsHeaders = construirCors(req);
  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);
  if (!ANTHROPIC_API_KEY) return json({ ok: false, error: "La lectura automática no está configurada." }, 503);

  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.replace("Bearer ", "")) return json({ ok: false, error: "No autenticado" }, 401);

  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);
  const { data: userData } = await userClient.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) return json({ ok: false, error: "Sesión inválida" }, 401);

  let payload: Any;
  try { payload = await req.json(); } catch { return json({ ok: false, error: "Cuerpo inválido" }, 400); }
  const data = String(payload?.imagen?.data ?? "");
  const mime = String(payload?.imagen?.mime ?? "image/jpeg");
  const contratoId = payload?.contrato_id ? String(payload.contrato_id) : null;
  if (!data) return json({ ok: false, error: "Falta la foto." }, 400);
  if (data.length > MAX_BASE64) return json({ ok: false, error: "La foto es demasiado grande." }, 413);
  if (!/^image\/(jpeg|png|webp|heic|heif)$/i.test(mime)) return json({ ok: false, error: "Formato de imagen no válido." }, 400);

  // ── Acceso: gestor de Alquiler u operador del contrato ──
  const { data: esGestor } = await userClient.schema("sgc").rpc("alquiler_gestor");
  if (!esGestor) {
    let enContrato = false;
    if (contratoId) {
      const { data: fila } = await svc.schema("sgc").from("alquiler_contrato_personas")
        .select("id").eq("contrato_id", contratoId).eq("usuario_id", userId).maybeSingle();
      enContrato = !!fila;
    } else {
      const { count } = await svc.schema("sgc").from("alquiler_contrato_personas")
        .select("id", { count: "exact", head: true }).eq("usuario_id", userId);
      enContrato = (count ?? 0) > 0;
    }
    if (!enContrato) return json({ ok: false, error: "No tienes acceso a este módulo.", error_code: "sin_acceso" }, 403);
  }

  // ── CI10 — consentimiento de IA (no aplica a la persona externa de alquiler, que no tiene ese ajuste) ──
  const { data: esExterno } = await userClient.schema("sgc").rpc("alquiler_es_externo");
  if (!esExterno) {
    const { data: consentOk } = await userClient.schema("sgc").rpc("mi_consentimiento", { p_tipo: "ia" });
    if (!consentOk) {
      return json({ ok: false, error: "Para leer la foto con inteligencia artificial, primero actívalo en Perfil › Privacidad. Mientras tanto escribe el número.", error_code: "sin_consentimiento_ia" }, 403);
    }
  }

  // ── Rate limit por usuario/hora y global/día ──
  const limHora = await leerParametro(svc, "alquiler_horometro_limite_usuario_hora", 60);
  const limDia = await leerParametro(svc, "alquiler_horometro_limite_diario_global", 600);
  const haceUnaHora = new Date(Date.now() - 3600_000).toISOString();
  const inicioDia = new Date(); inicioDia.setHours(0, 0, 0, 0);
  const [{ count: usoHora }, { count: usoDia }] = await Promise.all([
    svc.schema("sgc").from("uso_ia").select("id", { count: "exact", head: true }).eq("funcion", "alquiler_leer_horometro").eq("usuario_id", userId).gte("created_at", haceUnaHora),
    svc.schema("sgc").from("uso_ia").select("id", { count: "exact", head: true }).eq("funcion", "alquiler_leer_horometro").gte("created_at", inicioDia.toISOString()),
  ]);
  if ((usoHora ?? 0) >= limHora) return json({ ok: false, error: "Alcanzaste el límite de lecturas por hora. Escribe el número a mano." }, 429);
  if ((usoDia ?? 0) >= limDia) return json({ ok: false, error: "Se alcanzó el límite diario de lecturas del sistema. Escribe el número a mano." }, 429);

  // ── Visión ──
  const content: Any[] = [
    { type: "text", text: "Esta es la foto del horómetro de la máquina. Devuelve SOLO el JSON." },
    { type: "image", source: { type: "base64", media_type: mime.toLowerCase(), data } },
  ];
  let texto = "";
  let inTok = 0, outTok = 0;
  let lectura: Any = null;
  for (let intento = 1; intento <= 2 && !lectura; intento++) {
    try {
      const res = await fetch("https://api.anthropic.com/v1/messages", {
        method: "POST",
        signal: AbortSignal.timeout(30_000),
        headers: { "x-api-key": ANTHROPIC_API_KEY, "anthropic-version": "2023-06-01", "content-type": "application/json" },
        body: JSON.stringify({ model: MODEL, max_tokens: 300, system: SYSTEM, messages: [{ role: "user", content }] }),
      });
      if (!res.ok) { console.error("anthropic", res.status, (await res.text()).slice(0, 200)); continue; }
      const a = await res.json();
      texto = (a?.content ?? []).map((c: Any) => c?.text ?? "").join("").trim();
      inTok += a?.usage?.input_tokens ?? 0;
      outTok += a?.usage?.output_tokens ?? 0;
      const m = texto.match(/\{[\s\S]*\}/);
      lectura = m ? JSON.parse(m[0]) : null;
    } catch (e) { console.error("alquiler-leer-horometro", e); }
  }

  try {
    await svc.schema("sgc").from("uso_ia").insert({
      usuario_id: userId, funcion: "alquiler_leer_horometro", modelo: MODEL, tokens_in: inTok, tokens_out: outTok,
      costo_estimado: inTok * PRECIO_IN + outTok * PRECIO_OUT, meta: { contrato_id: contratoId },
    });
  } catch (e) { console.error("uso_ia insert", e); }

  if (!lectura) return json({ ok: false, error: "No se pudo leer la foto. Escribe el número que ves." }, 200);

  let h: number | null = lectura.horometro === null || lectura.horometro === undefined ? null : Number(lectura.horometro);
  if (h !== null && (!Number.isFinite(h) || h < 0 || h > 999999)) h = null;
  const conf = Math.max(0, Math.min(1, Number(lectura.confianza ?? 0) || 0));
  return json({ ok: true, horometro: h === null ? null : Math.round(h * 10) / 10, confianza: h === null ? 0 : conf, texto: lectura.texto ?? null, modelo: MODEL });
});
