import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { corsHeaders } from "../_shared/cors.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";
import { agenteFrenado } from "../_shared/agente-pausa.ts";
import { ErrorClaude, extraerJson, llamarClaude, MODELO_WA_DEFECTO } from "../_shared/claude.ts";
import { enviarCorreo } from "../_shared/correo.ts";
import { construirPdfSecciones, type SeccionPdf } from "../_shared/pdf-recap.ts";
import { comparacionConstante, enviarTextoWhatsapp, normalizarTelefono, type GraphConfig } from "../_shared/whatsapp.ts";
import {
  cuandoTexto, punto, decidirEntrega, decidirInsistencia, desdeDePregunta, horaElegida, inicioDiaRD, nombreEnPregunta,
  NO_PERMISO, parsearRecordatorio, pareceRecordatorio, partesRD, puedeUsarIA, rdAUtc, reporteDebido, reportesDePlantillas,
  respuestaDesdeHechos, siguienteRepeticion, sumarDiasFecha, sumarHorasLaborables, textoSinIA, tiposDePregunta,
  vigenciaInformeMs, type Repetir, type TipoInforme,
} from "../_shared/agente-personal-reglas.ts";
import {
  mdAHtml, mdDia, mdEquipo, mdManana, mdSemana, resumenCorto, tituloInforme, sinNovedadManana, sinNovedadDia, type DatosInforme, type FilaEquipo,
  type ItemAgenda, type ItemEntrega,
} from "../_shared/agente-personal-informes.ts";
import { tarjetaEquipo, tarjetaInforme, type Tarjeta } from "../_shared/agente-tarjeta.ts";

// ============================================================================
// EK2/EK4 (PROMPT-174) — Motor de los agentes personales. Dos modos, ambos con x-sync-secret:
//   {"modo":"motor"}                  cron cada 5 min (solo con la familia 'agentes_personales' activa)
//   {"modo":"chat","mensaje_id":"…"}  la persona le escribió a «Mi agente» (lo dispara un trigger de BD)
// y uno con sesión de usuario:
//   {"modo":"pdf_url","informe_id"}   URL firmada del PDF de «Mi semana» (solo su dueño)
//
// Autonomía: SOLO recordar, avisar, preguntar, insistir, responder con hechos permitidos y armar reportes.
// Todo es idempotente (cada acción deja una marca en BD antes de no repetirse) y determinista primero;
// la IA solo interpreta lenguaje natural y redacta la respuesta del chat, con consentimiento y tope diario.
// Repetición de recordatorios: al enviar uno que repite se CREA una fila nueva (ref rep:<id>:<epoch>) y la
// enviada queda `enviado`; así «Hecho» sobre el aviso de hoy no mata la serie.
// ============================================================================

// deno-lint-ignore no-explicit-any
type Any = any;

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");
const ANTHROPIC_API_KEY = Deno.env.get("ANTHROPIC_API_KEY");
const MODELO = Deno.env.get("AGENTE_PERSONAL_MODEL") ?? Deno.env.get("ASSISTANT_MODEL") ?? MODELO_WA_DEFECTO;
const PRECIO_IN = 1.0 / 1_000_000; // Haiku 4.5 (USD/token), mismo criterio que leer-recibo
const PRECIO_OUT = 5.0 / 1_000_000;
const WHATSAPP_TOKEN = Deno.env.get("WHATSAPP_TOKEN");
const WHATSAPP_PHONE_NUMBER_ID = Deno.env.get("WHATSAPP_PHONE_NUMBER_ID");
const WHATSAPP_GRAPH_VERSION = Deno.env.get("WHATSAPP_GRAPH_VERSION") ?? "v26.0";
const FROM_EMAIL = Deno.env.get("NOTIFICATIONS_FROM_EMAIL") ?? "notificaciones@resend.dev";
const RUTA_AGENTE = "/mi-agente";
const BUCKET_PDF = "reportes";
const MAX_INFORMES_POR_CORRIDA = 25;
const MAX_RECORDATORIOS_POR_PERSONA = 5;

const svc: Any = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" }, auth: { persistSession: false } });

function json(body: unknown, status = 200, req?: Request) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...(req ? corsHeaders(req) : {}) } });
}
const iso = (d: Date) => d.toISOString();
const MS_MIN = 60_000;

// ── Contexto de la corrida ────────────────────────────────────────────────────────────────
interface Persona {
  id: string; nombre: string; email: string | null; ajustes: Any; pausado: boolean;
  actividad: string | null; roles: { id: number; codigo: string; nombre: string }[]; plantillas: Any[];
}
interface Ctx { ahora: Date; agenteId: string | null; personas: Map<string, Persona>; conv: Map<string, string>; cuenta: Record<string, number>; todas?: Map<string, Persona> }

const contar = (ctx: Ctx, k: string, n = 1) => { ctx.cuenta[k] = (ctx.cuenta[k] ?? 0) + n; };

async function evento(ctx: Ctx, tipo: string, estado: "observando" | "trabajando" | "error", resumen: string, ev: Record<string, unknown> = {}) {
  if (!ctx.agenteId) return;
  await svc.from("agente_eventos").insert({ agente_id: ctx.agenteId, tipo, estado, resumen: resumen.slice(0, 300), evidencia_json: ev }).then(() => {}, () => {});
}

async function cargarPersonas(ids?: string[], incluirPausados = false): Promise<Map<string, Persona>> {
  let q = svc.from("agente_personal")
    .select("usuario_id, ajustes, pausado, usuarios!inner(nombre, email, activo, es_prueba, ultima_actividad_web, ultima_actividad_app)")
    .eq("activo", true).eq("usuarios.activo", true).eq("usuarios.es_prueba", false);
  if (ids) q = q.in("usuario_id", ids); else if (!incluirPausados) q = q.eq("pausado", false);
  const { data, error } = await q.limit(3000);
  if (error) throw new Error("personas: " + error.message);
  const rows: Any[] = data ?? [];
  const uids = rows.map((r) => r.usuario_id as string);
  const roles = new Map<string, Persona["roles"]>();
  if (uids.length) {
    const { data: ur } = await svc.from("usuarios_roles").select("usuario_id, rol_id, roles(codigo, nombre)").in("usuario_id", uids).limit(10000);
    for (const r of ur ?? []) {
      const arr = roles.get(r.usuario_id) ?? [];
      arr.push({ id: r.rol_id, codigo: r.roles?.codigo ?? "", nombre: r.roles?.nombre ?? "" });
      roles.set(r.usuario_id, arr);
    }
  }
  const { data: pls } = await svc.from("agente_plantillas_rol").select("*").eq("activo", true);
  const porRol = new Map<number, Any>((pls ?? []).map((p: Any) => [p.rol_id, p]));
  const out = new Map<string, Persona>();
  for (const r of rows) {
    const u = r.usuarios;
    const rs = roles.get(r.usuario_id) ?? [];
    const act = [u.ultima_actividad_web, u.ultima_actividad_app].filter(Boolean).sort().pop() ?? null;
    out.set(r.usuario_id, {
      id: r.usuario_id, nombre: u.nombre ?? "", email: u.email ?? null, ajustes: r.ajustes ?? {}, pausado: !!r.pausado,
      actividad: act, roles: rs, plantillas: rs.map((x) => porRol.get(x.id)).filter(Boolean),
    });
  }
  return out;
}

// ── Entrega al usuario (chat «Mi agente» + campana + push), respetando silencio ───────────
async function conversacionDe(ctx: Ctx, usuario: string): Promise<string | null> {
  const c = ctx.conv.get(usuario);
  if (c) return c;
  // misma lógica que sgc.agente_conversacion_mia(), con service role (no hay auth.uid())
  const { data: ex } = await svc.from("conversaciones")
    .select("id, conversacion_participantes!inner(usuario_id)")
    .eq("tipo", "agente").eq("creado_por", usuario).eq("conversacion_participantes.usuario_id", usuario).limit(1);
  let id: string | undefined = ex?.[0]?.id;
  if (!id) {
    const { data: nueva, error } = await svc.from("conversaciones").insert({ tipo: "agente", nombre: "Mi agente", creado_por: usuario }).select("id").single();
    if (error || !nueva) return null;
    id = nueva.id as string;
    await svc.from("conversacion_participantes").insert({ conversacion_id: id, usuario_id: usuario, rol: "miembro" });
  }
  ctx.conv.set(usuario, id!);
  return id!;
}

async function escribirEnChat(ctx: Ctx, usuario: string, texto: string, tarjeta: Tarjeta | null = null): Promise<boolean> {
  const conv = await conversacionDe(ctx, usuario);
  if (!conv) return false;
  const { error } = await svc.from("mensajes").insert({
    conversacion_id: conv, autor_id: usuario, contenido: texto.slice(0, 4000), tipo: "texto", remitente_agente: true, contenido_informe: tarjeta,
  });
  return !error;
}

