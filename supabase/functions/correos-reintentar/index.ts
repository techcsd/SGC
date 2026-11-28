import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { ajustarCorreoResend } from "../_shared/entorno.ts";
import { envRequerido } from "../_shared/env.ts";
import { clasificarErrorResend } from "../_shared/resend-cuota.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";

// EB-10 — pg_cron (x-sync-secret), cada hora: reintenta los correos «en espera» por cuota de Resend.
// Si Resend sigue sin cuota, corta el lote (no gasta intentos de todos); si otro error, cuenta el intento.
function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

Deno.serve(edgeSeguro({ nombre: "correos-reintentar" }, async (req) => {
  if (req.method !== "POST") return json({ error: "Metodo no permitido" }, 405);
  const secret = req.headers.get("x-sync-secret");
  if (!secret || secret !== Deno.env.get("INFRA_SYNC_SECRET")) return json({ error: "No autorizado." }, 401);

  const body = await req.json().catch(() => ({}));
  const dry = body?.dry === true;
  const sb = createClient(envRequerido("SUPABASE_URL"), Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, { db: { schema: "sgc" } });
  const { data: apiKey } = await sb.rpc("get_resend_api_key");
  const from = Deno.env.get("NOTIFICATIONS_FROM_EMAIL") ?? (Deno.env.get("NOTIF_REDIRECT_TO") ? "notificaciones@resend.dev" : null);
  if (!apiKey || !from) return json({ ok: false, motivo: "sin_clave_o_remitente" });

  const { data: pm } = await sb.from("parametros").select("valor").eq("clave", "correos_espera_max_intentos").maybeSingle();
  const maxIntentos = Number(pm?.valor) || 48;
  const { data: filas, error } = await sb.from("correos_en_espera").select("*").eq("estado", "en_espera").order("created_at").limit(40);
  if (error) throw new Error(error.message);

  let enviados = 0, descartados = 0, cortado = false;
  for (const f of filas ?? []) {
    if (dry) continue;
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
      body: JSON.stringify(ajustarCorreoResend({ from, to: f.destinos, subject: f.asunto, html: f.html })),
    });
    if (res.ok) {
      await sb.from("correos_en_espera").update({ estado: "enviado", enviado_en: new Date().toISOString(), intentos: f.intentos + 1, ultimo_intento: new Date().toISOString() }).eq("id", f.id);
      await sb.from("notif_entregas").update({ estado: "enviada", motivo: null }).eq("estado", "en_espera").eq("titulo", f.asunto).eq("tipo", f.tipo);
      enviados++;
      continue;
    }
    const cuota = clasificarErrorResend(await res.text());
    if (cuota !== "otro") { cortado = true; break; }
    const intentos = f.intentos + 1;
    const descartar = intentos >= maxIntentos;
    await sb.from("correos_en_espera").update({ intentos, ultimo_intento: new Date().toISOString(), estado: descartar ? "descartado" : "en_espera" }).eq("id", f.id);
    if (descartar) descartados++;
  }
  return json({ ok: true, revisados: filas?.length ?? 0, enviados, descartados, cortado_por_cuota: cortado, dry });
}));
