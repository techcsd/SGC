import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { iguales } from "../_shared/calendario-reglas.ts";

// ============================================================================
// EK2 — Receptor de notificaciones push de Google Calendar (events.watch).
// Público (verify_jwt=false): la autenticidad la da el token del canal, que solo conocen Google
// y calendario_cuentas.canal_token. Responde 200 YA y dispara la sincronización de esa persona
// en segundo plano (calendario-sync, modo 'usuario'). Nunca devuelve detalle: ante lo dudoso, 200
// sin hacer nada (para que Google no reintente en bucle) salvo token inválido (403).
//   X-Goog-Channel-ID · X-Goog-Channel-Token · X-Goog-Resource-State ('sync' | 'exists' | 'not_exists')
// ============================================================================

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return new Response("ok", { status: 200 });
  const canalId = req.headers.get("x-goog-channel-id");
  const token = req.headers.get("x-goog-channel-token");
  const estado = req.headers.get("x-goog-resource-state");
  if (!canalId || !token) return new Response("ok", { status: 200 });

  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const { data } = await svc.from("calendario_cuentas").select("usuario_id, canal_token").eq("canal_id", canalId).maybeSingle();
  // Canal desconocido (p. ej. uno viejo ya renovado): se ignora con 200.
  if (!data) return new Response("ok", { status: 200 });
  if (!iguales(token, data.canal_token as string | null)) return new Response("forbidden", { status: 403 });

  // 'sync' es el saludo inicial del canal: no hay cambios que traer.
  if (estado === "exists") {
    const tarea = fetch(`${SUPABASE_URL}/functions/v1/calendario-sync`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-sync-secret": Deno.env.get("INFRA_SYNC_SECRET") ?? "" },
      body: JSON.stringify({ modo: "usuario", usuario_id: data.usuario_id }),
    }).then((r) => r.text()).catch((e) => console.error("calendario-webhook: no se pudo disparar la sincronización:", e instanceof Error ? e.message : e));
    // @ts-ignore — EdgeRuntime existe en el runtime de Supabase Edge Functions.
    if (typeof EdgeRuntime !== "undefined") EdgeRuntime.waitUntil(tarea);
  }
  return new Response("ok", { status: 200 });
});