interface Aviso {
  tipo: string; titulo: string; texto: string; resumen?: string; ruta?: string;
  urgente?: boolean; vence_at?: string | null; refId?: string; refTipo?: string; soloChat?: boolean; tarjeta?: Tarjeta | null;
}

/** Entrega un aviso a la persona. 'diferido' = silencio y no es crítico: no se tocó nada, se reintenta fuera de él. */
async function entregar(ctx: Ctx, p: Persona, a: Aviso): Promise<"enviado" | "diferido" | "error"> {
  if (decidirEntrega(ctx.ahora, p.ajustes?.silencio, { urgente: a.urgente, vence_at: a.vence_at }) === "diferir") {
    contar(ctx, "diferidos");
    return "diferido";
  }
  const okChat = await escribirEnChat(ctx, p.id, a.texto, a.tarjeta ?? null);
  if (!a.soloChat) {
    const canales = p.ajustes?.canales ?? {};
    const campana = canales.campana !== false, push = canales.push !== false;
    const msg = a.resumen ?? a.texto.slice(0, 200);
    try {
      if (campana && push) {
        await svc.rpc("notificar_usuarios", { p_usuarios: [p.id], p_tipo: a.tipo, p_titulo: a.titulo, p_mensaje: msg, p_ruta: a.ruta ?? RUTA_AGENTE, p_referencia_id: a.refId ?? null, p_referencia_tipo: a.refTipo ?? null });
      } else if (campana) {
        const { data: perm } = await svc.rpc("notif_permitida", { p_usuario: p.id, p_tipo: a.tipo });
        if (perm !== false) await svc.from("notificaciones").insert({ usuario_id: p.id, tipo: a.tipo, titulo: a.titulo, mensaje: msg, ruta: a.ruta ?? RUTA_AGENTE, referencia_id: a.refId ?? null, referencia_tipo: a.refTipo ?? null });
      } else if (push) {
        await svc.rpc("send_push", { p_user_ids: [p.id], p_titulo: a.titulo, p_cuerpo: msg, p_data: { tipo: a.tipo, ruta: a.ruta ?? RUTA_AGENTE }, p_tipo: a.tipo });
      }
    } catch (e) { console.error("agente-personal: notificar", e instanceof Error ? e.message : e); }
  }
  contar(ctx, "mensajes");
  return okChat ? "enviado" : "error";
}

const PIE_RECORDATORIO = "\n\nRespóndeme «hecho», «en 1 hora» o «mañana».";

// ── 1) Entregables: aviso previo y atraso ─────────────────────────────────────────────────
function minutosAvisoPrevio(recordar: unknown): number | null {
  const arr = Array.isArray(recordar) ? recordar : ["-30m", "limite"];
  let min: number | null = null;
  for (const r of arr) {
    const m = /^-(\d+)(m|h)$/.exec(String(r));
    if (m) min = Math.max(min ?? 0, Number(m[1]) * (m[2] === "h" ? 60 : 1));
  }
  return min;
}
const incluyeLimite = (recordar: unknown) => !Array.isArray(recordar) || recordar.includes("limite");

async function avisosEntregables(ctx: Ctx) {
  const ahora = ctx.ahora;
  const { data, error } = await svc.from("agente_entregas")
    .select("id, usuario_id, vence_at, estado, aviso_previo_at, aviso_atraso_at, agente_entregables(nombre, recordar, espera_usuario_id, espera_rol_id)")
    .in("estado", ["pendiente", "atrasado"]).not("vence_at", "is", null)
    .gte("vence_at", iso(new Date(ahora.getTime() - 48 * 3600_000))).lte("vence_at", iso(new Date(ahora.getTime() + 120 * MS_MIN)))
    .or("aviso_previo_at.is.null,aviso_atraso_at.is.null").limit(1000);
  if (error) throw new Error("entregas: " + error.message);
  type Item = { id: string; nombre: string; vence_at: string; critico: boolean; e: Any };
  const porUsuario = new Map<string, { previo: Item[]; atraso: Item[] }>();
  for (const e of (data ?? []) as Any[]) {
    const p = ctx.personas.get(e.usuario_id);
    const ent = e.agente_entregables;
    if (!p || !ent) continue;
    const vence = Date.parse(e.vence_at), mins = (vence - ahora.getTime()) / MS_MIN;
    const g = porUsuario.get(p.id) ?? { previo: [], atraso: [] };
    const previoMin = minutosAvisoPrevio(ent.recordar);
    if (vence > ahora.getTime() && !e.aviso_previo_at && previoMin != null && mins <= previoMin) {
      g.previo.push({ id: e.id, nombre: ent.nombre, vence_at: e.vence_at, critico: mins < 60, e });
    } else if (vence <= ahora.getTime() && !e.aviso_atraso_at && incluyeLimite(ent.recordar)) {
      g.atraso.push({ id: e.id, nombre: ent.nombre, vence_at: e.vence_at, critico: false, e });
    }
    porUsuario.set(p.id, g);
  }
  for (const [uid, g] of porUsuario) {
    const p = ctx.personas.get(uid)!;
    const incluidos = {
      previo: g.previo.filter((i) => decidirEntrega(ahora, p.ajustes?.silencio, { vence_at: i.vence_at }) === "enviar"),
      atraso: g.atraso.filter((i) => decidirEntrega(ahora, p.ajustes?.silencio, {}) === "enviar"),
    };
    if (!incluidos.previo.length && !incluidos.atraso.length) { if (g.previo.length || g.atraso.length) contar(ctx, "diferidos"); continue; }
    const lineas: string[] = [];
    if (incluidos.previo.length) {
      lineas.push("Te recuerdo lo que está por vencer:");
      for (const i of incluidos.previo) lineas.push(`- «${i.nombre}» vence ${punto(cuandoTexto(i.vence_at, ahora))}`);
    }
    if (incluidos.atraso.length) {
      lineas.push(incluidos.previo.length ? "\nY esto ya venció:" : "Esto ya venció y sigue sin entregarse:");
      for (const i of incluidos.atraso) lineas.push(`- «${i.nombre}» venció ${punto(cuandoTexto(i.vence_at, ahora))} Cuando lo registres en el SGC se cierra solo.`);
    }
    const n = incluidos.previo.length + incluidos.atraso.length;
    const r = await entregar(ctx, p, {
      tipo: "agente_entregable", titulo: incluidos.atraso.length ? "Tienes entregas atrasadas" : "Una entrega está por vencer",
      texto: lineas.join("\n"), resumen: `${n} entrega${n === 1 ? "" : "s"} ${incluidos.atraso.length ? "atrasada(s) o por vencer" : "por vencer"}.`,
      vence_at: incluidos.previo[0]?.vence_at ?? null, urgente: false,
    });
    if (r !== "enviado") continue;
    const marca = iso(ahora);
    if (incluidos.previo.length) await svc.from("agente_entregas").update({ aviso_previo_at: marca }).in("id", incluidos.previo.map((i) => i.id));
    if (incluidos.atraso.length) await svc.from("agente_entregas").update({ aviso_atraso_at: marca }).in("id", incluidos.atraso.map((i) => i.id));
    contar(ctx, "avisos_entregables", n);
    // quien espera el entregable también se entera (vía un recordatorio de origen 'entregable': hereda silencio y dedupe)
    for (const i of incluidos.atraso) await avisarAQuienEspera(ctx, p, i);
  }
}

async function avisarAQuienEspera(ctx: Ctx, dueno: Persona, i: { id: string; nombre: string; vence_at: string; e: Any }) {
  const ent = i.e.agente_entregables;
  const esperan = new Set<string>();
  if (ent.espera_usuario_id) esperan.add(ent.espera_usuario_id);
  if (ent.espera_rol_id) for (const q of ctx.personas.values()) if (q.roles.some((r) => r.id === ent.espera_rol_id)) esperan.add(q.id);
  esperan.delete(dueno.id);
  for (const w of [...esperan].slice(0, 20)) {
    if (!ctx.personas.has(w)) continue;
    const ref = `atraso:${i.id}:${w}`;
    const { data: ya } = await svc.from("agente_recordatorios").select("id").eq("usuario_id", w).eq("ref", ref).limit(1);
    if (ya?.length) continue;
    await svc.from("agente_recordatorios").insert({
      usuario_id: w, texto: `${dueno.nombre} aún no entrega «${i.nombre}» (venció ${cuandoTexto(i.vence_at, ctx.ahora)}).`.slice(0, 500),
      cuando: iso(ctx.ahora), origen: "entregable", ref,
    });
  }
}

