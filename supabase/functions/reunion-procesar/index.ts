import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { envRequerido } from "../_shared/env.ts";
import { resolverSttConfig, transcribirAudio } from "../_shared/stt.ts";
import { extraerJson } from "../_shared/claude.ts";
import { clasificarFalloStt, mensajeEnEspera } from "../_shared/stt-limite.ts";

// ============================================================================
// EJ4 (ronda 16-dic-2026) — Procesa la grabación de una reunión presencial:
//   partes de audio (bucket reuniones-audio) → transcripción por bloques (STT del proyecto, en español)
//   → Claude arma el análisis (resumen, acuerdos con responsable emparejado, decisiones, riesgos, preguntas abiertas,
//     obra detectada, palabras clave, cronología, sugerencias de borradores) → acta BORRADOR + acuerdos SIN tarea.
// NADA se crea solo: las tareas salen cuando el organizador aprueba el acta (reunion_acuerdos_crear_tareas).
// Auth: JWT de quien grabó (o admin). Los datos se escriben con service role, pero solo después de comprobar quién pide.
// Errores: estado `error` con motivo legible (no jerga) + report_app_error con el detalle.
// ============================================================================

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");
const MODELO = Deno.env.get("REUNION_MODEL") ?? Deno.env.get("ASSISTANT_MODEL") ?? "claude-sonnet-5";
const CONCURRENCIA_STT = 4;
const PRECIO_STT_MIN_USD = 0.006; // estimado (whisper); el real depende del proveedor configurado
const PRECIO_IN_USD_M = 3, PRECIO_OUT_USD_M = 15; // estimado Sonnet

// deno-lint-ignore no-explicit-any
type Any = any;

class ErrorUsuario extends Error {
  constructor(public codigo: string, mensaje: string, public status = 400) { super(mensaje); }
}

// No es un fallo: se llegó al tope de audio por hora. La grabación queda «procesando» y la retoma el cron.
class EnEspera extends Error {}

const mmss = (seg: number) => `${String(Math.floor(seg / 60)).padStart(2, "0")}:${String(Math.floor(seg % 60)).padStart(2, "0")}`;

async function enParalelo<T, R>(items: T[], limite: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, worker));
  return out;
}

const SYSTEM = `Eres el asistente de actas de Constructora SD (República Dominicana). Recibes la transcripción de una reunión presencial (español dominicano, con marcas de tiempo [mm:ss] al inicio de cada bloque) y devuelves SOLO un JSON válido, sin texto fuera de él.
Reglas: no inventes nada que no esté en la transcripción; si algo no es claro, déjalo vacío o márcalo en preguntas_abiertas. Los nombres pueden estar mal transcritos: empareja con la lista de personas dada cuando sea evidente. Las fechas relativas («el viernes», «mañana») conviértelas a AAAA-MM-DD usando la fecha de la reunión dada.
Esquema:
{
 "resumen_corto": "5 líneas máximo",
 "resumen_detallado": [{"tema": "…", "texto": "…"}],
 "acuerdos": [{"texto": "…", "responsable_nombre": "nombre como se dijo o null", "responsable_id": "uuid de la lista o null", "fecha": "AAAA-MM-DD o null", "segundo": 0}],
 "decisiones": ["…"],
 "riesgos": ["…"],
 "preguntas_abiertas": ["…"],
 "obra_detectada": "nombre de obra/proyecto mencionado o null",
 "palabras_clave": ["…"],
 "hablantes": [{"etiqueta": "Persona 1", "nombre_probable": "… o null"}],
 "cronologia": [{"segundo": 0, "titulo": "…"}],
 "sugerencias": [{"tipo": "tarea|requisicion|reunion_seguimiento|nota_bitacora|mensaje", "titulo": "…", "detalle": "…", "responsable_id": "uuid o null"}]
}
La transcripción no trae separación por hablante: en "hablantes" infiere cuántas personas hablan y, si el contexto lo permite, quién es quién; si no, usa etiquetas genéricas.`;

