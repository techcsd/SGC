// AF7 — send-push: envía notificaciones push (FCM) a los device tokens de una
// lista de usuarios. Invocada server-to-server por sgc.send_push (pg_net) con el
// secreto compartido `infra_sync_secret` (patrón Y17). No-op si faltan las
// credenciales FCM (env FCM_SERVICE_ACCOUNT_JSON), igual que Resend/Vault.
//
// Android: FCM nativo. iOS PWA: Web Push tiene límites (sólo con app instalada en
// iOS 16.4+); el fallback es la notificación in-app (sgc.notificaciones) que ya
// se inserta en paralelo. Web: tokens FCM web opcionales.
import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";
import { puedeEnviarPush } from "../_shared/entorno.ts";
import { envRequerido } from "../_shared/env.ts";
import { filtrarPorProducto, normalizarPreferencia, type PreferenciaMensajes } from "../_shared/push-producto.ts";

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

// CK10 — canal de Android por defecto para avisos y mensajes. HIGH + sonido +
// vibración + pantalla bloqueada (lo crea la app, PROMPT-91). Constante única: el
// mismo id tiene que estar en el manifiesto/MainActivity de la app. NO cambiar el
// nombre sin migrar el canal de la app (un canal no sube de importancia tras crearse).
const CANAL_AVISOS = "avisos_csd_v2";

// ── OAuth2 access token desde el service account (FCM HTTP v1) ───────────────
function pemToArrayBuffer(pem: string): ArrayBuffer {
  const b64 = pem.replace(/-----BEGIN PRIVATE KEY-----/, "")
    .replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const bin = atob(b64);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}