// ── 2) Recordatorios del calendario (15 min antes) ────────────────────────────────────────
async function recordatoriosCalendario(ctx: Ctx) {
  const ahora = ctx.ahora;
  let eventos: Any[] = [];
  try {
    const { data, error } = await svc.from("calendario_eventos").select("*")
      .gte("inicio", iso(ahora)).lte("inicio", iso(new Date(ahora.getTime() + 125 * MS_MIN))).limit(1000);
    if (error) { contar(ctx, "calendario_no_disponible"); return; } // la tabla aún no existe o cambió: se omite
    eventos = data ?? [];
  } catch { contar(ctx, "calendario_no_disponible"); return; }
  for (const ev of eventos) {
    const p = ctx.personas.get(ev.usuario_id);
    if (!p || ev.todo_el_dia || ev.estado === "cancelado" || !ev.inicio) continue;
    const min = Number(p.ajustes?.recordar_evento_min ?? 15);
    if (!(min > 0)) continue;
    const inicio = new Date(ev.inicio);
    const cuando = new Date(inicio.getTime() - min * MS_MIN);
    if (ahora.getTime() < cuando.getTime()) continue; // todavía no toca
    const ref = `ev:${ev.id}:${Math.floor(inicio.getTime() / 1000)}`;
    const { data: ya } = await svc.from("agente_recordatorios").select("id").eq("usuario_id", p.id).eq("ref", ref).limit(1);
    if (ya?.length) continue;
    const faltan = Math.max(1, Math.round((inicio.getTime() - ahora.getTime()) / MS_MIN));
    const detalle = [ev.lugar ? `en ${ev.lugar}` : "", ev.enlace_meet ? `enlace: ${ev.enlace_meet}` : ""].filter(Boolean).join(" · ");
    const { error } = await svc.from("agente_recordatorios").insert({
      usuario_id: p.id, texto: `En ${faltan} min: ${String(ev.titulo ?? "Evento").slice(0, 200)}${detalle ? ` (${detalle})` : ""}`.slice(0, 500),
      cuando: iso(cuando), origen: "calendario", ref,
    });
    if (!error) contar(ctx, "recordatorios_evento_creados");
  }
}

// ── 3) Recordatorios vencidos ─────────────────────────────────────────────────────────────
async function enviarRecordatorios(ctx: Ctx) {
  const ahora = ctx.ahora;
  const { data, error } = await svc.from("agente_recordatorios").select("*")
    .in("estado", ["pendiente", "pospuesto"]).lte("cuando", iso(ahora)).order("cuando").limit(500);
  if (error) throw new Error("recordatorios: " + error.message);
  const enviadosPorPersona = new Map<string, number>();
  for (const r of (data ?? []) as Any[]) {
    const p = ctx.personas.get(r.usuario_id);
    if (!p) continue;
    // un aviso de evento que llega >20 min tarde ya no sirve (el motor estuvo apagado): se cancela sin molestar
    if (r.origen === "calendario" && ahora.getTime() - Date.parse(r.cuando) > 20 * MS_MIN) {
      await svc.from("agente_recordatorios").update({ estado: "cancelado" }).eq("id", r.id).in("estado", ["pendiente", "pospuesto"]);
      continue;
    }
    if ((enviadosPorPersona.get(p.id) ?? 0) >= MAX_RECORDATORIOS_POR_PERSONA) continue;
    const res = await entregar(ctx, p, {
      tipo: "agente_recordatorio", titulo: r.origen === "calendario" ? "Evento por empezar" : "Recordatorio",
      texto: `Recordatorio: ${r.texto}${PIE_RECORDATORIO}`, resumen: r.texto, refId: r.id, refTipo: "agente_recordatorio",
      urgente: r.origen === "calendario", // eventos: crítico (empiezan en menos de 1 h)
    });
    if (res !== "enviado") continue;
    enviadosPorPersona.set(p.id, (enviadosPorPersona.get(p.id) ?? 0) + 1);
    const sig = siguienteRepeticion(new Date(r.cuando), r.repetir as Repetir | null, ahora);
    if (sig) {
      const ref = `rep:${r.id}:${Math.floor(sig.getTime() / 1000)}`;
      const { data: ya } = await svc.from("agente_recordatorios").select("id").eq("usuario_id", r.usuario_id).eq("ref", ref).limit(1);
      if (!ya?.length) await svc.from("agente_recordatorios").insert({ usuario_id: r.usuario_id, texto: r.texto, cuando: iso(sig), repetir: r.repetir, origen: r.origen === "calendario" ? "usuario" : r.origen, ref, canal: r.canal });
    }
    await svc.from("agente_recordatorios").update({ estado: "enviado", enviado_at: iso(ahora) }).eq("id", r.id);
    contar(ctx, "recordatorios_enviados");
  }
}

// ── 4) Preguntas entre agentes ────────────────────────────────────────────────────────────
interface Solicitud { id: string; de_usuario: string; para_usuario: string; pregunta: string; contexto: Any; estado: string; intentos: number; proximo_intento: string | null; respuesta?: string | null }

async function nombreDe(ctx: Ctx, id: string): Promise<string> {
  const p = ctx.personas.get(id);
  if (p) return p.nombre;
  const { data } = await svc.from("usuarios").select("nombre").eq("id", id).maybeSingle();
  return data?.nombre ?? "Un compañero";
}
/** Persona (aunque su agente esté pausado) para poder avisarle; si no existe agente_personal se arma mínima. */
async function personaPara(ctx: Ctx, id: string): Promise<Persona | null> {
  const ya = ctx.personas.get(id);
  if (ya) return ya;
  const m = await cargarPersonas([id]).catch(() => new Map<string, Persona>());
  const p = m.get(id) ?? null;
  if (p) ctx.personas.set(id, p);
  return p;
}

async function intentarRespuestaAuto(ctx: Ctx, s: Solicitud, nombrePara: string): Promise<string | null> {
  const tipos = tiposDePregunta(s.pregunta);
  if (!tipos.length) return null;
  const desde = desdeDePregunta(s.pregunta, ctx.ahora);
  const { data: hechos } = await svc.from("agente_hechos").select("id, tipo, resumen, ocurrido_at")
    .eq("usuario_id", s.para_usuario).in("tipo", tipos).gte("ocurrido_at", iso(desde)).order("ocurrido_at", { ascending: false }).limit(10);
  const permiso = async (hid: string) => {
    const { data } = await svc.rpc("agente_puede_ver_hecho", { p_viewer: s.de_usuario, p_hecho: hid });
    return data === true;
  };
  let permitidos: Any[] = [];
  let bloqueado = false;
  if (hechos?.length) {
    for (const h of hechos) if (await permiso(h.id)) permitidos.push(h);
    bloqueado = permitidos.length === 0;
  } else {
    // sin hechos en el periodo: el permiso se decide con el último hecho (de cualquier fecha) de ese tipo, para no
    // filtrar con la respuesta «sí hay algo / no hay nada»
    const { data: sonda } = await svc.from("agente_hechos").select("id").eq("usuario_id", s.para_usuario).in("tipo", tipos).order("ocurrido_at", { ascending: false }).limit(1);
    if (!sonda?.length) return null;
    bloqueado = !(await permiso(sonda[0].id));
  }
  if (bloqueado) return NO_PERMISO;
  let entregas: Any[] = [];
  if (!permitidos.length) {
    const { data: en } = await svc.from("agente_entregas").select("estado, vence_at, entregado_at, agente_entregables!inner(nombre, detector)")
      .eq("usuario_id", s.para_usuario).in("agente_entregables.detector", tipos).in("estado", ["pendiente", "atrasado"]).order("vence_at").limit(3);
    entregas = (en ?? []).map((e: Any) => ({ nombre: e.agente_entregables.nombre, estado: e.estado, vence_at: e.vence_at, entregado_at: e.entregado_at }));
  }
  return respuestaDesdeHechos({ nombre: nombrePara, bloqueado: false, permitidos, entregas, ahora: ctx.ahora });
}

