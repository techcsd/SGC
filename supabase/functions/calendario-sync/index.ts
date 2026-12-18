import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { GoogleTokenError, tokenGoogle } from "../_shared/google-token.ts";
import {
  canalPorVencer, clasificarErrorApi, clasificarErrorToken, decidirVentana, esCorreoEmpresa, mapearEvento,
  MENSAJE_ERROR_SYNC, MENSAJE_SIN_PERMISO, minutosMinimosEntreSync, type FilaEvento,
} from "../_shared/calendario-reglas.ts";

// ============================================================================
// EK2 — Espejo SOLO LECTURA del Google Calendar de cada persona (calendario.readonly,
// delegación de dominio, `sub` = el correo de la persona). Nunca escribe en Google.
//
// Autenticación:
//   · `x-sync-secret` (= INFRA_SYNC_SECRET): modos 'cron' (respaldo cada 5 min), 'usuario'
//     (lo llama calendario-webhook con {usuario_id}) y 'renovar' (canales push por vencer).
//   · JWT de usuario: modo 'ahora' — sincroniza SOLO a quien llama.
// El detalle técnico va al log; a la persona solo llega un mensaje en español sin jerga.
// ============================================================================

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SUPABASE_ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");
const SA_JSON = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");
const API = "https://www.googleapis.com/calendar/v3";
const URL_WEBHOOK = Deno.env.get("CALENDARIO_WEBHOOK_URL") ?? `${SUPABASE_URL}/functions/v1/calendario-webhook`;

const PRESUPUESTO_MS = 100_000;     // tiempo máximo de una pasada del cron (la edge corta a ~150 s)
const LOTE = 40;                    // cuentas por pasada
const CONCURRENCIA = 4;
const MAX_PAGINAS = 20;             // 20 × 250 = 5000 eventos por cuenta y pasada
const ANTIRREBOTE_AHORA_S = 20;     // 'ahora' repetido antes de esto devuelve lo ya sincronizado
const REINTENTO_CANAL_H = 6;        // si Google rechaza crear el canal, se reintenta pasado este tiempo

// deno-lint-ignore no-explicit-any
type Any = any;
// deno-lint-ignore no-explicit-any
type Svc = any;

interface Cuenta {
  usuario_id: string; email: string | null; estado: string; sync_token: string | null;
  canal_id: string | null; canal_recurso: string | null; canal_token: string | null;
  canal_expira: string | null; ultimo_sync: string | null;
}
interface Resultado { usuario_id: string; estado: string; eventos?: number; borrados?: number; canal?: string }

const COLS = "usuario_id,email,estado,sync_token,canal_id,canal_recurso,canal_token,canal_expira,ultimo_sync";

async function marcar(svc: Svc, uid: string, patch: Record<string, unknown>) {
  const { error } = await svc.from("calendario_cuentas").update(patch).eq("usuario_id", uid);
  if (error) console.error("calendario-sync: no se pudo actualizar la cuenta", uid, error.message);
}

async function llamarGoogle(url: URL, token: string): Promise<{ ok: boolean; status: number; json: Any }> {
  const r = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
  const json = await r.json().catch(() => ({}));
  return { ok: r.ok, status: r.status, json };
}

/** Pagina events.list. Devuelve los items y el nextSyncToken, o el fallo clasificable. */
async function listar(token: string, cuenta: Cuenta, forzarCompleta: boolean) {
  const v = decidirVentana(forzarCompleta ? null : cuenta.sync_token);
  const items: Any[] = [];
  let pageToken: string | undefined;
  let nextSyncToken: string | undefined;
  for (let pagina = 0; pagina < MAX_PAGINAS; pagina++) {
    const u = new URL(`${API}/calendars/primary/events`);
    u.searchParams.set("singleEvents", "true");
    u.searchParams.set("showDeleted", "true");
    u.searchParams.set("maxResults", "250");
    if (v.tipo === "incremental") u.searchParams.set("syncToken", v.syncToken);
    else { u.searchParams.set("timeMin", v.timeMin); u.searchParams.set("timeMax", v.timeMax); }
    if (pageToken) u.searchParams.set("pageToken", pageToken);
    const r = await llamarGoogle(u, token);
    if (!r.ok) return { fallo: { status: r.status, razon: r.json?.error?.errors?.[0]?.reason ?? r.json?.error?.status ?? null }, ventana: v };
    items.push(...(r.json.items ?? []));
    pageToken = r.json.nextPageToken;
    nextSyncToken = r.json.nextSyncToken ?? nextSyncToken;
    if (!pageToken) return { items, nextSyncToken, ventana: v };
  }
  // Demasiados eventos para una pasada: se guarda lo leído pero sin token (la próxima será completa).
  return { items, nextSyncToken: undefined, ventana: v };
}

