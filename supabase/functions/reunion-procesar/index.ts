import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { envRequerido } from "../_shared/env.ts";
import { resolverSttConfig, transcribirAudio } from "../_shared/stt.ts";
import { extraerJson } from "../_shared/claude.ts";
import { clasificarFalloStt, mensajeEnEspera } from "../_shared/stt-limite.ts";
import { construirPromptStt, maxTokensActa, normalizarAcuerdos, sinDuplicar, sistemaActa, textoTranscripcion, unirSegmentos } from "../_shared/acta-reglas.ts";
import { guardarTurnos, resolverDiarizacion, segmentosDePartes, transcribirConVoces } from "../_shared/diarizacion.ts";

// ============================================================================
// EJ4 (ronda 16-dic-2026) — Procesa la grabación de una reunión presencial:
//   partes de audio (bucket reuniones-audio) → transcripción por bloques (STT del proyecto, en español)
//   → Claude arma el análisis (resumen, acuerdos con responsable emparejado, decisiones, riesgos, preguntas abiertas,
//     obra detectada, palabras clave, cronología, sugerencias de borradores) → acta BORRADOR + acuerdos SIN tarea.
// EO7/8/10/11 (ronda 29-dic) — glosario, responsables solo si se dijeron, voces (proveedor apagado por defecto),
// acta más detallada y «volver a procesar»: {reunion_id, modo: 'reanalizar'|'retranscribir', terminos_extra?, confirmar_aprobada?}.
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

async function enParalelo<T, R>(items: T[], limite: number, fn: (x: T, i: number) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let i = 0;
  async function worker() {
    while (i < items.length) { const k = i++; out[k] = await fn(items[k], k); }
  }
  await Promise.all(Array.from({ length: Math.min(limite, items.length) }, worker));
  return out;
}

const COLS_REUNION = "id, titulo, inicio, proyecto_id, terminos_extra, proyectos:proyecto_id(nombre)";

async function cargarReunion(svc: Any, id: string) {
  const { data } = await svc.from("reuniones").select(COLS_REUNION).eq("id", id).single();
  return { ...data, proyecto_nombre: (data as Any)?.proyectos?.nombre ?? null };
}

interface Contexto {
  personas: { id: string; nombre: string }[];
  participantes: string[];
  glosario: string[];
  promptStt: string;
}

async function cargarContexto(svc: Any, reunion: Any): Promise<Contexto> {
  const [{ data: parts }, { data: activos }, { data: glos }, { data: obras }] = await Promise.all([
    svc.from("reunion_participantes").select("usuario_id, nombre_externo, usuarios:usuario_id(nombre)").eq("reunion_id", reunion.id),
    svc.from("usuarios").select("id, nombre").eq("activo", true).order("nombre").limit(300),
    svc.from("reunion_glosario").select("termino").eq("activo", true),
    svc.from("proyectos").select("nombre").eq("estado", "activo").limit(60),
  ]);
  const participantes = (parts ?? []).map((p: Any) => p.usuarios?.nombre ?? p.nombre_externo).filter(Boolean);
  const terminos = (glos ?? []).map((g: Any) => g.termino);
  const nombresObras = (obras ?? []).map((o: Any) => o.nombre);
  const nombresUsuarios = (activos ?? []).map((u: Any) => u.nombre);
  const extra = reunion.terminos_extra ?? [];
  return {
    personas: activos ?? [],
    participantes,
    glosario: [...extra, ...terminos, ...nombresObras],
    promptStt: construirPromptStt({ participantes, obra: reunion.proyecto_nombre, extra, glosario: terminos, otros: [...nombresObras, ...nombresUsuarios] }),
  };
}