async function procesarSolicitud(ctx: Ctx, s: Solicitud): Promise<string> {
  const ahora = ctx.ahora;
  const asker = await personaPara(ctx, s.de_usuario), para = await personaPara(ctx, s.para_usuario);
  if (!asker || !para) return "sin_agente";
  const urgente = s.contexto?.urgente === true;
  // a) ¿se puede contestar sola?
  const auto = await intentarRespuestaAuto(ctx, s, para.nombre);
  if (auto) {
    const r = await entregar(ctx, asker, {
      tipo: "agente_pregunta", titulo: `Respuesta sobre ${para.nombre}`, texto: `Sobre tu pregunta «${s.pregunta}»: ${auto}`, resumen: auto, urgente, refId: s.id, refTipo: "agente_solicitud",
    });
    if (r !== "enviado") return r;
    await svc.from("agente_solicitudes").update({
      estado: "respondida_auto", respuesta: auto, respondida_por: "agente", cerrada_at: iso(ahora), proximo_intento: null,
      contexto: { ...(s.contexto ?? {}), avisado_at: iso(ahora) },
    }).eq("id", s.id).eq("estado", "abierta");
    contar(ctx, "preguntas_respondidas_auto");
    return "respondida_auto";
  }
  // b) insistir (máx. 3) o vencer
  const accion = decidirInsistencia(s, ahora);
  if (accion === "esperar") return "esperar";
  if (accion === "vencer") {
    const r = await entregar(ctx, asker, {
      tipo: "agente_pregunta", titulo: "Tu pregunta no tuvo respuesta",
      texto: `${para.nombre} no respondió tu pregunta «${s.pregunta}» después de ${s.intentos} avisos. Puedes escribirle directamente por el chat.`,
      resumen: `${para.nombre} no respondió tu pregunta.`, urgente, refId: s.id, refTipo: "agente_solicitud",
    });
    if (r !== "enviado") return r;
    await svc.from("agente_solicitudes").update({ estado: "vencida", cerrada_at: iso(ahora), proximo_intento: null, contexto: { ...(s.contexto ?? {}), avisado_at: iso(ahora) } }).eq("id", s.id).eq("estado", "abierta");
    contar(ctx, "preguntas_vencidas");
    return "vencida";
  }
  const n = s.intentos + 1;
  const r = await entregar(ctx, para, {
    tipo: "agente_pregunta", titulo: `${asker.nombre} te hace una pregunta`,
    texto: `${asker.nombre} te pregunta: «${s.pregunta}»${n > 1 ? ` (aviso ${n} de ${3})` : ""}\n\nResponde aquí escribiendo «responde: …» o en Mi agente › Preguntas.`,
    resumen: s.pregunta, urgente, refId: s.id, refTipo: "agente_solicitud",
  });
  if (r !== "enviado") return r;
  await svc.from("agente_solicitudes").update({ intentos: n, proximo_intento: iso(sumarHorasLaborables(ahora, 4)) }).eq("id", s.id).eq("estado", "abierta");
  contar(ctx, "preguntas_enviadas");
  return "preguntada";
}

async function solicitudes(ctx: Ctx) {
  const ahora = ctx.ahora;
  const { data, error } = await svc.from("agente_solicitudes").select("*").eq("estado", "abierta").lte("proximo_intento", iso(ahora)).order("created_at").limit(100);
  if (error) throw new Error("solicitudes: " + error.message);
  for (const s of (data ?? []) as Solicitud[]) await procesarSolicitud(ctx, s).catch((e) => console.error("solicitud", s.id, e instanceof Error ? e.message : e));
  // respondidas por la persona (RPC agente_solicitud_responder): avisar a quien preguntó, una vez
  const { data: resp } = await svc.from("agente_solicitudes").select("*").eq("estado", "respondida").eq("respondida_por", "persona")
    .gte("cerrada_at", iso(new Date(ahora.getTime() - 3 * 86_400_000))).limit(200);
  for (const s of (resp ?? []) as Solicitud[]) {
    if (s.contexto?.avisado_at) continue;
    const asker = await personaPara(ctx, s.de_usuario);
    if (!asker) continue;
    const quien = await nombreDe(ctx, s.para_usuario);
    const r = await entregar(ctx, asker, {
      tipo: "agente_pregunta", titulo: `${quien} respondió tu pregunta`, texto: `${quien} respondió «${s.pregunta}»:\n${s.respuesta}`,
      resumen: String(s.respuesta ?? "").slice(0, 160), urgente: s.contexto?.urgente === true, refId: s.id, refTipo: "agente_solicitud",
    });
    if (r === "enviado") {
      await svc.from("agente_solicitudes").update({ contexto: { ...(s.contexto ?? {}), avisado_at: iso(ahora) } }).eq("id", s.id);
      contar(ctx, "respuestas_avisadas");
    }
  }
}

// ── 5) Informes personales ────────────────────────────────────────────────────────────────
async function traerTodo<T = Any>(fabrica: () => Any, pagina = 1000, tope = 20000): Promise<T[]> {
  const out: T[] = [];
  for (let i = 0; i < tope; i += pagina) {
    const { data, error } = await fabrica().range(i, i + pagina - 1);
    if (error) throw new Error(error.message);
    out.push(...(data ?? []));
    if (!data || data.length < pagina) break;
  }
  return out;
}

async function agendaDe(uid: string, desde: Date, hasta: Date): Promise<ItemAgenda[] | null> {
  try {
    const { data, error } = await svc.from("calendario_eventos").select("*").eq("usuario_id", uid).gte("inicio", iso(desde)).lt("inicio", iso(hasta)).order("inicio").limit(50);
    if (error) return null;
    return (data ?? []).filter((e: Any) => e.estado !== "cancelado").map((e: Any) => ({ titulo: e.titulo ?? "Evento", inicio: e.inicio, lugar: e.lugar ?? null, enlace_meet: e.enlace_meet ?? null }));
  } catch { return null; }
}

const itemEntrega = (e: Any): ItemEntrega => ({ nombre: e.agente_entregables?.nombre ?? "Entrega", estado: e.estado, vence_at: e.vence_at, entregado_at: e.entregado_at, ruta: e.agente_entregables?.ruta ?? null });

async function datosInforme(ctx: Ctx, p: Persona): Promise<DatosInforme> {
  const ahora = ctx.ahora, hoy = partesRD(ahora);
  const ini = rdAUtc(hoy.fecha, "00:00"), fin = rdAUtc(sumarDiasFecha(hoy.fecha, 1), "00:00"), fin2 = rdAUtc(sumarDiasFecha(hoy.fecha, 2), "00:00");
  const SEL = "estado, vence_at, entregado_at, agente_entregables(nombre, ruta)";
  const [hoyE, entH, pend, man, recH, recM, borr, pregs, ag1, ag2] = await Promise.all([
    svc.from("agente_entregas").select(SEL).eq("usuario_id", p.id).gte("vence_at", iso(ini)).lt("vence_at", iso(fin)).limit(60),
    svc.from("agente_entregas").select(SEL).eq("usuario_id", p.id).eq("estado", "entregado").gte("entregado_at", iso(ini)).lt("entregado_at", iso(fin)).limit(60),
    svc.from("agente_entregas").select(SEL).eq("usuario_id", p.id).in("estado", ["pendiente", "atrasado"]).lt("vence_at", iso(fin)).order("vence_at").limit(30),
    svc.from("agente_entregas").select(SEL).eq("usuario_id", p.id).in("estado", ["pendiente", "atrasado"]).gte("vence_at", iso(fin)).lt("vence_at", iso(fin2)).order("vence_at").limit(30),
    svc.from("agente_recordatorios").select("texto, cuando").eq("usuario_id", p.id).in("estado", ["pendiente", "pospuesto"]).gte("cuando", iso(ini)).lt("cuando", iso(fin)).order("cuando").limit(30),
    svc.from("agente_recordatorios").select("texto, cuando").eq("usuario_id", p.id).in("estado", ["pendiente", "pospuesto"]).gte("cuando", iso(fin)).lt("cuando", iso(fin2)).order("cuando").limit(30),
    svc.from("claude_borradores").select("id", { count: "exact", head: true }).eq("usuario_id", p.id).eq("estado", "pendiente").gt("expira_en", iso(ahora)),
    svc.from("agente_solicitudes").select("estado").eq("para_usuario", p.id).gte("created_at", iso(ini)).limit(100),
    agendaDe(p.id, ini, fin), agendaDe(p.id, fin, fin2),
  ]);
  const preg = (pregs.data ?? []) as Any[];
  const d: DatosInforme = {
    nombre: p.nombre, ahora, agendaHoy: ag1, agendaManana: ag2,
    entregasDeHoy: (hoyE.data ?? []).map(itemEntrega), entregadasHoy: (entH.data ?? []).map(itemEntrega),
    pendientes: (pend.data ?? []).map(itemEntrega), entregasManana: (man.data ?? []).map(itemEntrega),
    recordatoriosHoy: recH.data ?? [], recordatoriosManana: recM.data ?? [],
    borradoresPorAprobar: borr.count ?? 0,
    preguntas: {
      recibidas: preg.length, abiertas: preg.filter((x) => x.estado === "abierta").length,
      respondidas: preg.filter((x) => x.estado === "respondida" || x.estado === "respondida_auto").length, hechas: 0,
    },
  };
  d.extras = await extrasPorRol(ctx, p);
  return d;
}