async function procesar(svc: Any, g: Any, reunion: Any, userId: string) {
  const stt = resolverSttConfig();
  if (!stt) throw new ErrorUsuario("stt_no_configurado", "La transcripción todavía no está configurada. Ya avisamos a Tecnología.", 503);
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!anthropicKey) throw new ErrorUsuario("ia_no_configurada", "La IA de resúmenes todavía no está configurada. Ya avisamos a Tecnología.", 503);

  const { data: partes } = await svc.from("reunion_grabacion_partes").select("id, orden, path, segundos, texto").eq("grabacion_id", g.id).order("orden");
  if (!partes?.length) throw new ErrorUsuario("sin_audio", "No llegó ninguna parte de audio.", 409);
  if (g.partes_esperadas && partes.length < g.partes_esperadas) {
    throw new ErrorUsuario("faltan_partes", `Faltan partes de audio por subir (${partes.length} de ${g.partes_esperadas}). Reintenta cuando haya señal.`, 409);
  }

  // Inicio de cada parte (suma de las anteriores).
  let acum = 0;
  const conInicio = partes.map((p: Any) => { const ini = acum; acum += Number(p.segundos) || 0; return { ...p, inicio: ini }; });

  // 1) Transcripción por partes (≤ 25 MB c/u: el proveedor lo exige; la app corta en 5 min). Cada parte se guarda al
  //    salir: si se llega al tope por hora, la siguiente corrida sigue desde donde quedó.
  let topado = false;
  const textos = await enParalelo(conInicio, CONCURRENCIA_STT, async (p: Any) => {
    if (p.texto !== null && p.texto !== undefined) return { inicio: p.inicio, texto: p.texto };
    if (topado) return null;
    const { data: blob, error } = await svc.storage.from("reuniones-audio").download(p.path);
    if (error || !blob) throw new ErrorUsuario("audio_ilegible", "No se pudo leer una parte del audio guardado.", 500);
    if (blob.size > 25 * 1024 * 1024) throw new ErrorUsuario("parte_muy_grande", "Una parte del audio pesa más de 25 MB; hay que dividirla.", 413);
    const ext = (p.path.split(".").pop() ?? "m4a").toLowerCase();
    let texto: string;
    try { texto = await transcribirAudio(blob, ext, stt); }
    catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      const fallo = clasificarFalloStt(m);
      if (fallo === "espera") { topado = true; return null; }
      const [codigo, amable] = fallo === "sin_saldo"
        ? ["stt_sin_saldo", "El servicio de transcripción no tiene saldo. Ya avisamos a Tecnología."]
        : fallo === "demasiado_largo"
        ? ["audio_muy_largo", "Ese archivo de audio es más largo de lo que admite la transcripción. Ya avisamos a Tecnología."]
        : ["stt_fallo", "No se pudo transcribir el audio. Ya avisamos a Tecnología."];
      const err = new ErrorUsuario(codigo, amable, 502);
      (err as Any).detalle = m;
      throw err;
    }
    const { error: eParte } = await svc.from("reunion_grabacion_partes").update({ texto }).eq("id", p.id);
    if (eParte) throw new Error(`reunion_grabacion_partes: ${eParte.message}`);
    return { inicio: p.inicio, texto };
  });
  const hechas = textos.filter((t: Any) => t !== null).length;
  if (hechas < textos.length) throw new EnEspera(mensajeEnEspera(hechas, textos.length));
  const segmentos = textos.filter((t: Any) => t.texto).map((t: Any) => ({ segundo: t.inicio, texto: t.texto }));
  if (!segmentos.length) throw new ErrorUsuario("sin_voz", "No se entendió nada en el audio (¿se grabó con el micrófono tapado?).", 422);
  const transcripcionPlana = segmentos.map((s: Any) => `[${mmss(s.segundo)}] ${s.texto}`).join("\n\n");

  // 2) Personas para emparejar responsables: participantes de la reunión + (si faltan) usuarios activos.
  const { data: parts } = await svc.from("reunion_participantes").select("usuario_id, nombre_externo, usuarios:usuario_id(nombre)").eq("reunion_id", reunion.id);
  const { data: activos } = await svc.from("usuarios").select("id, nombre").eq("activo", true).limit(300);
  const idsPart = new Set((parts ?? []).map((p: Any) => p.usuario_id).filter(Boolean));
  const personas = [
    ...(parts ?? []).filter((p: Any) => p.usuario_id).map((p: Any) => ({ id: p.usuario_id, nombre: p.usuarios?.nombre ?? "", participante: true })),
    ...(activos ?? []).filter((u: Any) => !idsPart.has(u.id)).map((u: Any) => ({ id: u.id, nombre: u.nombre, participante: false })),
  ];

  const fecha = String(reunion.inicio ?? new Date().toISOString()).slice(0, 10);
  const contexto = `Reunión: ${reunion.titulo}\nFecha: ${fecha}\nObra/proyecto registrado: ${reunion.proyecto_nombre ?? "(ninguno)"}\nPersonas (id · nombre · ¿participante?):\n` +
    personas.map((p) => `${p.id} · ${p.nombre} · ${p.participante ? "sí" : "no"}`).join("\n");

  // 3) Claude: análisis completo.
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(250_000),
    headers: { "x-api-key": anthropicKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({
      model: MODELO, max_tokens: 12000, system: SYSTEM,
      messages: [{ role: "user", content: `${contexto}\n\n--- TRANSCRIPCIÓN ---\n${transcripcionPlana}` }],
    }),
  });
  if (!res.ok) {
    const cuerpo = await res.text();
    const err = new ErrorUsuario("ia_fallo", res.status === 429 ? "La IA está ocupada. Reintenta en unos minutos." : "La IA no pudo armar el acta. Ya avisamos a Tecnología.", 502);
    (err as Any).detalle = `Anthropic ${res.status}: ${cuerpo.slice(0, 300)}`;
    throw err;
  }
  const data: Any = await res.json();
  const texto: string = (data?.content ?? []).map((c: Any) => c?.text ?? "").join("");
  const analisis = extraerJson<Any>(texto);
  if (!analisis) throw new ErrorUsuario("ia_formato", "La IA devolvió el acta en un formato que no pude leer. Reintenta.", 502);

  // Solo se aceptan responsables que SON usuarios del SGC (nunca un id inventado).
  const validos = new Set(personas.map((p) => p.id));
  const acuerdos: Any[] = Array.isArray(analisis.acuerdos) ? analisis.acuerdos : [];
  for (const a of acuerdos) if (a.responsable_id && !validos.has(a.responsable_id)) a.responsable_id = null;

  const minutos = Math.max(1, Math.round(acum / 60));
  const costo = Number((minutos * PRECIO_STT_MIN_USD + ((data?.usage?.input_tokens ?? 0) * PRECIO_IN_USD_M + (data?.usage?.output_tokens ?? 0) * PRECIO_OUT_USD_M) / 1_000_000).toFixed(4));

  // 4) Escribe el acta borrador y los acuerdos (sin tarea). Si ya había un borrador de IA no aprobado, se reemplaza.
  const { data: actaPrev } = await svc.from("reunion_actas").select("id, aprobada_at").eq("reunion_id", reunion.id).maybeSingle();
  if (actaPrev?.aprobada_at) throw new ErrorUsuario("acta_aprobada", "Esta reunión ya tiene el acta aprobada; no se sobrescribe.", 409);
  const resumen = [analisis.resumen_corto, ...(analisis.resumen_detallado ?? []).map((t: Any) => `\n${t.tema}\n${t.texto}`)].filter(Boolean).join("\n");
  const fila = {
    reunion_id: reunion.id, resumen, origen: "grabacion", transcripcion: segmentos, hablantes: analisis.hablantes ?? [], analisis,
    procesado_at: new Date().toISOString(), costo_estimado: costo,
  };
  const { error: eActa } = actaPrev
    ? await svc.from("reunion_actas").update(fila).eq("id", actaPrev.id)
    : await svc.from("reunion_actas").insert(fila);
  if (eActa) throw new Error(`reunion_actas: ${eActa.message}`);

  await svc.from("reunion_acuerdos").delete().eq("reunion_id", reunion.id).is("tarea_id", null);
  if (acuerdos.length) {
    await svc.from("reunion_acuerdos").insert(acuerdos.filter((a) => a?.texto).map((a) => ({
      reunion_id: reunion.id, texto: String(a.texto).slice(0, 1000), responsable_id: a.responsable_id ?? null,
      fecha: /^\d{4}-\d{2}-\d{2}$/.test(a.fecha ?? "") ? a.fecha : null,
    })));
  }
  // El texto por parte era temporal: ya está en el acta.
  await svc.from("reunion_grabacion_partes").update({ texto: null }).eq("grabacion_id", g.id);
  await svc.from("reuniones").update({ estado: "acta_borrador" }).eq("id", reunion.id).in("estado", ["programada", "en_curso", "acta_borrador"]);
  await svc.from("reunion_grabaciones").update({ estado: "lista", error: null, costo_estimado: costo, updated_at: new Date().toISOString() }).eq("id", g.id);
  await svc.rpc("notificar", {
    p_usuario: userId, p_tipo: "info", p_titulo: "Tu acta está lista para revisar",
    p_mensaje: `${reunion.titulo}: revisa el borrador y apruébalo.`, p_ruta: `/reuniones/${reunion.id}`,
  });
  return { ok: true, acuerdos: acuerdos.length, costo_estimado: costo };
}