// Transcribe (o reutiliza) cada parte y devuelve los bloques con su minuto.
async function transcribirPartes(svc: Any, g: Any, ctx: Contexto) {
  const stt = resolverSttConfig();
  const voces = resolverDiarizacion((k) => Deno.env.get(k));
  if (!stt && !voces) throw new ErrorUsuario("stt_no_configurado", "La transcripción todavía no está configurada. Ya avisamos a Tecnología.", 503);

  const { data: partes } = await svc.from("reunion_grabacion_partes").select("id, orden, path, segundos, texto").eq("grabacion_id", g.id).order("orden");
  if (!partes?.length) throw new ErrorUsuario("sin_audio", "No llegó ninguna parte de audio.", 409);
  if (g.partes_esperadas && partes.length < g.partes_esperadas) {
    throw new ErrorUsuario("faltan_partes", `Faltan partes de audio por subir (${partes.length} de ${g.partes_esperadas}). Reintenta cuando haya señal.`, 409);
  }

  // Inicio de cada parte (suma de las anteriores).
  let acum = 0;
  const conInicio = partes.map((p: Any) => { const ini = acum; acum += Number(p.segundos) || 0; return { ...p, inicio: ini }; });

  // Transcripción por partes (≤ 25 MB c/u: el proveedor lo exige; la app corta en 5 min). Cada parte se guarda al
  // salir: si se llega al tope por hora, la siguiente corrida sigue desde donde quedó.
  let topado = false;
  const textos = await enParalelo(conInicio, CONCURRENCIA_STT, async (p: Any) => {
    if (p.texto !== null && p.texto !== undefined) return { inicio: p.inicio, texto: p.texto };
    if (topado) return null;
    const { data: blob, error } = await svc.storage.from("reuniones-audio").download(p.path);
    if (error || !blob) throw new ErrorUsuario("audio_ilegible", "No se pudo leer una parte del audio guardado.", 500);
    if (blob.size > 25 * 1024 * 1024) throw new ErrorUsuario("parte_muy_grande", "Una parte del audio pesa más de 25 MB; hay que dividirla.", 413);
    const ext = (p.path.split(".").pop() ?? "m4a").toLowerCase();
    let texto: string;
    try {
      texto = voces
        ? guardarTurnos(await transcribirConVoces(blob, voces, ctx.promptStt.split(", ").filter(Boolean)))
        : await transcribirAudio(blob, ext, stt!, ctx.promptStt);
    } catch (e) {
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
  return { segmentos: segmentosDePartes(textos as { inicio: number; texto: string }[]), segundos: acum };
}

// Claude en streaming: un acta larga tarda más de lo que aguanta una respuesta de una sola pieza.
async function analizar(anthropicKey: string, system: string, contenido: string, maxTokens: number) {
  const res = await fetch("https://api.anthropic.com/v1/messages", {
    method: "POST",
    signal: AbortSignal.timeout(330_000),
    headers: { "x-api-key": anthropicKey, "anthropic-version": "2023-06-01", "content-type": "application/json" },
    body: JSON.stringify({ model: MODELO, max_tokens: maxTokens, system, stream: true, messages: [{ role: "user", content: contenido }] }),
  });
  if (!res.ok || !res.body) {
    const cuerpo = await res.text();
    const err = new ErrorUsuario("ia_fallo", res.status === 429 ? "La IA está ocupada. Reintenta en unos minutos." : "La IA no pudo armar el acta. Ya avisamos a Tecnología.", 502);
    (err as Any).detalle = `Anthropic ${res.status}: ${cuerpo.slice(0, 300)}`;
    throw err;
  }
  let texto = "", entrada = 0, salida = 0, resto = "";
  for await (const trozo of res.body.pipeThrough(new TextDecoderStream())) {
    const lineas = (resto + trozo).split("\n");
    resto = lineas.pop() ?? "";
    for (const linea of lineas) {
      if (!linea.startsWith("data: ")) continue;
      const ev = JSON.parse(linea.slice(6));
      if (ev.type === "content_block_delta") texto += ev.delta?.text ?? "";
      else if (ev.type === "message_start") entrada = ev.message?.usage?.input_tokens ?? 0;
      else if (ev.type === "message_delta") salida = ev.usage?.output_tokens ?? salida;
      else if (ev.type === "error") throw new ErrorUsuario("ia_fallo", "La IA no pudo armar el acta. Reintenta en unos minutos.", 502);
    }
  }
  return { texto, entrada, salida };
}

interface Opciones {
  /** «Rehacer el acta»: la transcripción ya guardada, sin volver a escuchar el audio. */
  segmentosPrevios?: { segundo: number; texto: string; hablante?: string }[];
  permitirAprobada?: boolean;
}

async function procesar(svc: Any, g: Any, reunion: Any, userId: string, opts: Opciones = {}) {
  const anthropicKey = Deno.env.get("ANTHROPIC_API_KEY");
  if (!anthropicKey) throw new ErrorUsuario("ia_no_configurada", "La IA de resúmenes todavía no está configurada. Ya avisamos a Tecnología.", 503);
  const ctx = await cargarContexto(svc, reunion);

  const previos = opts.segmentosPrevios;
  const nuevo = previos ? null : await transcribirPartes(svc, g, ctx);
  if (nuevo && !nuevo.segmentos.length) throw new ErrorUsuario("sin_voz", "No se entendió nada en el audio (¿se grabó con el micrófono tapado?).", 422);
  const { data: actaPrev } = await svc.from("reunion_actas").select("id, aprobada_at, hablantes, transcripcion").eq("reunion_id", reunion.id).maybeSingle();
  const segmentos = previos ?? unirSegmentos(actaPrev?.transcripcion ?? [], nuevo!.segmentos, g.id, g.costo_estimado != null);
  const segundos = nuevo?.segundos ?? (segmentos.at(-1)?.segundo ?? 0) + 300;
  const duracion = (segmentos.at(-1)?.segundo ?? 0) + 300; // toda la reunión, para el tamaño del acta
  if (!segmentos.length) throw new ErrorUsuario("sin_voz", "No se entendió nada en el audio (¿se grabó con el micrófono tapado?).", 422);

  // Quién es quién, confirmado por una persona.
  const { data: asignados } = await svc.from("reunion_hablantes").select("etiqueta, usuario_id, usuarios:usuario_id(nombre)").eq("reunion_id", reunion.id);
  const nombres: Record<string, string> = Object.fromEntries((asignados ?? []).map((h: Any) => [h.etiqueta, h.usuarios?.nombre ?? h.etiqueta]));
  const permitir = opts.permitirAprobada || g?.reemplazar_aprobada === true;
  if (actaPrev?.aprobada_at && !permitir) throw new ErrorUsuario("acta_aprobada", "Esta reunión ya tiene el acta aprobada; no se sobrescribe.", 409);

  const fecha = String(reunion.inicio ?? new Date().toISOString()).slice(0, 10);
  let contexto = `Reunión: ${reunion.titulo}\nFecha: ${fecha}\nObra/proyecto registrado: ${reunion.proyecto_nombre ?? "(ninguno)"}\n` +
    `Participantes registrados (solo sirven para corregir nombres mal escritos): ${ctx.participantes.join(", ") || "(ninguno)"}\n` +
    `Personas de la empresa (id · nombre):\n${ctx.personas.map((p) => `${p.id} · ${p.nombre}`).join("\n")}`;
  if (asignados?.length) {
    contexto += `\nQuién es quién (confirmado; conserva estas etiquetas en "hablantes"):\n` + Object.entries(nombres).map(([e, n]) => `${e} = ${n}`).join("\n");
  }

  const { data: conTarea } = await svc.from("reunion_acuerdos").select("texto").eq("reunion_id", reunion.id).not("tarea_id", "is", null);
  if (conTarea?.length) {
    contexto += `\nAcuerdos que ya tienen tarea creada (NO los repitas, aunque se digan con otras palabras):\n` + conTarea.map((a: Any) => `- ${a.texto}`).join("\n");
  }

  const ia = await analizar(anthropicKey, sistemaActa(ctx.glosario), `${contexto}\n\n--- TRANSCRIPCIÓN ---\n${textoTranscripcion(segmentos, nombres)}`, maxTokensActa(duracion));
  const analisis = extraerJson<Any>(ia.texto);
  if (!analisis) throw new ErrorUsuario("ia_formato", "La IA devolvió el acta en un formato que no pude leer. Reintenta.", 502);

  // Solo se aceptan responsables que SON usuarios del SGC (nunca un id inventado) y que alguien haya nombrado.
  const personas = new Map(ctx.personas.map((p) => [p.id, p.nombre]));
  const acuerdos = normalizarAcuerdos(analisis.acuerdos, personas);
  analisis.acuerdos = acuerdos.map((a) => ({ ...a, responsable_nombre: a.responsable_id ? personas.get(a.responsable_id) : a.responsable_sugerido }));
  for (const h of analisis.hablantes ?? []) if (nombres[h.etiqueta]) h.nombre_probable = nombres[h.etiqueta];

  const costoStt = previos ? 0 : Math.max(1, Math.round(segundos / 60)) * PRECIO_STT_MIN_USD;
  const costo = Number((costoStt + (ia.entrada * PRECIO_IN_USD_M + ia.salida * PRECIO_OUT_USD_M) / 1_000_000).toFixed(4));

  // Escribe el acta borrador y los acuerdos (sin tarea). La versión anterior se guarda antes de reemplazarla.
  if (actaPrev) {
    const { error } = await svc.rpc("reunion_acta_versionar", { p_reunion_id: reunion.id, p_por: userId });
    if (error) throw new Error(`reunion_acta_versionar: ${error.message}`);
  }
  const resumen = [analisis.resumen_corto, ...(analisis.resumen_detallado ?? []).map((t: Any) => `\n${t.tema}\n${t.texto}`)].filter(Boolean).join("\n");
  const fila = {
    reunion_id: reunion.id, resumen, origen: "grabacion", transcripcion: segmentos, hablantes: analisis.hablantes ?? [], analisis,
    procesado_at: new Date().toISOString(), costo_estimado: costo, aprobada_por: null, aprobada_at: null, enviada_at: null,
  };
  const { error: eActa } = actaPrev
    ? await svc.from("reunion_actas").update(fila).eq("id", actaPrev.id)
    : await svc.from("reunion_actas").insert(fila);
  if (eActa) throw new Error(`reunion_actas: ${eActa.message}`);

  // Los acuerdos con tarea no se tocan; los demás se reemplazan.
  await svc.from("reunion_acuerdos").delete().eq("reunion_id", reunion.id).is("tarea_id", null);
  const nuevos = sinDuplicar(acuerdos, (conTarea ?? []).map((a: Any) => a.texto));
  if (nuevos.length) {
    const { error } = await svc.from("reunion_acuerdos").insert(nuevos.map((a) => ({ reunion_id: reunion.id, ...a })));
    if (error) throw new Error(`reunion_acuerdos: ${error.message}`);
  }
  await svc.from("reuniones").update({ estado: "acta_borrador" }).eq("id", reunion.id)
    .in("estado", ["programada", "en_curso", "acta_borrador", ...(permitir ? ["acta_aprobada"] : [])]);
  if (g) {
    // El texto por parte era temporal: ya está en el acta.
    await svc.from("reunion_grabacion_partes").update({ texto: null }).eq("grabacion_id", g.id);
    await svc.from("reunion_grabaciones").update({ estado: "lista", error: null, costo_estimado: costo, reemplazar_aprobada: false, updated_at: new Date().toISOString() }).eq("id", g.id);
  }
  await svc.rpc("notificar", {
    p_usuario: userId, p_tipo: "info", p_titulo: "Tu acta está lista para revisar",
    p_mensaje: `${reunion.titulo}: revisa el borrador y apruébalo.`, p_ruta: `/reuniones/${reunion.id}`,
  });
  return { ok: true, acuerdos: nuevos.length, costo_estimado: costo };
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
    .in("estado", ["procesando", "subiendo"]).lt("updated_at", hace15).is("audio_borrado_at", null).order("updated_at").limit(100);
  // Las «subiendo» incompletas (pestaña cerrada) no deben ocupar el cupo de las que sí se pueden procesar.
  const listas = (cand ?? []).filter((g: Any) => g.estado !== "subiendo" || (g.partes_esperadas && g.partes_subidas >= g.partes_esperadas)).slice(0, 3);
  const out: Any[] = [];
  for (const g of listas) {
    const reu = await cargarReunion(svc, g.reunion_id);
    await svc.from("reunion_grabaciones").update({ estado: "procesando", error: null, updated_at: new Date().toISOString() }).eq("id", g.id);
    try { out.push({ id: g.id, ...(await procesar(svc, g, reu, g.creada_por)) }); }
    catch (e) {
      if (e instanceof EnEspera) { await dejarEnEspera(svc, g.id, e.message); out.push({ id: g.id, en_espera: e.message }); continue; }
      const amable = e instanceof ErrorUsuario ? e.message : "No se pudo procesar la reunión. Ya avisamos a Tecnología.";
      await svc.from("reunion_grabaciones").update({ estado: "error", error: amable, reemplazar_aprobada: false, updated_at: new Date().toISOString() }).eq("id", g.id);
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
  const svc = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const grabacionId = body.grabacion_id as string | undefined;

  // Corre `procesar` y traduce los fallos. `g` es null cuando solo se rehace el acta.
  const correr = async (g: Any, reu: Any, userId: string, opciones: Opciones) => {
    try {
      return json(await procesar(svc, g, reu, userId, opciones));
    } catch (e) {
      if (e instanceof EnEspera) { await dejarEnEspera(svc, g.id, e.message); return json({ ok: true, en_espera: true, mensaje: e.message }); }
      const amable = e instanceof ErrorUsuario ? e.message : "No se pudo procesar la reunión. Ya avisamos a Tecnología.";
      const detalle = (e as Any)?.detalle ?? (e instanceof Error ? e.message : String(e));
      if (g) await svc.from("reunion_grabaciones").update({ estado: e instanceof ErrorUsuario && e.codigo === "faltan_partes" ? "subiendo" : "error", error: amable, reemplazar_aprobada: false, updated_at: new Date().toISOString() }).eq("id", g.id);
      // Reporte con el detalle técnico (solo lo ve Tecnología): el usuario recibe el mensaje en palabras simples.
      await caller.rpc("report_app_error", {
        p_error_type: "other", p_message: `reunion-procesar: ${detalle}`.slice(0, 500), p_stack: null, p_context: { grabacion_id: g?.id ?? null, reunion_id: reu.id },
        p_device_brand: "edge", p_device_model: "reunion-procesar", p_os_version: "deno", p_app_version: null, p_platform: "web", p_source: "web",
      }).then(() => undefined, () => undefined);
      return json({ error: amable, codigo: e instanceof ErrorUsuario ? e.codigo : "error" }, e instanceof ErrorUsuario ? e.status : 500);
    }
  };

  // EO11 — volver a procesar una reunión que ya tiene grabación o transcripción.
  if (!grabacionId) {
    const reunionId = body.reunion_id as string | undefined;
    const modo = body.modo as string | undefined;
    if (!reunionId || (modo !== "reanalizar" && modo !== "retranscribir")) return json({ error: "Falta reunion_id o modo." }, 400);
    const { data: puede } = await caller.rpc("reunion_puede_procesar", { p_reunion_id: reunionId });
    if (!puede) return json({ error: "Solo el organizador, quien grabó o un administrador puede volver a procesarla." }, 403);
    if (Array.isArray(body.terminos_extra)) {
      const terminos = body.terminos_extra.map((t: unknown) => String(t).trim().slice(0, 60)).filter(Boolean).slice(0, 30);
      await svc.from("reuniones").update({ terminos_extra: terminos }).eq("id", reunionId);
    }
    const { data: acta } = await svc.from("reunion_actas").select("aprobada_at, transcripcion").eq("reunion_id", reunionId).maybeSingle();
    const confirmar = body.confirmar_aprobada === true;
    if (acta?.aprobada_at && !confirmar) {
      return json({ error: "El acta ya está aprobada. Confirma que quieres rehacerla: vuelve a borrador.", codigo: "acta_aprobada" }, 409);
    }
    const reu = await cargarReunion(svc, reunionId);
    const { data: grabs } = await svc.from("reunion_grabaciones").select("*").eq("reunion_id", reunionId).order("created_at", { ascending: false });
    if ((grabs ?? []).some((x: Any) => x.estado === "procesando")) return json({ ok: true, ya_en_proceso: true });
    if (modo === "reanalizar") {
      if (!acta?.transcripcion?.length) return json({ error: "No hay transcripción guardada. Usa «Volver a transcribir el audio».", codigo: "sin_transcripcion" }, 409);
      return correr(null, reu, u.user.id, { segmentosPrevios: acta.transcripcion, permitirAprobada: confirmar });
    }
    const g = (grabs ?? []).find((x: Any) => !x.audio_borrado_at && (x.estado === "lista" || x.estado === "error"));
    if (!g) return json({ error: "El audio ya no está (se guarda 90 días). Puedes rehacer el acta con la transcripción guardada.", codigo: "sin_audio" }, 409);
    await svc.from("reunion_grabacion_partes").update({ texto: null }).eq("grabacion_id", g.id);
    await svc.from("reunion_grabaciones").update({ estado: "procesando", error: null, reemplazar_aprobada: confirmar, updated_at: new Date().toISOString() }).eq("id", g.id);
    return correr({ ...g, reemplazar_aprobada: confirmar }, reu, u.user.id, {});
  }

  // La RLS de reunion_grabaciones filtra por «quien la ve»; además solo quien grabó (o admin) la procesa.
  const { data: visible } = await caller.from("reunion_grabaciones").select("id, creada_por").eq("id", grabacionId).maybeSingle();
  if (!visible) return json({ error: "No tienes acceso a esta grabación." }, 403);
  const { data: esAdmin } = await caller.rpc("is_admin");
  if (visible.creada_por !== u.user.id && !esAdmin) return json({ error: "Solo quien grabó puede procesarla." }, 403);

  const { data: g } = await svc.from("reunion_grabaciones").select("*").eq("id", grabacionId).single();
  if (g.estado === "procesando") return json({ ok: true, ya_en_proceso: true });
  if (g.estado === "lista") return json({ ok: true, ya_lista: true });
  const reu = await cargarReunion(svc, g.reunion_id);

  await svc.from("reunion_grabaciones").update({ estado: "procesando", error: null, updated_at: new Date().toISOString() }).eq("id", g.id);
  return correr(g, reu, g.creada_por, {});
});
