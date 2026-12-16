import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { envRequerido } from "../_shared/env.ts";
import { zipDePack, type ArchivoSkill } from "../_shared/claude-zips.ts";

// ============================================================================
// DM1 (ronda DM, PROMPT 140 F1) — DM-12: zip de un pack completo (Setup inicial
// o uno por rol) con LEEME + guías + las skills que el pack trae, en un solo
// archivo. Respeta RLS: solo arma el zip con las skills que el que pide SÍ
// puede ver (lo mismo que vería en la biblioteca).
// ============================================================================

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SERVICE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function leemePack(nombrePack: string, skills: string[], otros: string[]): string {
  const fecha = new Date().toISOString().slice(0, 10);
  return [
    `# ${nombrePack} (generado ${fecha})`,
    "",
    "Cada archivo `.zip` de esta carpeta es UNA skill, lista para subir tal cual (no lo descomprimas).",
    "",
    "## Skills",
    ...skills.map((i) => `- ${i}`),
    ...(otros.length ? ["", "## Guías", ...otros.map((i) => `- ${i}`)] : []),
    "",
    "## Cómo subirlas a tu Claude",
    "1. Abre Claude (claude.ai o Claude Desktop) → Configuración → Capacidades → Skills.",
    "2. Toca «Subir skill» y elige uno de los `.zip` de esta carpeta. Repite con cada uno.",
    "3. Actívala para tu cuenta. En el celular se sincroniza sola desde tu cuenta.",
    "",
    "**Regla de oro de datos:** no pegues en Claude cédulas, claves, contraseñas, datos de nómina ni contratos completos de terceros. Claude solo ve lo que tu usuario ya ve en el SGC.",
  ].join("\n");
}

async function manejar(req: Request): Promise<Response> {
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);
  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "No autorizado." }, 401);

  const caller = createClient(SUPABASE_URL, ANON_KEY, { global: { headers: { Authorization: authHeader } }, db: { schema: "sgc" } });
  const { data: userData, error: userError } = await caller.auth.getUser();
  if (userError || !userData.user) return json({ error: "No autorizado." }, 401);

  const body = await req.json().catch(() => ({}));
  const packId = body.pack_id as string | undefined;
  if (!packId) return json({ error: "Falta pack_id." }, 400);

  const { data: pack } = await caller.from("claude_packs").select("id, nombre, slug").eq("id", packId).maybeSingle();
  if (!pack) return json({ error: "Paquete no encontrado." }, 404);

  const { data: items } = await caller
    .from("claude_pack_items")
    .select("tipo_item, titulo, contenido, orden, skill_id, claude_skills(id, nombre, slug, version_actual)")
    .eq("pack_id", packId)
    .order("orden");

  const svc = createClient(SUPABASE_URL, SERVICE_KEY);
  const notas: { name: string; data: Uint8Array }[] = [];
  const skillsZip: ArchivoSkill[] = [];
  const nombresSkills: string[] = [];
  const nombresOtros: string[] = [];
  const sinArchivo: string[] = [];

  for (const it of items ?? []) {
    if (it.tipo_item !== "skill") {
      if (it.contenido) {
        notas.push({ name: `guias/${(it.titulo ?? "nota").replace(/[^a-z0-9-]+/gi, "-")}.md`, data: new TextEncoder().encode(it.contenido) });
        nombresOtros.push(it.titulo ?? "Nota");
      }
      continue;
    }
    // RLS de la select de arriba ya filtró: si claude_skills viene null, esa
    // skill no era visible para esta persona (join con RLS de claude_skills).
    const skill = it.claude_skills as { id: string; nombre: string; slug: string; version_actual: number } | null;
    if (!skill) continue;
    const { data: version } = await caller
      .from("claude_skill_versiones")
      .select("storage_path")
      .eq("skill_id", skill.id)
      .eq("version", skill.version_actual)
      .maybeSingle();
    if (!version) { sinArchivo.push(skill.nombre); continue; }
    const { data: archivo } = await svc.storage.from("claude-skills").download(version.storage_path);
    if (!archivo) { sinArchivo.push(skill.nombre); continue; }
    const nombreArchivo = version.storage_path.split("/").pop() ?? `${skill.slug}.md`;
    skillsZip.push({ slug: skill.slug, nombreArchivo, datos: new Uint8Array(await archivo.arrayBuffer()) });
    nombresSkills.push(skill.nombre);
  }

  // EJ2 — nada de «zip vacío en silencio»: si ninguna skill tiene archivo, se dice la causa real.
  if (skillsZip.length === 0 && notas.length === 0) {
    return json({
      error: sinArchivo.length
        ? `Las skills de este paquete todavía no tienen archivo (${sinArchivo.join(", ")}). Ya avisamos a Tecnología.`
        : "Este paquete no tiene contenido que puedas ver.",
      codigo: sinArchivo.length ? "sin_archivo" : "vacio",
    }, 404);
  }

  const zip = zipDePack(skillsZip, leemePack(pack.nombre, nombresSkills, nombresOtros), notas);
  return new Response(zip, {
    status: 200,
    headers: { "Content-Type": "application/zip", "Content-Disposition": `attachment; filename="${pack.slug}.zip"` },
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