// `updated_at` marca la hora: el cron la retoma cuando lleva 15 min quieta.
async function dejarEnEspera(svc: Any, grabacionId: string, mensaje: string) {
  await svc.from("reunion_grabaciones").update({ estado: "procesando", error: mensaje, updated_at: new Date().toISOString() }).eq("id", grabacionId);
}

// EK1 — borra el audio crudo a los 90 días con la Storage API (el SQL directo sobre storage.objects está prohibido).
// La transcripción y el acta se conservan; solo el audio vence (Ley 172-13, minimización).
async function purgarAudioViejo(svc: Any) {
  const corte = new Date(Date.now() - 90 * 86400_000).toISOString();
  const { data: viejas } = await svc.from("reunion_grabaciones").select("id").lt("created_at", corte).is("audio_borrado_at", null).limit(50);
  let borradas = 0; const errores: string[] = [];
  for (const g of viejas ?? []) {
    const { data: partes } = await svc.from("reunion_grabacion_partes").select("path").eq("grabacion_id", g.id);
    const paths = (partes ?? []).map((p: Any) => p.path);
    if (paths.length) {
      const { error } = await svc.storage.from("reuniones-audio").remove(paths);
      if (error) { errores.push(error.message); continue; }
    }
    await svc.from("reunion_grabaciones").update({ audio_borrado_at: new Date().toISOString() }).eq("id", g.id);
    borradas++;
  }
  return { ok: errores.length === 0, grabaciones_purgadas: borradas, errores: errores.slice(0, 3) };
}

