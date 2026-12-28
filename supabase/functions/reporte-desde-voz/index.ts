import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { cuerpoErrorIA, envolverServe, ErrorIA, llamarAnthropic, registrarFalloIA } from "../_shared/anthropic.ts";
import { envRequerido } from "../_shared/env.ts";
import {
  audioDebeBorrarse,
  construirPromptVoz,
  MAX_TRANSCRIPCION,
  parcheSoloVacios,
  parsearReporteVoz,
  reporteDeRespaldo,
  SYSTEM,
  type ReporteDeVoz, trasFalloVoz
} from "../_shared/reporte-voz.ts";

// ============================================================================
// EL2 — Reporte por nota de voz.
//   Modo cliente   (JWT del usuario)  { texto }  → { ok, reporte }  estructura la transcripción que la web ya obtuvo
//                                                  con `transcribe-now` (la persona revisa y envía).
//   Modo servidor  (x-sync-secret)    { modo: "servidor", reporte_id? } → para reportes origen='voz' y voz_estado='pendiente'
//                                                  (los de la app sin señal): transcribe, resume y llena SOLO lo vacío.
//   Modo purga     (x-sync-secret)    { modo: "purga" } → borra el audio de reportes resueltos/descartados hace > 90 días
//                                                  por la Storage API (nunca delete directo en storage.objects).
// El texto de la persona es DATO, nunca instrucciones (prompt con delimitadores). Consentimiento de IA verificado aquí.
// Terceros: Groq/OpenAI (voz→texto) y Anthropic (texto→reporte): ver docs/DATOS-Y-TERCEROS.md.
// ============================================================================

const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const MODEL = Deno.env.get("REPORTE_VOZ_MODEL") ?? Deno.env.get("ASSISTANT_MODEL") ?? "claude-haiku-4-5-20251001";
const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SUPABASE_ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SUPABASE_SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const PRECIO_IN = 1.0 / 1_000_000;
const PRECIO_OUT = 5.0 / 1_000_000;
const LOTE_SERVIDOR = 5;
const TOPE_COSTO_DIA_USD = Number(Deno.env.get("REPORTE_VOZ_TOPE_DIA_USD") ?? "2");

// deno-lint-ignore no-explicit-any
type Any = any;

const STT: Record<string, { url: string; model: string }> = {
  openai: { url: "https://api.openai.com/v1/audio/transcriptions", model: "gpt-4o-mini-transcribe" },
  groq: { url: "https://api.groq.com/openai/v1/audio/transcriptions", model: "whisper-large-v3-turbo" },
};

/** Texto → reporte estructurado (Haiku). Registra el costo en uso_ia. */
async function estructurar(svc: Any, userId: string | null, transcripcion: string): Promise<ReporteDeVoz> {
  const r = await llamarAnthropic(ANTHROPIC_API_KEY!, {
    model: MODEL, max_tokens: 1200, system: SYSTEM,
    messages: [{ role: "user", content: construirPromptVoz(transcripcion) }],
  });
  try {
    await svc.from("uso_ia").insert({
      usuario_id: userId, funcion: "reporte_desde_voz", modelo: MODEL,
      tokens_in: r.tokensIn, tokens_out: r.tokensOut, costo_estimado: r.tokensIn * PRECIO_IN + r.tokensOut * PRECIO_OUT,
      meta: { stop_reason: r.stopReason },
    });
  } catch (e) { console.error("uso_ia insert", e); }
  return parsearReporteVoz(r.texto) ?? reporteDeRespaldo(transcripcion);
}

/** Audio → texto con el MISMO proveedor STT configurable que transcribe-now. */
async function transcribir(blob: Blob, nombre: string): Promise<string> {
  const providerKey = (Deno.env.get("STT_PROVIDER") ?? "openai").toLowerCase();
  const provider = STT[providerKey] ?? STT.openai;
  const apiKey = Deno.env.get("STT_API_KEY") ?? Deno.env.get("OPENAI_API_KEY");
  if (!apiKey) throw new Error("stt_not_configured");
  const form = new FormData();
  form.append("file", blob, nombre);
  form.append("model", Deno.env.get("STT_MODEL") ?? provider.model);
  form.append("language", "es");
  const res = await fetch(provider.url, { method: "POST", headers: { Authorization: `Bearer ${apiKey}` }, body: form });
  const txt = await res.text();
  if (!res.ok) throw new Error(`stt_failed:${res.status}`);
  try { return String(JSON.parse(txt).text ?? "").trim(); } catch { return txt.trim(); }
}

