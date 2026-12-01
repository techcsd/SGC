// ED20 — emisor de correo con proveedor de respaldo (Resend primario, Brevo secundario).
// Regla: se conmuta al siguiente proveedor SOLO por causas del proveedor (cuota, 5xx/429/red, llave
// inválida). Un error de contenido (422 destinatario inválido, etc.) NO conmuta: reenviar no lo arregla.
// Llaves solo en Vault: Resend vía sgc.get_resend_api_key(), el resto vía sgc.get_correo_api_key(proveedor).
// Si no hay llave del secundario, se comporta exactamente como antes (solo Resend).
import { ajustarCorreoResend } from "./entorno.ts";
import { clasificarErrorResend } from "./resend-cuota.ts";

export type ProveedorCorreo = "resend" | "brevo";
export interface AdjuntoCorreo { filename: string; content: string } // content = base64
export interface Correo {
  from: string;
  to: string[];
  bcc?: string[];
  subject: string;
  html?: string;
  text?: string;
  attachments?: AdjuntoCorreo[];
}
export type ClaseError = "cuota" | "transitorio" | "llave" | "contenido";
export interface ResultadoCorreo {
  ok: boolean;
  proveedor?: ProveedorCorreo; // proveedor que lo entregó (ok) o el último que falló
  clase?: ClaseError;
  cuota?: "cuota_mensual" | "cuota_diaria";
  status?: number;
  texto?: string;
  intentos: { proveedor: ProveedorCorreo; ok: boolean; clase?: ClaseError; status?: number }[];
}

// deno-lint-ignore no-explicit-any
type SB = any;

/** Clasifica una respuesta de proveedor. Pura y testeable. */
export function clasificarRespuesta(
  proveedor: ProveedorCorreo, status: number, texto: string,
): { clase: ClaseError; cuota?: "cuota_mensual" | "cuota_diaria" } {
  if (proveedor === "resend") {
    const q = clasificarErrorResend(texto);
    if (q !== "otro") return { clase: "cuota", cuota: q };
  } else if (status === 402 || /quota|credits|limit (has been )?reached|not yet activated|account.*(suspended|blocked)/i.test(texto)) {
    return { clase: "cuota", cuota: /day|daily/i.test(texto) ? "cuota_diaria" : "cuota_mensual" };
  }
  if (status === 0 || status === 429 || status >= 500) return { clase: "transitorio" };
  if (status === 401 || status === 403) return { clase: "llave" };
  return { clase: "contenido" };
}

/** Separa «Nombre <correo@x>» en {name,email}. */
export function parsearRemitente(from: string): { name?: string; email: string } {
  const m = /^\s*(.*?)\s*<([^>]+)>\s*$/.exec(from);
  return m ? { name: m[1].replace(/^"|"$/g, "") || undefined, email: m[2].trim() } : { email: from.trim() };
}

// Cortacircuitos en memoria por isolate: un proveedor que falló por cuota/llave se salta unos minutos.
const abierto = new Map<ProveedorCorreo, number>();
const CORTACIRCUITO_MS = 10 * 60_000;
export function _reiniciarCortacircuitos() { abierto.clear(); }

async function llamarResend(key: string, c: Correo): Promise<{ status: number; texto: string }> {
  try {
    const res = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
      body: JSON.stringify({
        from: c.from, to: c.to, subject: c.subject,
        ...(c.html ? { html: c.html } : {}), ...(c.text ? { text: c.text } : {}), ...(c.bcc?.length ? { bcc: c.bcc } : {}),
        ...(c.attachments?.length ? { attachments: c.attachments } : {}),
      }),
    });
    return { status: res.status, texto: res.ok ? "" : await res.text() };
  } catch (e) { return { status: 0, texto: String(e) }; }
}

async function llamarBrevo(key: string, c: Correo, remitente: string): Promise<{ status: number; texto: string }> {
  try {
    const s = parsearRemitente(remitente);
    const res = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: { "api-key": key, "Content-Type": "application/json", accept: "application/json" },
      body: JSON.stringify({
        sender: s, to: c.to.map((email) => ({ email })), subject: c.subject,
        ...(c.html ? { htmlContent: c.html } : {}), ...(c.text ? { textContent: c.text } : {}),
        ...(c.bcc?.length ? { bcc: c.bcc.map((email) => ({ email })) } : {}),
        ...(c.attachments?.length ? { attachment: c.attachments.map((a) => ({ name: a.filename, content: a.content })) } : {}),
      }),
    });
    return { status: res.status, texto: res.ok ? "" : await res.text() };
  } catch (e) { return { status: 0, texto: String(e) }; }
}