/** EM13c — lo que de verdad le sirve a cada rol. Cada línea con su referencia (RP-00061 / REQ-000195). */
async function extrasPorRol(ctx: Ctx, p: Persona): Promise<{ titulo: string; lineas: string[]; rutas: string[] }[]> {
  const codigos = new Set(p.roles.map((r) => r.codigo));
  const out: { titulo: string; lineas: string[]; rutas: string[] }[] = [];
  try {
    if (codigos.has("admin") || codigos.has("tecnologia")) {
      const { data } = await svc.from("reportes_usuario").select("id, codigo, asunto, estado, created_at").in("estado", ["abierto", "en_progreso"]).order("created_at", { ascending: false }).limit(6);
      const l = (data ?? []).map((r: Any) => `${r.codigo} · ${String(r.asunto).slice(0, 70)}${r.estado === "en_progreso" ? " (en progreso)" : ""}`);
      const base = codigos.has("admin") ? "/admin/reportes?id=" : "/soporte?id=";
      if (l.length) out.push({ titulo: "Tickets de Soporte abiertos", lineas: l, rutas: (data ?? []).map((r: Any) => base + r.id) });
    }
    if (codigos.has("admin") || codigos.has("logistica") || codigos.has("jefe_flota") || codigos.has("guarda_almacen") || codigos.has("coord_compras")) {
      const { data } = await svc.from("solicitudes_material").select("id, folio").eq("estado", "pendiente").lt("created_at", iso(new Date(ctx.ahora.getTime() - 48 * 3600_000))).order("folio").limit(6);
      const l = (data ?? []).map((r: Any) => `REQ-${String(r.folio).padStart(6, "0")} lleva más de 48 h sin atender`);
      if (l.length) out.push({ titulo: "Requisiciones paradas", lineas: l, rutas: (data ?? []).map((r: Any) => "/inventario/requisiciones?req=" + r.id) });
    }
  } catch (e) { console.error("agente-personal: extras", e instanceof Error ? e.message : e); }
  return out;
}

async function datosSemana(ctx: Ctx, p: Persona, d: DatosInforme) {
  const hoy = partesRD(ctx.ahora);
  const lunes = sumarDiasFecha(hoy.fecha, 1 - hoy.isodow);
  const desde = rdAUtc(lunes, "00:00");
  const [ent, hechos, resp] = await Promise.all([
    svc.from("agente_entregas").select("estado").eq("usuario_id", p.id).gte("periodo", lunes).limit(500),
    svc.from("agente_hechos").select("tipo, resumen, ocurrido_at").eq("usuario_id", p.id).gte("ocurrido_at", iso(desde)).order("ocurrido_at").limit(500),
    svc.from("agente_solicitudes").select("id", { count: "exact", head: true }).eq("para_usuario", p.id).in("estado", ["respondida", "respondida_auto"]).gte("cerrada_at", iso(desde)),
  ]);
  const e = (ent.data ?? []) as Any[];
  const por: Record<string, number> = {};
  for (const h of hechos.data ?? []) por[h.tipo] = (por[h.tipo] ?? 0) + 1;
  d.semana = {
    entregadas: e.filter((x) => x.estado === "entregado").length, atrasadas: e.filter((x) => x.estado === "atrasado").length,
    pendientes: e.filter((x) => x.estado === "pendiente").length, hechosPorTipo: por, preguntasResueltas: resp.count ?? 0,
  };
  return { entregas: e, hechos: (hechos.data ?? []) as Any[] };
}

function limpiarPdf(t: string): string { return t.replace(/[^\x20-\x7E -ÿ«»—–…]/g, "").replace(/\s+/g, " "); }

async function pdfSemana(ctx: Ctx, p: Persona, d: DatosInforme, extra: { hechos: Any[] }, periodo: string): Promise<string | null> {
  try {
    const s = d.semana!;
    const secciones: SeccionPdf[] = [
      { titulo: "En numeros", cols: ["Indicador", "Valor"], rows: [["Entregas cumplidas", String(s.entregadas)], ["Entregas atrasadas", String(s.atrasadas)], ["Pendientes al cierre", String(s.pendientes)], ["Preguntas respondidas", String(s.preguntasResueltas)]] },
      { titulo: "Movimientos registrados esta semana", cols: ["Fecha", "Detalle"], rows: extra.hechos.slice(0, 80).map((h) => [new Date(h.ocurrido_at).toLocaleDateString("es-DO", { timeZone: "America/Santo_Domingo" }), limpiar(h.resumen.split("|")[0])]) },
      { titulo: "Para la proxima semana", cols: ["Entregable", "Estado", "Vence"], rows: d.pendientes.concat(d.entregasManana).slice(0, 40).map((e) => [limpiar(e.nombre), e.estado, e.vence_at ? cuandoTexto(e.vence_at, ctx.ahora) : ""]) },
    ];
    const pdf = await construirPdfSecciones({
      tituloPortada: `Mi semana - ${limpiarPdf(p.nombre)}`, subtituloPortada: `Semana al ${periodo} - generado por tu agente personal del SGC`, vacioTexto: "Sin datos.",
    }, secciones.map((x) => ({ ...x, titulo: limpiarPdf(x.titulo), rows: x.rows.map((r) => r.map(limpiarPdf)) })));
    const path = `agente-personal/${p.id}/${periodo}-semana.pdf`;
    const { error } = await svc.storage.from(BUCKET_PDF).upload(path, new Blob([pdf], { type: "application/pdf" }), { upsert: true, contentType: "application/pdf" });
    if (error) { console.error("agente-personal: pdf upload", error.message); return null; }
    return path;
  } catch (e) { console.error("agente-personal: pdf", e instanceof Error ? e.message : e); return null; }
}
const limpiar = limpiarPdf;

/** EM13b — cuentas QA/test que no deben salir en el informe del equipo. */
const esCuentaDePrueba = (q: Persona) => /^qa\b|\btest(eado)?\b/i.test(q.nombre) || /^qa[_-]|@dev\.constructorasd\.local$/i.test(q.email ?? "");

async function filasEquipo(ctx: Ctx, p: Persona): Promise<FilaEquipo[]> {
  const roles = new Set<string>();
  for (const pl of p.plantillas) for (const x of (pl.ve_equipo_de ?? []) as string[]) roles.add(x);
  if (!roles.size) return [];
  const todos = roles.has("*");
  const hoy = partesRD(ctx.ahora);
  const lunes = sumarDiasFecha(hoy.fecha, 1 - hoy.isodow);
  const desde14 = sumarDiasFecha(hoy.fecha, -14);
  // el equipo incluye a quien tiene su agente en pausa (la pausa es de los avisos, no de la persona)
  ctx.todas ??= await cargarPersonas(undefined, true);
  const equipo = [...ctx.todas.values()].filter((q) => q.id !== p.id && (todos || q.roles.some((r) => roles.has(r.codigo))));
  if (!equipo.length) return [];
  const ids = equipo.map((q) => q.id);
  const entregas = await traerTodo(() => svc.from("agente_entregas").select("usuario_id, estado, periodo").in("usuario_id", ids).gte("periodo", desde14));
  const { data: abiertas } = await svc.from("agente_solicitudes").select("para_usuario").eq("estado", "abierta").in("para_usuario", ids).lt("created_at", iso(new Date(ctx.ahora.getTime() - 4 * 3600_000))).limit(2000);
  const sinResp = new Map<string, number>();
  for (const a of abiertas ?? []) sinResp.set(a.para_usuario, (sinResp.get(a.para_usuario) ?? 0) + 1);
  return equipo.filter((q) => !esCuentaDePrueba(q)).map((q) => {
    const e = entregas.filter((x: Any) => x.usuario_id === q.id);
    return {
      nombre: q.nombre, roles: q.roles.map((r) => r.nombre).join(", "),
      entregadas_semana: e.filter((x: Any) => x.estado === "entregado" && x.periodo >= lunes).length,
      pendientes: e.filter((x: Any) => x.estado === "pendiente").length, atrasadas: e.filter((x: Any) => x.estado === "atrasado").length,
      preguntas_sin_respuesta: sinResp.get(q.id) ?? 0,
    };
  });
}

async function generarInforme(ctx: Ctx, p: Persona, tipo: TipoInforme, periodo: string): Promise<Any | null> {
  let md = "", pdf_path: string | null = null, tarjeta: Tarjeta | null = null;
  if (tipo === "equipo") {
    const filas = await filasEquipo(ctx, p);
    md = mdEquipo(p.nombre, filas);
    tarjeta = tarjetaEquipo(tituloInforme(tipo, periodo), filas);
  } else {
    const d = await datosInforme(ctx, p);
    // EM13d — sin nada que decir, no se manda.
    if (tipo === "manana" && sinNovedadManana(d)) return null;
    if (tipo === "dia" && sinNovedadDia(d)) return null;
    if (tipo === "manana") md = mdManana(d);
    else if (tipo === "dia") md = mdDia(d);
    else {
      const extra = await datosSemana(ctx, p, d);
      md = mdSemana(d);
      pdf_path = await pdfSemana(ctx, p, d, extra, periodo);
    }
    tarjeta = tarjetaInforme(tipo, tituloInforme(tipo, periodo), d);
  }
  const { data, error } = await svc.from("agente_informes_personales")
    .upsert({ usuario_id: p.id, tipo, periodo, contenido_md: md, pdf_path, tarjeta }, { onConflict: "usuario_id,tipo,periodo", ignoreDuplicates: true })
    .select("*");
  if (error) throw new Error("informe: " + error.message);
  return data?.[0] ?? null; // null = otra corrida ya lo había generado
}

