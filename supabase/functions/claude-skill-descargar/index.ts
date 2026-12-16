import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { zipDeSkill } from "../_shared/claude-zips.ts";

// ============================================================================
// DM1 (ronda DM, PROMPT 140 F1) — DM-08: descarga de una skill ya (zip válido).
// EJ2: el zip trae `<slug>/SKILL.md` y NADA más (sin LEEME adentro); los pasos de subida viven en la pantalla. RLS la aplica el
// cliente con el JWT de quien pide (no se usa service_role para decidir qué ve).
// ============================================================================

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

async function manejar(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "No autorizado." }, 401);

  const caller = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, db: { schema: "sgc" } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: "No autorizado." }, 401);

  const body = await req.json().catch(() => ({}));
  const skillId = body.skill_id as string | undefined;
  if (!skillId) return json({ error: "Falta skill_id." }, 400);

  // Esta select pasa por RLS de sgc.claude_skills (lo mío + publicado para mi
  // rol/empresa): si no la puede ver, data vuelve null y se corta aquí.
  const { data: skill } = await caller
    .from("claude_skills")
    .select("id, nombre, slug, version_actual")
    .eq("id", skillId)
    .maybeSingle();
  if (!skill) return json({ error: "No tienes acceso a esta skill." }, 403);

  const { data: version } = await caller
    .from("claude_skill_versiones")
    .select("storage_path")
    .eq("skill_id", skillId)
    .eq("version", skill.version_actual)
    .maybeSingle();
  if (!version) return json({ error: "Esta skill todavía no tiene archivo. Ya avisamos a Tecnología.", codigo: "sin_archivo" }, 404);

  const svc = createClient(SUPABASE_URL, SERVICE_KEY);
  const { data: archivo, error: descargaError } = await svc.storage.from("claude-skills").download(version.storage_path);
  if (descargaError || !archivo) return json({ error: "No se pudo leer el archivo de la skill. Ya avisamos a Tecnología.", codigo: "archivo_ilegible" }, 500);

  // EJ2 — zip listo para «Subir skill» (<slug>/SKILL.md); las instrucciones van en la pantalla del SGC, no adentro.
  const nombreArchivo = version.storage_path.split("/").pop() ?? `${skill.slug}.md`;
  const zip = zipDeSkill({ slug: skill.slug, nombreArchivo, datos: new Uint8Array(await archivo.arrayBuffer()) });

  return new Response(zip, {
    status: 200,
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${skill.slug}.zip"` },
  });
}

// CY21/DS-26 — CORS común (_shared/cors.ts): estas edges las llama el navegador con fetch + Authorization (preflight).
Deno.serve(async (req) => {
  const cors = construirCors(req);
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  const res = await manejar(req);
  for (const [k, v] of Object.entries(cors)) res.headers.set(k, v);
  return res;
});