async function llave(sb: SB, p: ProveedorCorreo): Promise<string | null> {
  try {
    const { data } = p === "resend" ? await sb.rpc("get_resend_api_key") : await sb.rpc("get_correo_api_key", { p_proveedor: p });
    return typeof data === "string" && data ? data : null;
  } catch { return null; }
}

async function orden(sb: SB): Promise<ProveedorCorreo[]> {
  let csv = "resend,brevo";
  try {
    const { data } = await sb.from("parametros").select("valor").eq("clave", "correo_proveedores_orden").maybeSingle();
    if (data?.valor) csv = String(data.valor);
  } catch { /* default */ }
  const out = csv.split(",").map((s) => s.trim()).filter((s): s is ProveedorCorreo => s === "resend" || s === "brevo");
  return out.length ? out : ["resend"];
}

/** Aviso interno (no por correo) a Tecnología. Best-effort. */
async function avisarTecnologia(sb: SB, titulo: string, mensaje: string): Promise<void> {
  try {
    const { data } = await sb.rpc("usuarios_con_modulo", { p_modulo: "tecnologia" });
    for (const u of (data ?? []) as { id?: string; usuario_id?: string }[]) {
      const id = u.usuario_id ?? u.id;
      if (id) await sb.rpc("notificar", { p_usuario: id, p_tipo: "correo_proveedor", p_titulo: titulo, p_mensaje: mensaje, p_ruta: "/tecnologia" });
    }
  } catch { /* nunca bloquea */ }
}

/**
 * Envía un correo por la cadena de proveedores. `remitenteBrevo` (opcional) es el remitente verificado en Brevo
 * (por defecto env BREVO_FROM_EMAIL, o el mismo `from`).
 */
export async function enviarCorreo(sb: SB, correo: Correo, opts: { remitenteBrevo?: string } = {}): Promise<ResultadoCorreo> {
  const c = ajustarCorreoResend({ ...correo }) as Correo; // dev: redirige destinatarios
  const res: ResultadoCorreo = { ok: false, intentos: [] };
  const proveedores = await orden(sb);
  let intentoAlguno = false;
  for (const p of proveedores) {
    if ((abierto.get(p) ?? 0) > Date.now()) continue;
    const k = await llave(sb, p);
    if (!k) continue;
    intentoAlguno = true;
    const r = p === "resend"
      ? await llamarResend(k, c)
      : await llamarBrevo(k, c, opts.remitenteBrevo ?? Deno.env.get("BREVO_FROM_EMAIL") ?? c.from);
    if (r.status >= 200 && r.status < 300) {
      res.intentos.push({ proveedor: p, ok: true });
      res.ok = true; res.proveedor = p;
      if (p !== proveedores[0]) await avisarTecnologia(sb, "Correo: respaldo activo", `Los correos están saliendo por ${p} porque ${proveedores[0]} no está disponible.`);
      return res;
    }
    const cl = clasificarRespuesta(p, r.status, r.texto);
    res.intentos.push({ proveedor: p, ok: false, clase: cl.clase, status: r.status });
    Object.assign(res, { proveedor: p, clase: cl.clase, cuota: cl.cuota, status: r.status, texto: r.texto });
    if (cl.clase === "contenido") return res; // reenviar por otro proveedor no lo arregla
    if (cl.clase === "cuota" || cl.clase === "llave") abierto.set(p, Date.now() + CORTACIRCUITO_MS);
  }
  if (!intentoAlguno) { res.clase = "llave"; res.texto = "sin_clave_correo"; }
  else await avisarTecnologia(sb, "Correo: fallan todos los proveedores", "Ningún proveedor de correo pudo enviar. Los correos quedan en espera.");
  return res;
}

/**
 * Compatibilidad para edges que antes hacían fetch directo a Resend: acepta el mismo cuerpo
 * ({from,to,bcc,subject,html,text,attachments}) y devuelve algo con la forma {ok,status,text()} del Response.
 */
export async function enviarCompat(
  sb: SB, body: { from: string; to: string | string[]; bcc?: string | string[]; subject: string; html?: string; text?: string; attachments?: AdjuntoCorreo[] },
): Promise<{ ok: boolean; status: number; proveedor?: ProveedorCorreo; text: () => Promise<string> }> {
  const arr = (v?: string | string[]) => (v === undefined ? undefined : Array.isArray(v) ? v : [v]);
  const r = await enviarCorreo(sb, { ...body, to: arr(body.to)!, bcc: arr(body.bcc) });
  return { ok: r.ok, status: r.ok ? 200 : (r.status ?? 502), proveedor: r.proveedor, text: () => Promise.resolve(r.texto ?? "") };
}