async function entregarInforme(ctx: Ctx, p: Persona, inf: Any) {
  const titulo = tituloInforme(inf.tipo, inf.periodo);
  const r = await entregar(ctx, p, {
    tipo: "agente_informe", titulo, texto: inf.contenido_md, resumen: resumenCorto(inf.contenido_md), refId: inf.id, refTipo: "agente_informe", tarjeta: inf.tarjeta ?? null,
  });
  if (r !== "enviado") return;
  if (p.ajustes?.canales?.correo === true && p.email) {
    try {
      await enviarCorreo(svc, { from: FROM_EMAIL, to: [p.email], subject: titulo, html: mdAHtml(inf.contenido_md) }, { clase: "informativo", tipo: "agente_personal" });
    } catch (e) { console.error("agente-personal: correo", e instanceof Error ? e.message : e); }
  }
  await svc.from("agente_informes_personales").update({ enviado_at: iso(ctx.ahora) }).eq("id", inf.id).is("enviado_at", null);
  contar(ctx, "informes_entregados");
}

async function informes(ctx: Ctx) {
  const ahora = ctx.ahora;
  const hoy = partesRD(ahora).fecha;
  const { data: recientes } = await svc.from("agente_informes_personales").select("*").gte("created_at", iso(new Date(ahora.getTime() - 26 * 3600_000))).limit(5000);
  const existentes = new Map<string, Any>();
  for (const r of recientes ?? []) existentes.set(`${r.usuario_id}|${r.tipo}|${r.periodo}`, r);
  let generados = 0;
  for (const p of ctx.personas.values()) {
    const puedeCambiar = p.plantillas.length ? p.plantillas.some((pl) => pl.persona_puede_cambiar_hora !== false) : true;
    const tieneEquipo = p.plantillas.some((pl) => (pl.ve_equipo_de ?? []).length > 0);
    for (const cfg of reportesDePlantillas(p.plantillas)) {
      if (cfg.tipo === "equipo" && !tieneEquipo) continue;
      const periodo = reporteDebido(ahora, cfg, { horaPersona: horaElegida(p.ajustes?.hora_reportes, cfg.tipo), puedeCambiarHora: puedeCambiar });
      if (!periodo || periodo !== hoy) continue;
      const k = `${p.id}|${cfg.tipo}|${periodo}`;
      if (existentes.has(k) || generados >= MAX_INFORMES_POR_CORRIDA) continue;
      try {
        const inf = await generarInforme(ctx, p, cfg.tipo, periodo);
        generados++;
        if (inf) { existentes.set(k, inf); contar(ctx, "informes_generados"); }
      } catch (e) { console.error("agente-personal: informe", cfg.tipo, p.id, e instanceof Error ? e.message : e); contar(ctx, "errores"); }
    }
  }
  // entrega (también de los que quedaron en silencio): dentro de su vigencia
  for (const inf of existentes.values()) {
    if (inf.enviado_at) continue;
    if (ahora.getTime() - Date.parse(inf.created_at) > vigenciaInformeMs(inf.tipo)) continue;
    const p = ctx.personas.get(inf.usuario_id);
    if (p) await entregarInforme(ctx, p, inf).catch((e) => console.error("agente-personal: entregar informe", e instanceof Error ? e.message : e));
  }
}

// ── 6) WhatsApp: un aviso genérico por día a quien lleva 3 días sin abrir el SGC ───────────
async function avisosWhatsapp(ctx: Ctx) {
  if (!WHATSAPP_TOKEN || !WHATSAPP_PHONE_NUMBER_ID) { contar(ctx, "whatsapp_sin_configuracion"); return; }
  const cfg: GraphConfig = { token: WHATSAPP_TOKEN, phoneNumberId: WHATSAPP_PHONE_NUMBER_ID, graphVersion: WHATSAPP_GRAPH_VERSION };
  const ahora = ctx.ahora, hoy = partesRD(ahora).fecha;
  const limite = ahora.getTime() - 3 * 86_400_000;
  const candidatos = [...ctx.personas.values()].filter((p) => p.ajustes?.canales?.whatsapp === true && (!p.actividad || Date.parse(p.actividad) < limite));
  if (!candidatos.length) return;
  const { data: vinc } = await svc.from("whatsapp_autorizados").select("usuario_id, telefono").eq("activo", true).in("usuario_id", candidatos.map((p) => p.id));
  for (const v of vinc ?? []) {
    const p = ctx.personas.get(v.usuario_id)!;
    if (decidirEntrega(ahora, p.ajustes?.silencio, {}) === "diferir") continue;
    const { data: ya } = await svc.from("agente_eventos").select("id").eq("tipo", "whatsapp_aviso").contains("evidencia_json", { usuario_id: p.id, fecha: hoy }).limit(1);
    if (ya?.length) continue;
    const [a, b, c] = await Promise.all([
      svc.from("agente_entregas").select("id", { count: "exact", head: true }).eq("usuario_id", p.id).in("estado", ["pendiente", "atrasado"]).lt("vence_at", iso(new Date(ahora.getTime() + 24 * 3600_000))),
      svc.from("agente_recordatorios").select("id", { count: "exact", head: true }).eq("usuario_id", p.id).in("estado", ["pendiente", "pospuesto", "enviado"]).lte("cuando", iso(ahora)),
      svc.from("agente_solicitudes").select("id", { count: "exact", head: true }).eq("para_usuario", p.id).eq("estado", "abierta"),
    ]);
    const n = (a.count ?? 0) + (b.count ?? 0) + (c.count ?? 0);
    if (n === 0) continue;
    // nunca el contenido: solo cuántas cosas hay
    const r = await enviarTextoWhatsapp(cfg, normalizarTelefono(v.telefono), `Tienes ${n} cosa${n === 1 ? "" : "s"} pendiente${n === 1 ? "" : "s"} en el SGC.`).catch((e) => ({ ok: false, error: String(e) }));
    await evento(ctx, "whatsapp_aviso", r.ok ? "trabajando" : "error", r.ok ? "Aviso genérico por WhatsApp" : "No se pudo enviar el aviso de WhatsApp", { usuario_id: p.id, fecha: hoy, ok: r.ok });
    if (r.ok) contar(ctx, "whatsapp_enviados");
  }
}

// ── Motor ─────────────────────────────────────────────────────────────────────────────────
/** Solo en dev (config_entorno.entorno = 'dev') se acepta `ahora_iso` para probar ventanas de reportes y silencio. */
async function ahoraDePrueba(iso_: unknown): Promise<Date | null> {
  if (typeof iso_ !== "string" || !iso_) return null;
  const { data } = await svc.from("config_entorno").select("valor").eq("clave", "entorno").maybeSingle();
  const d = new Date(iso_);
  return data?.valor === "dev" && !Number.isNaN(d.getTime()) ? d : null;
}

async function motor(ahoraIso?: unknown): Promise<Any> {
  const { data: activo } = await svc.rpc("envio_automatico_activo", { p_familia: "agentes_personales" });
  if (!activo) return { ok: true, omitido: "familia apagada" };
  if (await agenteFrenado(svc, "personal")) return { ok: true, omitido: "agente en pausa" };
  const { data: ag } = await svc.from("agentes").select("id").eq("clave", "personal").maybeSingle();
  const ctx: Ctx = { ahora: (await ahoraDePrueba(ahoraIso)) ?? new Date(), agenteId: ag?.id ?? null, personas: await cargarPersonas(), conv: new Map(), cuenta: {} };
  const pasos: [string, () => Promise<void>][] = [
    ["entregables", () => avisosEntregables(ctx)],
    ["calendario", () => recordatoriosCalendario(ctx)],
    ["recordatorios", () => enviarRecordatorios(ctx)],
    ["solicitudes", () => solicitudes(ctx)],
    ["informes", () => informes(ctx)],
    ["whatsapp", () => avisosWhatsapp(ctx)],
  ];
  const errores: string[] = [];
  for (const [n, f] of pasos) {
    try { await f(); } catch (e) { const m = e instanceof Error ? e.message : String(e); errores.push(`${n}: ${m}`); console.error("agente-personal", n, m); }
  }
  await svc.from("agente_personal").update({ ultima_corrida: iso(ctx.ahora) }).in("usuario_id", [...ctx.personas.keys()].slice(0, 5000));
  const total = Object.values(ctx.cuenta).reduce((a, b) => a + b, 0);
  await evento(ctx, "motor", errores.length ? "error" : total ? "trabajando" : "observando",
    errores.length ? `Corrida con errores: ${errores[0]}` : `Corrida: ${JSON.stringify(ctx.cuenta)}`, { personas: ctx.personas.size, cuenta: ctx.cuenta, errores });
  return { ok: errores.length === 0, personas: ctx.personas.size, cuenta: ctx.cuenta, errores };
}