// EK1 — reintenta grabaciones que quedaron atoradas: «procesando» hace más de 15 min (la edge murió) o «subiendo» con todas
// las partes ya subidas (la app perdió señal justo antes de disparar el proceso). Máx. 3 por corrida; las de error no se reintentan solas.
async function reintentarAtoradas(svc: Any) {
  const hace15 = new Date(Date.now() - 15 * 60_000).toISOString();
  const { data: cand } = await svc.from("reunion_grabaciones").select("*")
    .in("estado", ["procesando", "subiendo"]).lt("updated_at", hace15).is("audio_borrado_at", null).limit(3);
  const out: Any[] = [];
  for (const g of cand ?? []) {
    if (g.estado === "subiendo" && (!g.partes_esperadas || g.partes_subidas < g.partes_esperadas)) continue;
    const { data: reunion } = await svc.from("reuniones").select("id, titulo, inicio, proyecto_id, proyectos:proyecto_id(nombre)").eq("id", g.reunion_id).single();
    const reu = { ...reunion, proyecto_nombre: (reunion as Any)?.proyectos?.nombre ?? null };
    await svc.from("reunion_grabaciones").update({ estado: "procesando", error: null, updated_at: new Date().toISOString() }).eq("id", g.id);
    try { out.push({ id: g.id, ...(await procesar(svc, g, reu, g.creada_por)) }); }
    catch (e) {
      if (e instanceof EnEspera) { await dejarEnEspera(svc, g.id, e.message); out.push({ id: g.id, en_espera: e.message }); continue; }
      const amable = e instanceof ErrorUsuario ? e.message : "No se pudo procesar la reunión. Ya avisamos a Tecnología.";
      await svc.from("reunion_grabaciones").update({ estado: "error", error: amable, updated_at: new Date().toISOString() }).eq("id", g.id);
      out.push({ id: g.id, error: amable });
    }
  }
  return { ok: true, reintentadas: out };
}

