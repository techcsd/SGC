// _shared/alertas.ts — DB2. Envío de alertas por correo (canal primario,
// mismo patrón que check-domains/check-subscriptions: Resend vía
// sgc.get_resend_api_key(), destinatarios INFRA_ALERT_EMAILS o el módulo
// tecnologia) + Telegram como canal EXTRA opcional (no hay integración
// Telegram real en este repo todavía — docs/SGC-CSI-MOD-01-monitoreo-
// infraestructura.md la deja "opcional, sin token"; esto implementa
// exactamente eso: si no hay TELEGRAM_BOT_TOKEN/TELEGRAM_ALERT_CHAT_ID, se
// omite en silencio, nunca bloquea el correo).
//
// Usado por wa-ingest (`evento` con nivel alerta/critico) y wa-extract
// (latido del listener, presupuesto de tokens agotado).

import { enviarCorreo } from "./correo.ts";
import { esDev } from "./entorno.ts";

// deno-lint-ignore no-explicit-any
type SB = any;

function esc(s: string): string {
  return s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

async function destinatariosAlerta(sb: SB): Promise<string[]> {
  const cfg = (Deno.env.get("INFRA_ALERT_EMAILS") ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (cfg.length) return cfg;
  const { data } = await sb.rpc("usuarios_con_modulo", { p_modulo: "tecnologia" });
  return [...new Set(((data ?? []) as { email: string }[]).map((u) => u.email).filter(Boolean))];
}

async function enviarCorreoAlerta(sb: SB, asunto: string, html: string): Promise<void> {
  try {
    const to = await destinatariosAlerta(sb);
    if (!to.length) return;
    const from = Deno.env.get("NOTIFICATIONS_FROM_EMAIL") ?? "notificaciones@resend.dev";
    // ED20 — por la cadena de proveedores (Resend → respaldo).
    await enviarCorreo(sb, { from, to, subject: asunto, html }, { clase: "critico", tipo: "alerta_infra" });
  } catch (e) {
    console.error("[alertas] correo falló:", e);
  }
}

async function enviarTelegramAlerta(texto: string): Promise<void> {
  const token = Deno.env.get("TELEGRAM_BOT_TOKEN");
  const chatId = Deno.env.get("TELEGRAM_ALERT_CHAT_ID");
  if (!token || !chatId) return; // canal opcional, sin configurar todavía — no-op
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text: texto }),
    });
  } catch (e) {
    console.error("[alertas] Telegram falló:", e);
  }
}

/** Tope diario de correos de alerta de infraestructura (EI11). */
export const TOPE_ALERTAS_DIA = 20;

export async function enviarAlerta(sb: SB, opts: {
  nivel: "alerta" | "critico";
  titulo: string;
  detalleHtml: string;
  detalleTexto: string;
  /** Clave estable (p. ej. host + causa) para el registro del tope diario. */
  clave?: string;
}): Promise<void> {
  // EI11 — en dev NO se manda correo ni Telegram de infraestructura (el spam de fin de semana salía también de dev,
  // redirigido a Tecnología con [DEV → …]); solo queda el registro en wa_eventos. Se reactiva con ALERTAS_DEV=1.
  if (esDev() && Deno.env.get("ALERTAS_DEV") !== "1") return;
  const prefijo = opts.nivel === "critico" ? "🔴 CRÍTICO" : "🟠 ALERTA";
  const asunto = `${prefijo} — ${opts.titulo}`;
  // EI11 — tope global: máx. TOPE_ALERTAS_DIA correos/día; el resto se acumula y sale en un resumen al día siguiente.
  try {
    const { data: puede } = await sb.rpc("alerta_infra_puede_enviar", { p_clave: opts.clave ?? opts.titulo, p_asunto: asunto, p_tope: TOPE_ALERTAS_DIA });
    if (puede === false) return;
  } catch (e) {
    console.error("[alertas] no se pudo consultar el tope (se envía igual):", e);
  }
  await Promise.all([
    enviarCorreoAlerta(sb, asunto, `<h2>${esc(opts.titulo)}</h2>${opts.detalleHtml}`),
    enviarTelegramAlerta(`${asunto}
${opts.detalleTexto}`),
  ]);
}

/** EI11 — un solo resumen con las alertas que no salieron por el tope de días anteriores. */
export async function enviarResumenPendientes(sb: SB): Promise<number> {
  if (esDev() && Deno.env.get("ALERTAS_DEV") !== "1") return 0;
  const { data } = await sb.rpc("alerta_infra_tomar_pendientes");
  const filas = (data ?? []) as { clave: string; asunto: string | null; creado_en: string }[];
  if (!filas.length) return 0;
  const lista = filas.slice(0, 50).map((f) => `<li>${esc(f.asunto ?? f.clave)} <small>(${esc(f.creado_en)})</small></li>`).join("");
  await enviarCorreoAlerta(
    sb,
    `🟠 ALERTA — Resumen: ${filas.length} alertas de infraestructura retenidas por el tope diario`,
    `<h2>Resumen de alertas retenidas</h2><p>Ayer se alcanzó el tope de ${TOPE_ALERTAS_DIA} correos de alerta. Estas ${filas.length} quedaron en espera:</p><ul>${lista}</ul>`,
  );
  return filas.length;
}
