import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { enviarCorreo } from "../_shared/correo.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";

// EB-10 / ED20 — pg_cron (x-sync-secret), cada 15 min: reintenta los correos «en espera» por la cadena de
// proveedores (Resend → Brevo). Si ninguno tiene cuota, corta el lote (no gasta intentos de todos); si otro
// error, cuenta el intento. Drena con tope por corrida para no disparar spam al activarse el respaldo.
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
  const from = Deno.env.get("NOTIFICATIONS_FROM_EMAIL") ?? (Deno.env.get("NOTIF_REDIRECT_TO") ? "notificaciones@resend.dev" : null);
  if (!from) return json({ ok: false, motivo: "sin_remitente" });

  const { data: pm } = await sb.from("parametros").select("clave,valor").in("clave", ["correos_espera_max_intentos", "correos_espera_por_corrida"]);
  const par = (k: string) => Number((pm ?? []).find((p: { clave: string }) => p.clave === k)?.valor);
  const maxIntentos = par("correos_espera_max_intentos") || 48;
  const tope = par("correos_espera_por_corrida") || 40;
  const { data: filas, error } = await sb.from("correos_en_espera").select("*").eq("estado", "en_espera").order("created_at").limit(tope);
  if (error) throw new Error(error.message);

  let enviados = 0, descartados = 0, cortado = false;
  const porProveedor: Record<string, number> = {};
  for (const f of filas ?? []) {
    if (dry) continue;
    const r = await enviarCorreo(sb, { from, to: f.destinos, subject: f.asunto, html: f.html }, { clase: "accionable", tipo: f.tipo });
    if (r.ok) {
      const ahora = new Date().toISOString();
      await sb.from("correos_en_espera").update({ estado: "enviado", enviado_en: ahora, intentos: f.intentos + 1, ultimo_intento: ahora }).eq("id", f.id);
      await sb.from("notif_entregas").update({ estado: "enviada", motivo: null, proveedor: r.proveedor }).eq("estado", "en_espera").eq("titulo", f.asunto).eq("tipo", f.tipo);
      enviados++;
      porProveedor[r.proveedor!] = (porProveedor[r.proveedor!] ?? 0) + 1;
      continue;
    }
    if (r.clase === "cuota" || r.clase === "transitorio" || r.clase === "llave") { cortado = true; break; }
    const intentos = f.intentos + 1;
    const descartar = intentos >= maxIntentos;
    await sb.from("correos_en_espera").update({ intentos, ultimo_intento: new Date().toISOString(), estado: descartar ? "descartado" : "en_espera" }).eq("id", f.id);
    if (descartar) descartados++;
  }
  return json({ ok: true, revisados: filas?.length ?? 0, enviados, por_proveedor: porProveedor, descartados, cortado_por_proveedor: cortado, dry });
}));