async function guardar(svc: Svc, uid: string, items: Any[], completa: Ventana_Completa | null) {
  const filas: FilaEvento[] = [];
  const borrar: string[] = [];
  const vistos = new Set<string>();
  for (const ev of items) {
    const m = mapearEvento(ev, uid);
    if (m.accion === "guardar") { filas.push(m.fila); vistos.add(m.fila.google_id); }
    else if (m.accion === "borrar") borrar.push(m.google_id);
  }
  // Una misma pasada puede traer el mismo id dos veces: gana la última versión.
  const unicas = [...new Map(filas.map((f) => [f.google_id, f])).values()];
  for (let i = 0; i < unicas.length; i += 200) {
    const { error } = await svc.from("calendario_eventos").upsert(unicas.slice(i, i + 200), { onConflict: "usuario_id,google_id" });
    if (error) throw new Error(`upsert: ${error.message}`);
  }
  let borrados = 0;
  for (let i = 0; i < borrar.length; i += 100) {
    const { error, count } = await svc.from("calendario_eventos").delete({ count: "exact" }).eq("usuario_id", uid).in("google_id", borrar.slice(i, i + 100));
    if (error) throw new Error(`delete: ${error.message}`);
    borrados += count ?? 0;
  }
  // Sincronización completa: lo que está en la ventana y Google ya no devuelve, se borra (p. ej. tras un 410).
  if (completa) {
    const { data: existentes } = await svc.from("calendario_eventos").select("google_id")
      .eq("usuario_id", uid).gte("inicio", completa.timeMin).lt("inicio", completa.timeMax).limit(10000);
    const sobran = ((existentes ?? []) as { google_id: string }[]).map((e) => e.google_id).filter((g) => !vistos.has(g));
    for (let i = 0; i < sobran.length; i += 100) {
      const { error, count } = await svc.from("calendario_eventos").delete({ count: "exact" }).eq("usuario_id", uid).in("google_id", sobran.slice(i, i + 100));
      if (error) throw new Error(`delete-barrido: ${error.message}`);
      borrados += count ?? 0;
    }
  }
  return { guardados: unicas.length, borrados };
}
type Ventana_Completa = { timeMin: string; timeMax: string };

// ── Canal push (events.watch) ─────────────────────────────────────────────────────────
async function detenerCanal(token: string, id: string, recurso: string) {
  try {
    await fetch(`${API}/channels/stop`, {
      method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ id, resourceId: recurso }),
    });
  } catch (e) { console.error("calendario-sync: channels.stop falló (se ignora)", e instanceof Error ? e.message : e); }
}

/** Crea (o renueva) el canal de notificaciones. Si Google lo rechaza, no pasa nada: queda el respaldo de 5 min. */
async function asegurarCanal(svc: Svc, token: string, c: Cuenta, renovar: boolean): Promise<string> {
  const hayCanal = !!c.canal_id && !!c.canal_recurso;
  const venceYa = canalPorVencer(c.canal_expira);
  if (hayCanal && !venceYa && !renovar) return "vigente";
  // Sin canal y con un rechazo reciente: respetar el reintento diferido (canal_expira hace de marcador).
  if (!hayCanal && c.canal_expira && new Date(c.canal_expira).getTime() > Date.now()) return "diferido";
  const nuevoId = crypto.randomUUID();
  const nuevoToken = crypto.randomUUID() + crypto.randomUUID();
  const r = await fetch(`${API}/calendars/primary/events/watch`, {
    method: "POST", headers: { Authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ id: nuevoId, type: "web_hook", address: URL_WEBHOOK, token: nuevoToken }),
  });
  const j = await r.json().catch(() => ({}));
  if (!r.ok) {
    console.error(`calendario-sync: events.watch rechazado (${r.status}) para ${c.usuario_id}:`, JSON.stringify(j?.error ?? j).slice(0, 200));
    if (!hayCanal) await marcar(svc, c.usuario_id, { canal_expira: new Date(Date.now() + REINTENTO_CANAL_H * 3_600_000).toISOString() });
    return "rechazado";
  }
  await marcar(svc, c.usuario_id, {
    canal_id: j.id ?? nuevoId, canal_recurso: j.resourceId ?? null, canal_token: nuevoToken,
    canal_expira: j.expiration ? new Date(Number(j.expiration)).toISOString() : null,
  });
  // El canal viejo se cierra DESPUÉS de tener el nuevo (sin hueco de notificaciones).
  if (hayCanal) await detenerCanal(token, c.canal_id!, c.canal_recurso!);
  return renovar && hayCanal ? "renovado" : "creado";
}