// ── IA: consentimiento, tope y llamada ─────────────────────────────────────────────────────
async function estadoIA(ctx: Ctx, uid: string) {
  const { data: c } = await svc.from("consentimientos").select("otorgado").eq("usuario_id", uid).eq("tipo", "ia").maybeSingle();
  const { data: par } = await svc.from("parametros").select("valor").eq("clave", "agente_personal_tope_diario_usd").maybeSingle();
  const tope = Number(par?.valor ?? "0.50");
  const { data: usos } = await svc.from("uso_ia").select("costo_estimado").eq("usuario_id", uid).eq("funcion", "agente_personal").gte("created_at", iso(inicioDiaRD(ctx.ahora))).limit(2000);
  const gasto = (usos ?? []).reduce((a: number, u: Any) => a + Number(u.costo_estimado ?? 0), 0);
  const e = puedeUsarIA({ consentimiento: c?.otorgado === true, gastoHoyUsd: gasto, topeUsd: Number.isFinite(tope) ? tope : 0.5 });
  return { ...e, ok: e.ok && !!ANTHROPIC_API_KEY, motivo: e.ok && !ANTHROPIC_API_KEY ? ("tope_diario" as const) : e.motivo };
}

async function ia(uid: string, system: string, user: string, meta: Record<string, unknown>): Promise<string | null> {
  try {
    const r = await llamarClaude({ apiKey: ANTHROPIC_API_KEY!, modelo: MODELO, system, mensajes: [{ role: "user", content: user }], maxTokens: 500 });
    await svc.from("uso_ia").insert({ usuario_id: uid, funcion: "agente_personal", modelo: r.modelo, tokens_in: r.tokensIn, tokens_out: r.tokensOut, costo_estimado: r.tokensIn * PRECIO_IN + r.tokensOut * PRECIO_OUT, meta }).then(() => {}, () => {});
    return r.texto;
  } catch (e) {
    console.error("agente-personal: ia", e instanceof ErrorClaude ? e.message : e);
    return null;
  }
}

// ── Chat ──────────────────────────────────────────────────────────────────────────────────
function fraseCuando(d: Date, ahora: Date): string { return cuandoTexto(d.toISOString(), ahora); }

async function crearRecordatorio(ctx: Ctx, uid: string, texto: string, cuando: Date, repetir: Repetir | null): Promise<string> {
  const { error } = await svc.from("agente_recordatorios").insert({ usuario_id: uid, texto: texto.slice(0, 500), cuando: iso(cuando), repetir, origen: "agente" });
  if (error) return "No pude guardar el recordatorio. Inténtalo de nuevo en un momento.";
  const rep = repetir ? (repetir.tipo === "diaria" ? " y se repite todos los días" : repetir.tipo === "semanal" ? " y se repite cada semana" : " y se repite en los días que pediste") : "";
  return `Listo. Te lo recuerdo ${fraseCuando(cuando, ctx.ahora)}${rep}: «${texto}».`;
}

async function resolverPersona(uid: string, nombre: string): Promise<{ id: string; nombre: string }[]> {
  const toks = nombre.split(/\s+/).filter((t) => t.length >= 2).slice(0, 3);
  if (!toks.length) return [];
  let q = svc.from("usuarios").select("id, nombre").eq("activo", true).eq("es_prueba", false).neq("id", uid);
  for (const t of toks) q = q.ilike("nombre", `%${t.replace(/[%_]/g, "")}%`);
  const { data } = await q.limit(6);
  return data ?? [];
}

