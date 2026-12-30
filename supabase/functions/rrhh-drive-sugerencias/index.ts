import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "../_shared/cors.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";
import { envRequerido } from "../_shared/env.ts";
import { tokenGoogle } from "../_shared/google-token.ts";
import { GrupoRol, sugerenciasPorRol } from "../_shared/drive-sugerencias.ts";

// EO2-f — sugiere carpetas de Drive para un empleado nuevo según lo que comparten los demás de su rol.
// Solo metadatos (id/nombre de carpeta) con la delegación de LECTURA de la cuenta de servicio.
// NO comparte nada. Sin GOOGLE_SERVICE_ACCOUNT_JSON o sin delegación → { disponible:false }.

const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SUPABASE_ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
const SERVICE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");
const SA_JSON = Deno.env.get("GOOGLE_SERVICE_ACCOUNT_JSON");

// deno-lint-ignore no-explicit-any
type Any = any;

Deno.serve(edgeSeguro({ nombre: "rrhh-drive-sugerencias" }, async (req: Request) => {
  const cors = corsHeaders(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...cors, "Content-Type": "application/json" } });
  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: cors });
  if (req.method !== "POST") return json({ error: "Método no permitido" }, 405);

  const authHeader = req.headers.get("Authorization");
  if (!authHeader) return json({ error: "No autorizado" }, 401);
  const comoUsuario = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, { db: { schema: "sgc" }, global: { headers: { Authorization: authHeader } } });
  const { data: userData, error: userErr } = await comoUsuario.auth.getUser();
  if (userErr || !userData?.user) return json({ error: "Sesión inválida" }, 401);

  const { error: oauthErr } = await comoUsuario.rpc("rechazar_si_cliente_oauth");
  if (oauthErr) return json({ error: "Esta acción no está permitida desde un conector externo (Claude)." }, 403);
  const { data: puede, error: permisoErr } = await comoUsuario.rpc("puede_ver_submodulo", { p_key: "rrhh.ingreso" });
  if (permisoErr) throw new Error(permisoErr.message);
  if (puede !== true) return json({ error: "Sin permiso" }, 403);

  const body = await req.json().catch(() => ({})) as { empleado_id?: unknown };
  const empleadoId = typeof body.empleado_id === "string" ? body.empleado_id : "";
  if (!/^[0-9a-f-]{36}$/i.test(empleadoId)) return json({ error: "Falta el empleado" }, 400);

  if (!SA_JSON) return json({ disponible: false, carpetas: [], motivo: "no_configurado" });

  const admin = createClient(SUPABASE_URL, SERVICE_KEY, { db: { schema: "sgc" } });
  const { data: emp, error: empErr } = await admin.from("empleados").select("usuario_id").eq("id", empleadoId).maybeSingle();
  if (empErr) throw new Error(empErr.message);
  if (!emp) return json({ error: "Empleado no encontrado" }, 404);
  if (!emp.usuario_id) return json({ disponible: true, carpetas: [], motivo: "sin_usuario" });

  const { data: suyos, error: rolesErr } = await admin.from("usuarios_roles").select("rol_id").eq("usuario_id", emp.usuario_id);
  if (rolesErr) throw new Error(rolesErr.message);
  const rolIds = (suyos ?? []).map((r: Any) => r.rol_id as number);
  if (rolIds.length === 0) return json({ disponible: true, carpetas: [], motivo: "sin_usuario" });

  const { data: pares, error: paresErr } = await admin.from("usuarios_roles")
    .select("rol_id, usuario_id").in("rol_id", rolIds).neq("usuario_id", emp.usuario_id);
  if (paresErr) throw new Error(paresErr.message);
  const ids = [...new Set((pares ?? []).map((p: Any) => p.usuario_id as string))];
  const { data: usuarios, error: usuariosErr } = await admin.from("usuarios")
    .select("id, email").in("id", ids).eq("activo", true).eq("es_prueba", false).eq("es_externo", false)
    .is("fusionado_en", null).ilike("email", "%@constructorasd.com");
  if (usuariosErr) throw new Error(usuariosErr.message);
  const correoDe = new Map((usuarios ?? []).map((u: Any) => [u.id as string, String(u.email).toLowerCase()]));
  const grupos: GrupoRol[] = rolIds.map((rol_id) => ({
    rol_id,
    correos: (pares ?? []).filter((p: Any) => p.rol_id === rol_id && correoDe.has(p.usuario_id)).map((p: Any) => correoDe.get(p.usuario_id)!),
  }));

  return json(await sugerenciasPorRol(grupos, {
    token: (correo, scope) => tokenGoogle({ saJson: SA_JSON, subject: correo, scope }),
  }));
}));