// ── Sincronización de una cuenta ──────────────────────────────────────────────────────
async function sincronizar(svc: Svc, c: Cuenta, opts: { renovarCanal?: boolean; soloCanal?: boolean } = {}): Promise<Resultado> {
  const uid = c.usuario_id;
  if (!esCorreoEmpresa(c.email)) {
    await marcar(svc, uid, { estado: "no_empresa", ultimo_error: null });
    return { usuario_id: uid, estado: "no_empresa" };
  }
  if (!SA_JSON) return { usuario_id: uid, estado: c.estado };

  let token: string;
  try {
    token = await tokenGoogle({ saJson: SA_JSON, subject: c.email! });
  } catch (e) {
    const codigo = e instanceof GoogleTokenError ? e.codigo : "desconocido";
    console.error(`calendario-sync: token rechazado (${codigo}) para ${uid}`);
    const v = clasificarErrorToken(codigo);
    if (v.cual === "sin_permiso") { await marcar(svc, uid, { estado: "sin_permiso", ultimo_error: MENSAJE_SIN_PERMISO }); return { usuario_id: uid, estado: "sin_permiso" }; }
    await marcar(svc, uid, { estado: "error", ultimo_error: MENSAJE_ERROR_SYNC });
    return { usuario_id: uid, estado: "error" };
  }

  if (opts.soloCanal) {
    const canal = await asegurarCanal(svc, token, c, !!opts.renovarCanal);
    return { usuario_id: uid, estado: c.estado, canal };
  }

  let forzar = false;
  for (let intento = 0; intento < 2; intento++) {
    const r = await listar(token, c, forzar);
    if ("fallo" in r && r.fallo) {
      const v = clasificarErrorApi(r.fallo);
      console.error(`calendario-sync: events.list ${r.fallo.status} (${r.fallo.razon ?? "-"}) para ${uid}`);
      if (v.cual === "resync" && intento === 0) {
        await marcar(svc, uid, { sync_token: null });
        c.sync_token = null; forzar = true; continue;
      }
      if (v.cual === "sin_permiso") { await marcar(svc, uid, { estado: "sin_permiso", ultimo_error: MENSAJE_SIN_PERMISO }); return { usuario_id: uid, estado: "sin_permiso" }; }
      await marcar(svc, uid, { estado: "error", ultimo_error: MENSAJE_ERROR_SYNC });
      return { usuario_id: uid, estado: "error" };
    }
    const completa = r.ventana.tipo === "completa" ? { timeMin: r.ventana.timeMin, timeMax: r.ventana.timeMax } : null;
    // Si la lectura se cortó por tamaño no hay token y no se puede barrer (faltarían eventos).
    const barrer = completa && r.nextSyncToken ? completa : null;
    let g: { guardados: number; borrados: number };
    try {
      g = await guardar(svc, uid, r.items!, barrer);
    } catch (e) {
      console.error(`calendario-sync: guardar falló para ${uid}:`, e instanceof Error ? e.message : e);
      await marcar(svc, uid, { estado: "error", ultimo_error: MENSAJE_ERROR_SYNC });
      return { usuario_id: uid, estado: "error" };
    }
    await marcar(svc, uid, {
      estado: "conectado", ultimo_sync: new Date().toISOString(), ultimo_error: null,
      ...(r.nextSyncToken ? { sync_token: r.nextSyncToken } : { sync_token: null }),
    });
    const canal = await asegurarCanal(svc, token, c, !!opts.renovarCanal).catch((e) => {
      console.error("calendario-sync: canal falló (se ignora):", e instanceof Error ? e.message : e); return "error";
    });
    return { usuario_id: uid, estado: "conectado", eventos: g.guardados, borrados: g.borrados, canal };
  }
  return { usuario_id: uid, estado: "error" };
}

async function enLotes<T, R>(lista: T[], n: number, limiteMs: number, f: (x: T) => Promise<R>): Promise<R[]> {
  const fin = Date.now() + limiteMs;
  const out: R[] = [];
  let i = 0;
  await Promise.all(Array.from({ length: n }, async () => {
    while (i < lista.length && Date.now() < fin) {
      const x = lista[i++];
      try { out.push(await f(x)); } catch (e) { console.error("calendario-sync: fallo inesperado en una cuenta:", e instanceof Error ? e.message : e); }
    }
  }));
  return out;
}