function b64url(data: Uint8Array | string): string {
  const bytes = typeof data === "string" ? new TextEncoder().encode(data) : data;
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function getAccessToken(sa: { client_email: string; private_key: string }): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: "RS256", typ: "JWT" };
  const claim = {
    iss: sa.client_email,
    scope: "https://www.googleapis.com/auth/firebase.messaging",
    aud: "https://oauth2.googleapis.com/token",
    iat: now,
    exp: now + 3600,
  };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claim))}`;
  const key = await crypto.subtle.importKey(
    "pkcs8", pemToArrayBuffer(sa.private_key),
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = new Uint8Array(await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(unsigned)));
  const jwt = `${unsigned}.${b64url(sig)}`;

  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: `grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer&assertion=${jwt}`,
  });
  const data = await res.json();
  if (!data.access_token) throw new Error("No se pudo obtener access_token de Google");
  return data.access_token as string;
}

// CO17 — Web Push (VAPID) para PWAs instaladas (iPhone principalmente; también
// Android Chrome si algún día se instala así). Canal independiente de FCM: corre
// siempre, tenga o no el usuario tokens FCM. No-op si faltan las llaves VAPID.
async function enviarWebPush(
  // deno-lint-ignore no-explicit-any
  supabase: any,
  userIds: string[],
  titulo: string | undefined,
  cuerpo: string | undefined,
  dataStr: Record<string, string>,
  logEntrega: (usuario_id: string | null, destino: string, estado: string, motivo: string | null) => void,
  // EK3c — deja solo las suscripciones del producto que corresponde a este aviso.
  // deno-lint-ignore no-explicit-any
  filtrar: (subs: any[]) => any[] = (x) => x,
): Promise<{ sent: number; failed: number }> {
  const pub = Deno.env.get("VAPID_PUBLIC_KEY");
  const priv = Deno.env.get("VAPID_PRIVATE_KEY");
  const subject = Deno.env.get("VAPID_SUBJECT") || "mailto:tecnologia@constructorasd.com";
  if (!pub || !priv) return { sent: 0, failed: 0 }; // VAPID aún no configurado — no bloquea FCM.

  let { data: subs } = await supabase
    .from("push_suscripciones_web")
    .select("id, endpoint, p256dh, auth, usuario_id, producto")
    .in("usuario_id", userIds)
    .eq("activa", true);
  subs = subs ? filtrar(subs) : subs;
  if (!subs || subs.length === 0) return { sent: 0, failed: 0 };

  webpush.setVapidDetails(subject, pub, priv);
  const payload = JSON.stringify({
    title: titulo ?? "SGC",
    body: cuerpo ?? "",
    url: dataStr["ruta"] || "/",
  });

  let sent = 0, failed = 0;
  const muertas: string[] = [];
  for (const s of subs) {
    const short = s.endpoint.slice(-16);
    try {
      await webpush.sendNotification(
        { endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } },
        payload,
      );
      sent++;
      logEntrega(s.usuario_id, `webpush:…${short}`, "enviada", null);
      await supabase.from("push_suscripciones_web").update({ ultimo_ok_at: new Date().toISOString() }).eq("id", s.id);
    } catch (e) {
      failed++;
      const status = (e as { statusCode?: number }).statusCode;
      const muerta = status === 404 || status === 410;
      if (muerta) muertas.push(s.id);
      logEntrega(s.usuario_id, `webpush:…${short}`, "fallida", muerta ? "suscripcion_vencida" : `error:${status ?? "desconocido"}`);
    }
  }
  if (muertas.length) {
    await supabase.from("push_suscripciones_web").update({ activa: false }).in("id", muertas);
  }
  return { sent, failed };
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204 });

  const secret = req.headers.get("x-sync-secret");
  if (!secret || secret !== Deno.env.get("INFRA_SYNC_SECRET")) {
    return json({ error: "No autorizado." }, 401);
  }

  const { user_ids, titulo, cuerpo, data, tipo } = await req.json().catch(() => ({}));
  if (!Array.isArray(user_ids) || user_ids.length === 0) {
    return json({ skipped: true, reason: "Sin destinatarios." });
  }

  const supabase = createClient(
    envRequerido("SUPABASE_URL"),
    Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!,
    { db: { schema: "sgc" } },
  );

  // BF4 — traza de entrega: acumula filas y las inserta al final (best-effort).
  const traza: Record<string, unknown>[] = [];
  const short = (tok: string) => (tok ? tok.slice(0, 12) + "…" : "");
  const logEntrega = (usuario_id: string | null, destino: string, estado: string, motivo: string | null) =>
    traza.push({ canal: "push", usuario_id, tipo: tipo ?? null, titulo: titulo ?? null, destino, estado, motivo });
  const flushTraza = async () => {
    if (traza.length) { try { await supabase.from("notif_entregas").insert(traza); } catch (_) { /* noop */ } }
  };

  const dataStr: Record<string, string> = {};
  for (const [k, v] of Object.entries(data ?? {})) dataStr[k] = v == null ? "" : String(v);

  // CO17 — Web Push corre SIEMPRE en paralelo a FCM (canal independiente: un
  // usuario puede tener solo suscripción Web Push, solo FCM, o ambos).
  // EK3c — con dos apps (CSD App y CSD Chat) cada aviso llega a UNA: los mensajes a CSD Chat si la
  // persona lo tiene (o lo eligió), los demás avisos siguen en CSD App / web. Ver _shared/push-producto.ts.
  const prefs = new Map<string, PreferenciaMensajes>();
  if (tipo === "mensaje") {
    const { data: ags } = await supabase.from("agente_personal").select("usuario_id, ajustes").in("usuario_id", user_ids);
    for (const a of ags ?? []) prefs.set(a.usuario_id, normalizarPreferencia(a.ajustes?.avisos_mensajes_en));
  }
  const { data: todosTokens } = await supabase
    .from("device_tokens")
    .select("token, plataforma, usuario_id, producto")
    .in("usuario_id", user_ids)
    .eq("activo", true);
  const { data: todasSubs } = await supabase
    .from("push_suscripciones_web").select("usuario_id, producto").in("usuario_id", user_ids).eq("activa", true);
  const todosDispositivos = [...(todosTokens ?? []), ...(todasSubs ?? [])];
  // deno-lint-ignore no-explicit-any
  const filtrar = (lista: any[]) => filtrarPorProducto(tipo, lista, prefs, todosDispositivos);

  const webPushResultado = await enviarWebPush(supabase, user_ids, titulo, cuerpo, dataStr, logEntrega, filtrar);

  const tokens = todosTokens ? filtrar(todosTokens) : todosTokens;

  if (!tokens || tokens.length === 0) {
    // BF4 — cada usuario sin dispositivo deja su traza (diagnóstico "no me llegó").
    for (const uid of user_ids) logEntrega(uid, "", "omitida", "sin_dispositivo_fcm");
    await flushTraza();
    return json({
      skipped: true, reason: "Sin device tokens FCM activos.",
      webpush: webPushResultado,
    });
  }

  const saRaw = Deno.env.get("FCM_SERVICE_ACCOUNT_JSON");
  if (!saRaw) {
    // Credenciales FCM pendientes de Xaviel — el in-app ya cubre la entrega.
    for (const t of tokens) logEntrega(t.usuario_id, short(t.token), "omitida", "fcm_apagado");
    await flushTraza();
    return json({
      skipped: true, reason: "FCM no configurado (FCM_SERVICE_ACCOUNT_JSON).", tokens: tokens.length,
      webpush: webPushResultado,
    });
  }

  let sa: { client_email: string; private_key: string; project_id: string };
  try {
    sa = JSON.parse(saRaw);
  } catch {
    return json({ error: "FCM_SERVICE_ACCOUNT_JSON inválido.", webpush: webPushResultado }, 500);
  }

  let accessToken: string;
  try {
    accessToken = await getAccessToken(sa);
  } catch (e) {
    return json({ error: `OAuth FCM falló: ${e instanceof Error ? e.message : e}`, webpush: webPushResultado }, 500);
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${sa.project_id}/messages:send`;

  // AL6 — canal de Android dedicado para alarmas de alta prioridad (despertador).
  // Si el payload trae data.channel_id (p. ej. 'alarma_inspeccion') o data.alarma,
  // se adjunta a android.notification para que suene como alarma en Android 8+.
  const channelId = dataStr["channel_id"] || (dataStr["alarma"] === "true" ? "alarma_inspeccion" : "");
  const esAlarma = channelId === "alarma_inspeccion" || dataStr["alarma"] === "true";

  // CK10 — los mensajes y los trabajos de chofer deben SONAR y ser "time-sensitive"
  // (iOS atraviesa el modo concentración). El resto suena igual, prioridad alta.
  const timeSensitive = tipo === "mensaje" ||
    /(^|_)(trabajo|apoyo|conduce_firma|transferencia|chofer)/.test(String(tipo ?? ""));

  let sent = 0, failed = 0;
  const dead: string[] = [];
  for (const t of tokens) {
    // BU1 F2.3 — en dev el push está apagado salvo tokens en PUSH_ALLOWLIST.
    if (!puedeEnviarPush(t.token)) { logEntrega(t.usuario_id, short(t.token), "omitida", "dev_push_off"); continue; }
    // CK10 — push normal: SIEMPRE fija canal (avisos_csd_v2) + sonido + vibración +
    // prioridad alta + visible en pantalla bloqueada. Antes solo se ponía channel_id si
    // venía en data → Android caía a un canal por defecto que, si quedó en importancia
    // baja (fábricas Transsion/Samsung, o el usuario lo silenció), dejaba el aviso MUDO.
    const androidNotification = esAlarma
      ? {
          channel_id: channelId || "alarma_inspeccion",
          notification_priority: "PRIORITY_MAX",
          default_sound: true,
          visibility: "PUBLIC",
        }
      : {
          channel_id: channelId || CANAL_AVISOS,
          notification_priority: "PRIORITY_HIGH",
          sound: "default",
          default_vibrate_timings: true,
          visibility: "PUBLIC",
        };
    // AL6-fix — la ALARMA dominical va DATA-ONLY (sin `notification`): así la app
    // (CsdMessagingService) la recibe en background y dispara la alarma full-screen
    // NATIVA (despertador) aunque esté cerrada. Con `notification` el sistema la
    // pintaría él mismo y NO llamaría al servicio en background. El título/cuerpo
    // viajan en `data` para que la alarma nativa muestre la placa. El resto de
    // pushes conservan `notification` (las pinta el sistema, sin abrir la app).
    const dataPayload = esAlarma
      ? { ...dataStr, titulo: titulo ?? "", cuerpo: cuerpo ?? "" }
      : dataStr;
    const message = {
      message: {
        token: t.token,
        ...(esAlarma ? {} : { notification: { title: titulo ?? "SGC", body: cuerpo ?? "" } }),
        data: dataPayload,
        android: {
          priority: "high",
          // La alarma va data-only (la pinta la app); el resto lleva su canal/sonido.
          ...(esAlarma ? {} : { notification: androidNotification }),
        },
        // CK10 — iOS: sonido por defecto siempre; "time-sensitive" para mensajes y
        // trabajos de chofer (atraviesa el modo concentración). La alarma mantiene lo suyo.
        ...(esAlarma ? {} : {
          apns: {
            headers: timeSensitive ? { "apns-priority": "10" } : {},
            payload: {
              aps: {
                sound: "default",
                ...(timeSensitive ? { "interruption-level": "time-sensitive" } : {}),
              },
            },
          },
        }),
      },
    };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { Authorization: `Bearer ${accessToken}`, "Content-Type": "application/json" },
      body: JSON.stringify(message),
    });
    if (res.ok) { sent++; logEntrega(t.usuario_id, short(t.token), "enviada", null); }
    else {
      failed++;
      const muerto = res.status === 404 || res.status === 400;
      if (muerto) dead.push(t.token); // token inválido/expirado
      logEntrega(t.usuario_id, short(t.token), "fallida", muerto ? "token_vencido" : `error:${res.status}`);
    }
  }

  // Limpia tokens muertos.
  if (dead.length) {
    await supabase.from("device_tokens").update({ activo: false }).in("token", dead);
  }

  await flushTraza();
  return json({
    ok: true,
    sent: sent + webPushResultado.sent,
    failed: failed + webPushResultado.failed,
    cleaned: dead.length,
    webpush: webPushResultado,
  });
});