async function chat(mensajeId: string): Promise<Any> {
  const { data: m } = await svc.from("mensajes").select("id, conversacion_id, autor_id, contenido, remitente_agente, conversaciones!inner(tipo, creado_por)").eq("id", mensajeId).maybeSingle();
  if (!m || m.remitente_agente || m.conversaciones?.tipo !== "agente" || m.conversaciones?.creado_por !== m.autor_id) return { ok: true, omitido: "no aplica" };
  const uid = m.autor_id as string;
  const personas = await cargarPersonas([uid]);
  const p = personas.get(uid);
  if (!p) return { ok: true, omitido: "sin agente" };
  const { data: ag } = await svc.from("agentes").select("id").eq("clave", "personal").maybeSingle();
  const ctx: Ctx = { ahora: new Date(), agenteId: ag?.id ?? null, personas, conv: new Map([[uid, m.conversacion_id]]), cuenta: {} };
  if (await agenteFrenado(svc, "personal")) return { ok: true, omitido: "agente en pausa" };
  const responder = (t: string) => escribirEnChat(ctx, uid, t);
  if (p.pausado) { await responder("Tu agente está en pausa. Reanúdalo en Mi agente › Ajustes y con gusto te ayudo."); return { ok: true, pausado: true }; }

  const texto = String(m.contenido ?? "").trim();
  if (!texto) { await responder("Por ahora solo leo mensajes de texto."); return { ok: true }; }
  const norm = texto.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[.!¡¿?]+/g, "").trim();
  let accion = "otro";
  let respuesta: string | null = null;

  // a) botones por texto sobre el último recordatorio enviado
  const ultimo = async () => {
    const { data } = await svc.from("agente_recordatorios").select("*").eq("usuario_id", uid).eq("estado", "enviado").gte("enviado_at", iso(new Date(ctx.ahora.getTime() - 12 * 3600_000))).order("enviado_at", { ascending: false }).limit(1);
    return data?.[0] as Any | undefined;
  };
  if (/^(hecho|listo|ya)$/.test(norm)) {
    const r = await ultimo();
    if (r) { await svc.from("agente_recordatorios").update({ estado: "hecho" }).eq("id", r.id); respuesta = `Perfecto, lo marqué como hecho: «${r.texto}».`; accion = "recordatorio_hecho"; }
  } else if (/^(en 1 hora|en una hora|1 hora|mas tarde|posponer)$/.test(norm)) {
    const r = await ultimo();
    if (r) { const c = new Date(ctx.ahora.getTime() + 3600_000); await svc.from("agente_recordatorios").update({ estado: "pospuesto", cuando: iso(c), enviado_at: null }).eq("id", r.id); respuesta = `Te lo vuelvo a recordar ${fraseCuando(c, ctx.ahora)}.`; accion = "recordatorio_pospuesto"; }
  } else if (/^manana$/.test(norm)) {
    const r = await ultimo();
    if (r) { const c = new Date(Date.parse(r.cuando) + 86_400_000 * Math.max(1, Math.ceil((ctx.ahora.getTime() - Date.parse(r.cuando)) / 86_400_000))); await svc.from("agente_recordatorios").update({ estado: "pospuesto", cuando: iso(c), enviado_at: null }).eq("id", r.id); respuesta = `Listo, te lo recuerdo ${fraseCuando(c, ctx.ahora)}.`; accion = "recordatorio_manana"; }
  }

  // b) respuesta a una pregunta de un compañero
  if (!respuesta) {
    const rr = /^(?:responde|respuesta|contesta)\s*[:\-]\s*([\s\S]+)$/i.exec(texto);
    if (rr) {
      const { data: abiertas } = await svc.from("agente_solicitudes").select("id, de_usuario, pregunta").eq("para_usuario", uid).eq("estado", "abierta").order("created_at", { ascending: false }).limit(1);
      if (abiertas?.length) {
        await svc.from("agente_solicitudes").update({ respuesta: rr[1].trim().slice(0, 2000), estado: "respondida", respondida_por: "persona", cerrada_at: iso(ctx.ahora), proximo_intento: null }).eq("id", abiertas[0].id).eq("estado", "abierta");
        respuesta = "Gracias. Le aviso a quien preguntó."; accion = "pregunta_respondida";
        await solicitudes(ctx).catch(() => {}); // avisa de inmediato a quien preguntó
      } else respuesta = "No tienes preguntas abiertas por responder.";
    }
  }

  // c) recordatorio en lenguaje natural
  if (!respuesta && pareceRecordatorio(texto)) {
    accion = "recordatorio";
    const det = parsearRecordatorio(texto, ctx.ahora);
    const estIA = await estadoIA(ctx, uid);
    if (det && det.texto) respuesta = await crearRecordatorio(ctx, uid, det.texto, det.cuando, det.repetir);
    else if (det && !det.texto) respuesta = `Entendí cuándo (${fraseCuando(det.cuando, ctx.ahora)}). ¿Qué quieres que te recuerde?`;
    else if (estIA.ok) {
      const p0 = partesRD(ctx.ahora);
      const sys = `Eres el agente personal de ${p.nombre} en el SGC de Constructora SD. Ahora son las ${String(p0.hh).padStart(2, "0")}:${String(p0.mm).padStart(2, "0")} del ${p0.fecha} (hora de República Dominicana, día ISO de la semana ${p0.isodow}). `
        + `Devuelve SOLO un JSON: {"accion":"recordatorio"|"aclarar","texto":"qué recordar","cuando":"YYYY-MM-DDTHH:MM" (hora de RD),"repetir":null|{"tipo":"diaria"|"semanal"|"dias","dias":[1-7]},"pregunta":"qué necesitas saber"}. `
        + `Si el mensaje no dice con claridad cuándo, o qué recordar, usa accion "aclarar" y escribe en "pregunta" una sola pregunta corta en español. Nunca adivines una fecha.`;
      const out = await ia(uid, sys, texto, { modo: "chat", intencion: "recordatorio" });
      const j = out ? extraerJson<Any>(out) : null;
      const cuando = j?.cuando && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(j.cuando) ? rdAUtc(j.cuando.slice(0, 10), j.cuando.slice(11, 16)) : null;
      if (j?.accion === "recordatorio" && cuando && cuando.getTime() > ctx.ahora.getTime() && cuando.getTime() < ctx.ahora.getTime() + 2 * 365 * 86_400_000 && String(j.texto ?? "").trim()) {
        const rep = j.repetir && ["diaria", "semanal", "dias"].includes(j.repetir.tipo) ? { tipo: j.repetir.tipo, dias: Array.isArray(j.repetir.dias) ? j.repetir.dias.map(Number) : undefined } as Repetir : null;
        respuesta = await crearRecordatorio(ctx, uid, String(j.texto), cuando, rep);
      } else respuesta = String(j?.pregunta ?? "").trim() || "¿Para cuándo quieres el recordatorio? Por ejemplo: «recuérdame mañana a las 8 llamar al proveedor».";
    } else {
      respuesta = `No pude entender cuándo quieres el recordatorio. Prueba con «recuérdame mañana a las 8 llamar al proveedor», «avísame en 2 horas…» o «el lunes a las 9 am…». ${textoSinIA(estIA.motivo)}`.trim();
    }
  }

  // d) «¿<persona> mandó …?» → pregunta entre agentes
  if (!respuesta) {
    const nombre = nombreEnPregunta(texto);
    if (nombre) {
      accion = "pregunta_a_persona";
      const cand = await resolverPersona(uid, nombre);
      if (cand.length === 0) respuesta = `No encontré a nadie llamado «${nombre}». ¿Me das el nombre completo?`;
      else if (cand.length > 1) respuesta = `Encontré varias personas con ese nombre: ${cand.map((c) => c.nombre.trim()).join(", ")}. ¿A cuál te refieres?`;
      else {
        const { data: nueva, error } = await svc.from("agente_solicitudes").insert({ de_usuario: uid, para_usuario: cand[0].id, pregunta: texto.slice(0, 1000), contexto: { origen: "chat" }, proximo_intento: iso(ctx.ahora) }).select("*").single();
        if (error || !nueva) respuesta = "No pude registrar la pregunta. Inténtalo de nuevo en un momento.";
        else {
          const r = await procesarSolicitud(ctx, nueva as Solicitud);
          respuesta = r === "respondida_auto" ? null : `Le pregunté a ${cand[0].nombre.trim()}. Si no puedo responderte con lo que ya está registrado, se lo consulto a su agente y te aviso aquí.`;
          if (r === "respondida_auto") return { ok: true, accion }; // la respuesta ya quedó en el chat
        }
      }
    }
  }

  // e) conversación general, solo con los datos del propio panel
  if (!respuesta) {
    accion = "consulta";
    const [ent, rec, sol] = await Promise.all([
      svc.from("agente_entregas").select("estado, vence_at, agente_entregables(nombre)").eq("usuario_id", uid).in("estado", ["pendiente", "atrasado"]).order("vence_at").limit(10),
      svc.from("agente_recordatorios").select("texto, cuando").eq("usuario_id", uid).in("estado", ["pendiente", "pospuesto"]).order("cuando").limit(10),
      svc.from("agente_solicitudes").select("pregunta, estado, de_usuario, para_usuario").or(`de_usuario.eq.${uid},para_usuario.eq.${uid}`).eq("estado", "abierta").limit(10),
    ]);
    const datos = {
      entregas_pendientes: (ent.data ?? []).map((e: Any) => ({ nombre: e.agente_entregables?.nombre, estado: e.estado, vence: e.vence_at ? cuandoTexto(e.vence_at, ctx.ahora) : null })),
      recordatorios: (rec.data ?? []).map((r: Any) => ({ texto: r.texto, cuando: cuandoTexto(r.cuando, ctx.ahora) })),
      preguntas_abiertas: (sol.data ?? []).map((s: Any) => ({ pregunta: s.pregunta, la_hiciste_tu: s.de_usuario === uid })),
    };
    const estIA = await estadoIA(ctx, uid);
    if (estIA.ok) {
      const sys = `Eres el agente personal de ${p.nombre} en el SGC de Constructora SD. Responde SOLO con los datos del bloque DATOS (son los suyos). Si lo que pregunta no está ahí, dilo con honestidad y sugiere dónde mirar en el SGC; nunca inventes datos. Máximo 4 frases, en español, tono cercano, sin tecnicismos. Si pide crear un recordatorio, explícale que escriba «recuérdame …» con el cuándo.`;
      respuesta = await ia(uid, sys, `DATOS:\n${JSON.stringify(datos)}\n\nMENSAJE: ${texto}`, { modo: "chat", intencion: "consulta" });
    }
    if (!respuesta) {
      const l: string[] = [];
      if (datos.entregas_pendientes.length) l.push("Entregas pendientes:", ...datos.entregas_pendientes.map((e: Any) => `- ${e.nombre}${e.vence ? ` (vence ${e.vence})` : ""}${e.estado === "atrasado" ? " — atrasada" : ""}`));
      if (datos.recordatorios.length) l.push("Recordatorios:", ...datos.recordatorios.map((r: Any) => `- ${r.cuando}: ${r.texto}`));
      if (datos.preguntas_abiertas.length) l.push(`Preguntas abiertas: ${datos.preguntas_abiertas.length}.`);
      respuesta = (l.length ? l.join("\n") : "Ahora mismo no tienes entregas, recordatorios ni preguntas pendientes.")
        + "\n\nPuedes pedirme «recuérdame mañana a las 8 …» o preguntarme «¿<persona> mandó la bitácora?»."
        + (estIA.motivo ? `\n${textoSinIA(estIA.motivo)}` : "");
    }
  }

  if (respuesta) await responder(respuesta);
  await evento(ctx, "chat", "trabajando", `Chat: ${accion}`, { usuario_id: uid, accion });
  return { ok: true, accion };
}

// ── PDF (sesión de usuario) ───────────────────────────────────────────────────────────────
async function pdfUrl(req: Request, informeId: string): Promise<Response> {
  const jwt = (req.headers.get("Authorization") ?? "").replace(/^Bearer\s+/i, "");
  if (!jwt) return json({ error: "Necesitas iniciar sesión." }, 401, req);
  const { data: u } = await svc.auth.getUser(jwt);
  if (!u?.user) return json({ error: "Necesitas iniciar sesión." }, 401, req);
  const { data: inf } = await svc.from("agente_informes_personales").select("usuario_id, pdf_path").eq("id", informeId).maybeSingle();
  if (!inf || inf.usuario_id !== u.user.id || !inf.pdf_path) return json({ error: "No encontré ese informe." }, 404, req);
  const { data: firmada, error } = await svc.storage.from(BUCKET_PDF).createSignedUrl(inf.pdf_path, 300);
  if (error || !firmada) return json({ error: "No se pudo abrir el PDF." }, 500, req);
  return json({ ok: true, url: firmada.signedUrl }, 200, req);
}

Deno.serve(edgeSeguro({ nombre: "agente-personal", headersExtra: "x-sync-secret" }, async (req) => {
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req, { headersExtra: "x-sync-secret" }) });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405, req);
  const body = await req.json().catch(() => ({}));
  const modo = body?.modo as string;
  if (modo === "pdf_url") return await pdfUrl(req, String(body.informe_id ?? ""));
  const secret = req.headers.get("x-sync-secret");
  const esperado = Deno.env.get("INFRA_SYNC_SECRET");
  if (!secret || !esperado || !comparacionConstante(secret, esperado)) return json({ error: "No autorizado." }, 401, req);
  if (modo === "motor") return json(await motor(body.ahora_iso), 200, req);
  if (modo === "chat") {
    if (!body.mensaje_id) return json({ error: "falta mensaje_id" }, 400, req);
    const { data: activo } = await svc.rpc("envio_automatico_activo", { p_familia: "agentes_personales" });
    if (!activo) return json({ ok: true, omitido: "familia apagada" }, 200, req);
    return json(await chat(String(body.mensaje_id)), 200, req);
  }
  return json({ error: "modo inválido" }, 400, req);
}));
