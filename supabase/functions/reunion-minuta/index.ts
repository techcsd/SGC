import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { envRequerido } from "../_shared/env.ts";
import { enviarCorreo, esCorreoEntregable } from "../_shared/correo.ts";
import { construirPdfMinuta } from "./pdf.ts";

// EK4 — Envía la MINUTA (acta aprobada) por correo a los participantes y al organizador, con el PDF adjunto.
// Solo el organizador (o admin) y solo con el acta ya aprobada. Marca `reunion_actas.enviada_at` ÚNICAMENTE si el correo salió.
// Reenviar es seguro: no crea tareas ni cambia estados (eso lo hace reunion_acta_aprobar).

// deno-lint-ignore no-explicit-any
type Any = any;
const esc = (t: string) => String(t ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c] as string));
const fechaDO = (iso: string) => new Date(iso).toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" });
const lista = (v: unknown): string[] => (Array.isArray(v) ? v.map((x) => String(x)).filter(Boolean) : []);

function base64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

Deno.serve(async (req: Request) => {
  const cors = construirCors(req);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "No autorizado." }, 401);

  const caller = createClient(envRequerido("SUPABASE_URL"), envRequerido("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: auth } }, db: { schema: "sgc" } });
  const { data: u } = await caller.auth.getUser();
  if (!u?.user) return json({ error: "No autorizado." }, 401);
  const { reunion_id } = await req.json().catch(() => ({}));
  if (!reunion_id) return json({ error: "Falta la reunión." }, 400);

  const svc = createClient(envRequerido("SUPABASE_URL"), envRequerido("SUPABASE_SERVICE_ROLE_KEY"), { db: { schema: "sgc" } });
  const { data: reu } = await svc.from("reuniones").select("id, titulo, inicio, organizador_id, proyectos:proyecto_id(nombre)").eq("id", reunion_id).maybeSingle();
  if (!reu) return json({ error: "No se encontró la reunión." }, 404);
  const { data: esAdmin } = await caller.rpc("is_admin");
  if (reu.organizador_id !== u.user.id && !esAdmin) return json({ error: "Solo quien organiza la reunión puede enviar la minuta." }, 403);

  const { data: acta } = await svc.from("reunion_actas").select("resumen, analisis, aprobada_at, aprobada_por").eq("reunion_id", reunion_id).maybeSingle();
  if (!acta?.aprobada_at) return json({ error: "Primero hay que aprobar el acta." }, 409);

  const fromConfigurado = Deno.env.get("NOTIFICATIONS_FROM_EMAIL");
  if (!fromConfigurado && !Deno.env.get("NOTIF_REDIRECT_TO")) {
    return json({ error: "El correo todavía no está configurado. Ya avisamos a Tecnología.", codigo: "remitente_no_configurado" }, 500);
  }
  const from = fromConfigurado ?? "notificaciones@resend.dev";

  const { data: parts } = await svc.from("reunion_participantes").select("usuario_id, nombre_externo, usuarios:usuario_id(nombre, email)").eq("reunion_id", reunion_id);
  const { data: org } = await svc.from("usuarios").select("nombre, email").eq("id", reu.organizador_id).maybeSingle();
  const { data: aprob } = acta.aprobada_por ? await svc.from("usuarios").select("nombre").eq("id", acta.aprobada_por).maybeSingle() : { data: null };
  const { data: acuerdos } = await svc.from("reunion_acuerdos").select("texto, fecha, responsable:responsable_id(nombre)").eq("reunion_id", reunion_id).order("created_at");

  const nombres = [...new Set((parts ?? []).map((p: Any) => p.usuarios?.nombre ?? p.nombre_externo).filter(Boolean))] as string[];
  const correos = [...new Set([...(parts ?? []).map((p: Any) => p.usuarios?.email), org?.email].filter((e): e is string => esCorreoEntregable(e)))];
  if (!correos.length) return json({ error: "Ningún participante tiene un correo válido para recibir la minuta.", codigo: "sin_destinatarios" }, 422);

  const an: Any = acta.analisis ?? {};
  const obra = (reu as Any).proyectos?.nombre ?? null;
  const pdf = await construirPdfMinuta({
    titulo: reu.titulo, fecha: fechaDO(reu.inicio), obra, organizador: org?.nombre ?? "—", participantes: nombres,
    resumen: acta.resumen ?? an.resumen_corto ?? "",
    acuerdos: (acuerdos ?? []).map((a: Any) => ({ texto: a.texto, responsable: a.responsable?.nombre ?? null, fecha: a.fecha ?? null })),
    decisiones: lista(an.decisiones), riesgos: lista(an.riesgos), preguntasAbiertas: lista(an.preguntas_abiertas), aprobadaPor: aprob?.nombre ?? null,
  });

  const filasAcuerdos = (acuerdos ?? []).map((a: Any) => `<li>${esc(a.texto)} <span style="color:#6b7280">— ${esc(a.responsable?.nombre ?? "sin responsable")}${a.fecha ? `, para el ${esc(a.fecha)}` : ""}</span></li>`).join("");
  const html = `<div style="font-family:Arial,sans-serif;max-width:560px;color:#1f2937">
    <h2 style="margin:0 0 4px">Minuta: ${esc(reu.titulo)}</h2>
    <p style="margin:0 0 12px;color:#6b7280">${esc(fechaDO(reu.inicio))}${obra ? ` · ${esc(obra)}` : ""}</p>
    <p>${esc(acta.resumen ?? an.resumen_corto ?? "").replace(/\n/g, "<br>")}</p>
    ${filasAcuerdos ? `<h3>Acuerdos</h3><ul>${filasAcuerdos}</ul>` : ""}
    <p style="color:#6b7280;font-size:13px">Adjuntamos la minuta completa en PDF. Las tareas de los acuerdos con responsable ya están en el SGC.</p></div>`;

  const nombreArchivo = `Minuta - ${reu.titulo}`.replace(/[^\w\s.-]/g, "").trim().slice(0, 80) + ".pdf";
  const envio = await enviarCorreo(svc, { from, to: correos, subject: `Minuta: ${reu.titulo}`, html, attachments: [{ filename: nombreArchivo, content: base64(pdf) }] },
    { clase: "accionable", tipo: "reunion_minuta" });

  if (!envio.ok) {
    await caller.rpc("report_app_error", {
      p_error_type: "other", p_message: `reunion-minuta: ${envio.clase ?? ""} ${envio.texto ?? ""}`.slice(0, 500), p_stack: null, p_context: { reunion_id },
      p_device_brand: "edge", p_device_model: "reunion-minuta", p_os_version: "deno", p_app_version: null, p_platform: "web", p_source: "web",
    }).then(() => undefined, () => undefined);
    return json({ error: "No se pudo enviar la minuta por correo. Ya avisamos a Tecnología; puedes reintentar con «Reenviar minuta».", codigo: "envio_fallido" }, 502);
  }
  await svc.from("reunion_actas").update({ enviada_at: new Date().toISOString() }).eq("reunion_id", reunion_id);
  return json({ ok: true, enviados: correos.length });
});