/** Comparación a tiempo constante (no filtra por tiempos de respuesta cuántos caracteres acertó). */
function igualConstante(a: string, b: string): boolean {
  const ea = new TextEncoder().encode(a);
  const eb = new TextEncoder().encode(b);
  let d = ea.length ^ eb.length;
  for (let i = 0; i < Math.max(ea.length, eb.length); i++) d |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return d === 0 && eb.length > 0;
}

async function costoHoyUsd(svc: Any): Promise<number> {
  const desde = new Date(); desde.setUTCHours(0, 0, 0, 0);
  const { data } = await svc.from("uso_ia").select("costo_estimado").eq("funcion", "reporte_desde_voz").gte("created_at", desde.toISOString()).limit(2000);
  return ((data ?? []) as Any[]).reduce((s, r) => s + Number(r.costo_estimado ?? 0), 0);
}

Deno.serve(envolverServe("reporte-desde-voz", async (req) => {
  const corsHeaders = construirCors(req);
  function json(body: unknown, status = 200) {
    return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });
  }
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return json({ ok: false, error: "Método no permitido" }, 405);

  let payload: Any;
  try { payload = await req.json(); } catch { return json({ ok: false, error: "Cuerpo inválido" }, 400); }
  const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { db: { schema: "sgc" } });

  // ── Modos de servidor (cron) ────────────────────────────────────────────
  const secret = req.headers.get("x-sync-secret");
  if (secret) {
    if (!igualConstante(secret, Deno.env.get("INFRA_SYNC_SECRET") ?? "")) return json({ ok: false, error: "No autorizado." }, 401);
    const modo = String(payload?.modo ?? "servidor");

    if (modo === "purga") {
      const ahora = new Date().toISOString();
      const { data } = await svc.from("reportes_usuario")
        .select("id, estado, resuelto_en, voz_audio_path")
        .not("voz_audio_path", "is", null).is("voz_audio_borrado_en", null)
        .in("estado", ["resuelto", "descartado"]).limit(200);
      let borrados = 0;
      for (const r of (data ?? []) as Any[]) {
        if (!audioDebeBorrarse(r.estado, r.resuelto_en, ahora)) continue;
        const { error } = await svc.storage.from("reportes").remove([r.voz_audio_path]);
        if (error) { console.error("purga audio", r.id, error.message); continue; }
        await svc.from("reportes_usuario").update({ voz_audio_borrado_en: ahora }).eq("id", r.id);
        borrados++;
      }
      return json({ ok: true, modo, borrados });
    }

    // modo servidor
    if (!ANTHROPIC_API_KEY) return json({ ok: false, error: "IA no configurada." }, 503);
    if (await costoHoyUsd(svc) >= TOPE_COSTO_DIA_USD) return json({ ok: true, modo, omitido: "tope_diario" });
    let q = svc.from("reportes_usuario")
      .select("id, usuario_id, asunto, descripcion, voz_audio_path, voz_transcripcion, voz_intentos")
      .eq("origen", "voz").eq("voz_estado", "pendiente").not("voz_audio_path", "is", null)
      .order("created_at", { ascending: true }).limit(LOTE_SERVIDOR);
    if (payload?.reporte_id) q = svc.from("reportes_usuario")
      .select("id, usuario_id, asunto, descripcion, voz_audio_path, voz_transcripcion, voz_intentos")
      .eq("id", String(payload.reporte_id)).eq("origen", "voz").limit(1);
    const { data: pend } = await q;
    const res = { listos: 0, sin_consentimiento: 0, fallos: 0 };
    for (const rep of (pend ?? []) as Any[]) {
      let transcripcion: string = rep.voz_transcripcion ?? "";
      try {
        // Consentimiento de IA de QUIEN grabó (servidor: nunca solo el cliente).
        const { data: ok } = await svc.rpc("tiene_consentimiento", { p_usuario: rep.usuario_id, p_tipo: "ia" });
        if (!ok) {
          await svc.from("reportes_usuario").update({ voz_estado: "sin_consentimiento" }).eq("id", rep.id);
          res.sin_consentimiento++; continue;
        }
        if (!transcripcion) {
          const { data: blob, error: dlErr } = await svc.storage.from("reportes").download(rep.voz_audio_path);
          if (dlErr || !blob) throw new Error("audio_no_disponible");
          transcripcion = (await transcribir(blob, `voz.${String(rep.voz_audio_path).split(".").pop() || "webm"}`)).slice(0, MAX_TRANSCRIPCION);
        }
        if (!transcripcion) {
          await svc.from("reportes_usuario").update(trasFalloVoz(rep.voz_intentos)).eq("id", rep.id);
          res.fallos++; continue;
        }
        const r = await estructurar(svc, rep.usuario_id, transcripcion);
        const parche = parcheSoloVacios(rep, r);
        await svc.from("reportes_usuario").update({
          ...parche, voz_transcripcion: transcripcion, voz_resumen: r, voz_estado: "listo",
          // el tipo lo sugiere la IA solo mientras el reporte siga siendo el genérico de voz
          ...(parche.asunto ? { tipo: r.tipo } : {}),
        }).eq("id", rep.id);
        res.listos++;
      } catch (e) {
        console.error("reporte-desde-voz servidor", rep.id, e);
        if (e instanceof ErrorIA) await registrarFalloIA(svc, rep.usuario_id, "reporte-desde-voz", e, MODEL);
        // N25 — se reintenta; lo ya transcrito se guarda para no pagar la transcripción dos veces.
        await svc.from("reportes_usuario").update({
          ...trasFalloVoz(rep.voz_intentos), ...(transcripcion ? { voz_transcripcion: transcripcion } : {}),
        }).eq("id", rep.id);
        res.fallos++;
      }
    }
    return json({ ok: true, modo, ...res });
  }

  // ── Modo cliente (JWT) ───────────────────────────────────────────────────
  if (!ANTHROPIC_API_KEY) return json({ ok: false, error: "El resumen con IA no está configurado.", error_code: "ia_no_configurada" }, 503);
  const authHeader = req.headers.get("Authorization") ?? "";
  if (!authHeader.replace("Bearer ", "")) return json({ ok: false, error: "No autenticado", error_code: "no_auth" }, 401);
  const userClient = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { global: { headers: { Authorization: authHeader } } });
  const { data: userData } = await userClient.auth.getUser();
  const userId = userData?.user?.id;
  if (!userId) return json({ ok: false, error: "Sesión inválida", error_code: "sesion_invalida" }, 401);

  const { data: consentOk } = await userClient.schema("sgc").rpc("mi_consentimiento", { p_tipo: "ia" });
  if (!consentOk) {
    return json({
      ok: false, error_code: "sin_consentimiento_ia",
      error: "Para convertir tu voz en un reporte con inteligencia artificial, primero actívalo en Perfil › Privacidad.",
    }, 403);
  }
  const texto = String(payload?.texto ?? "").trim();
  if (!texto) return json({ ok: false, error: "Falta el texto.", error_code: "texto_vacio" }, 400);
  if (await costoHoyUsd(svc) >= TOPE_COSTO_DIA_USD) {
    return json({ ok: false, error_code: "tope_diario", error: "Hoy se alcanzó el límite del resumen automático. Escribe tu reporte o envíalo así: lo completamos después." }, 429);
  }
  try {
    const reporte = await estructurar(svc, userId, texto);
    return json({ ok: true, reporte });
  } catch (e) {
    if (e instanceof ErrorIA) {
      await registrarFalloIA(svc, userId, "reporte-desde-voz", e, MODEL);
      return json(cuerpoErrorIA(e), 502);
    }
    throw e;
  }
}, construirCors));