Deno.serve(edgeSeguro({ nombre: "calendario-sync" }, async (req: Request) => {
  const cors = construirCors(req);
  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const body = await req.json().catch(() => ({})) as { modo?: string; usuario_id?: string };

  const secreto = req.headers.get("x-sync-secret");
  const esServicio = !!secreto && secreto === Deno.env.get("INFRA_SYNC_SECRET");

  // ── Servicio: cron / usuario / renovar ──
  if (esServicio) {
    if (!SA_JSON) return json({ ok: false, motivo: "no_configurado" });
    if (body.modo === "usuario") {
      if (!body.usuario_id) return json({ error: "Falta usuario_id" }, 400);
      const { data } = await svc.from("calendario_cuentas").select(COLS).eq("usuario_id", body.usuario_id).maybeSingle();
      if (!data) return json({ ok: false, motivo: "sin_cuenta" }, 404);
      return json({ ok: true, resultado: await sincronizar(svc, data as Cuenta) });
    }
    if (body.modo === "renovar") {
      const limite = new Date(Date.now() + 36 * 3_600_000).toISOString();
      // Por vencer, o conectadas sin canal cuyo reintento diferido ya pasó.
      const { data } = await svc.from("calendario_cuentas").select(COLS).eq("estado", "conectado")
        .or(`and(canal_id.not.is.null,canal_expira.lt.${limite}),and(canal_id.is.null,or(canal_expira.is.null,canal_expira.lt.${new Date().toISOString()}))`)
        .limit(200);
      const res = await enLotes((data ?? []) as Cuenta[], CONCURRENCIA, PRESUPUESTO_MS, (c) => sincronizar(svc, c, { renovarCanal: !!c.canal_id, soloCanal: true }));
      return json({ ok: true, modo: "renovar", cuentas: res.length, canales: res.reduce((a: Record<string, number>, r) => { const k = r.canal ?? "-"; a[k] = (a[k] ?? 0) + 1; return a; }, {}) });
    }
    if (body.modo === "cron" || !body.modo) {
      const { data } = await svc.from("calendario_cuentas").select(COLS).in("estado", ["pendiente", "conectado", "error"])
        .ilike("email", "%@constructorasd.com").order("ultimo_sync", { ascending: true, nullsFirst: true }).limit(200);
      const ahora = Date.now();
      const tocan = ((data ?? []) as Cuenta[]).filter((c) => {
        if (!c.ultimo_sync) return true;
        const canalVigente = !!c.canal_id && !!c.canal_expira && new Date(c.canal_expira).getTime() > ahora;
        return ahora - new Date(c.ultimo_sync).getTime() >= minutosMinimosEntreSync(canalVigente) * 60_000;
      }).slice(0, LOTE);
      const res = await enLotes(tocan, CONCURRENCIA, PRESUPUESTO_MS, (c) => sincronizar(svc, c));
      const por = res.reduce((a: Record<string, number>, r) => { a[r.estado] = (a[r.estado] ?? 0) + 1; return a; }, {});
      return json({ ok: true, modo: "cron", procesadas: res.length, pendientes_de_pasada: tocan.length - res.length, por_estado: por });
    }
    return json({ error: "Modo no válido" }, 400);
  }

  // ── Usuario autenticado: 'ahora' (solo a sí mismo) ──
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "No autorizado" }, 401);
  const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { db: { schema: "sgc" }, global: { headers: { Authorization: auth } } });
  const { data: ud, error: ue } = await sb.auth.getUser();
  if (ue || !ud?.user) return json({ error: "Sesión inválida" }, 401);
  const { error: oauthErr } = await sb.rpc("rechazar_si_cliente_oauth");
  if (oauthErr) {
    if (oauthErr.code === "42501") return json({ error: "Esta acción no está permitida desde un conector externo (Claude)." }, 403);
    console.error("calendario-sync: rechazar_si_cliente_oauth falló:", oauthErr);
    return json({ error: "No se pudo verificar el origen de la sesión." }, 500);
  }
  if (!SA_JSON) return json({ conectado: false, motivo: "no_configurado", mensaje: "El calendario aún no está conectado. Avísale a Tecnología." });
  const { data: cuenta } = await svc.from("calendario_cuentas").select(COLS).eq("usuario_id", ud.user.id).maybeSingle();
  if (!cuenta) return json({ conectado: false, motivo: "sin_cuenta", mensaje: "Tu cuenta no tiene calendario de Google conectado." });
  const c = cuenta as Cuenta;
  if (c.ultimo_sync && c.estado === "conectado" && Date.now() - new Date(c.ultimo_sync).getTime() < ANTIRREBOTE_AHORA_S * 1000) {
    return json({ conectado: true, estado: c.estado, ultimo_sync: c.ultimo_sync, reciente: true });
  }
  const r = await sincronizar(svc, c);
  const { data: est } = await svc.from("calendario_cuentas").select("estado,ultimo_sync,ultimo_error").eq("usuario_id", ud.user.id).maybeSingle();
  return json({ conectado: r.estado === "conectado", estado: r.estado, ultimo_sync: est?.ultimo_sync ?? null, mensaje: r.estado === "conectado" ? null : (est?.ultimo_error ?? null) });
}));