Deno.serve(async (req: Request) => {
  const cors = construirCors(req);
  const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  // EK1 — tareas de mantenimiento disparadas por cron (x-sync-secret, nunca un JWT): reintentar atoradas y borrar audio viejo.
  const sync = req.headers.get("x-sync-secret");
  if (sync) {
    if (sync !== Deno.env.get("INFRA_SYNC_SECRET")) return json({ error: "No autorizado." }, 401);
    const { tarea } = await req.json().catch(() => ({ tarea: "" }));
    const svcCron = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
    if (tarea === "purgar_audio") return json(await purgarAudioViejo(svcCron));
    if (tarea === "reintentar") return json(await reintentarAtoradas(svcCron));
    return json({ error: "Tarea desconocida." }, 400);
  }
  const auth = req.headers.get("Authorization");
  if (!auth) return json({ error: "No autorizado." }, 401);

  const caller = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: auth } }, db: { schema: "sgc" } });
  const { data: u, error: uErr } = await caller.auth.getUser();
  if (uErr || !u.user) return json({ error: "No autorizado." }, 401);
  const body = await req.json().catch(() => ({}));
  const grabacionId = body.grabacion_id as string | undefined;
  if (!grabacionId) return json({ error: "Falta grabacion_id." }, 400);

  // La RLS de reunion_grabaciones filtra por «quien la ve»; además solo quien grabó (o admin) la procesa.
  const { data: visible } = await caller.from("reunion_grabaciones").select("id, creada_por").eq("id", grabacionId).maybeSingle();
  if (!visible) return json({ error: "No tienes acceso a esta grabación." }, 403);
  const { data: esAdmin } = await caller.rpc("is_admin");
  if (visible.creada_por !== u.user.id && !esAdmin) return json({ error: "Solo quien grabó puede procesarla." }, 403);

  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const { data: g } = await svc.from("reunion_grabaciones").select("*").eq("id", grabacionId).single();
  if (g.estado === "procesando") return json({ ok: true, ya_en_proceso: true });
  if (g.estado === "lista") return json({ ok: true, ya_lista: true });
  const { data: reunion } = await svc.from("reuniones").select("id, titulo, inicio, proyecto_id, proyectos:proyecto_id(nombre)").eq("id", g.reunion_id).single();
  const reu = { ...reunion, proyecto_nombre: (reunion as Any)?.proyectos?.nombre ?? null };

  await svc.from("reunion_grabaciones").update({ estado: "procesando", error: null, updated_at: new Date().toISOString() }).eq("id", g.id);
  try {
    return json(await procesar(svc, g, reu, g.creada_por));
  } catch (e) {
    if (e instanceof EnEspera) { await dejarEnEspera(svc, g.id, e.message); return json({ ok: true, en_espera: true, mensaje: e.message }); }
    const amable = e instanceof ErrorUsuario ? e.message : "No se pudo procesar la reunión. Ya avisamos a Tecnología.";
    const detalle = (e as Any)?.detalle ?? (e instanceof Error ? e.message : String(e));
    await svc.from("reunion_grabaciones").update({ estado: e instanceof ErrorUsuario && e.codigo === "faltan_partes" ? "subiendo" : "error", error: amable, updated_at: new Date().toISOString() }).eq("id", g.id);
    // Reporte con el detalle técnico (solo lo ve Tecnología): el usuario recibe el mensaje en palabras simples.
    await caller.rpc("report_app_error", {
      p_error_type: "other", p_message: `reunion-procesar: ${detalle}`.slice(0, 500), p_stack: null, p_context: { grabacion_id: g.id, reunion_id: reu.id },
      p_device_brand: "edge", p_device_model: "reunion-procesar", p_os_version: "deno", p_app_version: null, p_platform: "web", p_source: "web",
    }).then(() => undefined, () => undefined);
    return json({ error: amable, codigo: e instanceof ErrorUsuario ? e.codigo : "error" }, e instanceof ErrorUsuario ? e.status : 500);
  }
});
