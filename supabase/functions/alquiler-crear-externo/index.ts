import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders as construirCors } from "../_shared/cors.ts";
import { envRequerido } from "../_shared/env.ts";

// EM10 — crea la persona EXTERNA (del cliente) que reportará las horas de una máquina alquilada.
// Usuario con contraseña temporal (lo crea quien gestiona el alquiler; el externo no recibe correo).
// Rol `alquiler_externo` = solo el módulo `alquiler`. Si algo falla después de crear el usuario de Auth, se revierte todo.
// Solo la gestión de alquiler puede llamarla (se verifica con sgc.alquiler_gestor() usando el token del propio llamador).

Deno.serve(async (req: Request) => {
  const corsHeaders = construirCors(req);
  const json = (body: unknown, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, "Content-Type": "application/json" } });

  if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders });
  if (req.method !== "POST") return json({ error: "Método no permitido." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) return json({ error: "No autenticado." }, 401);

    const supabaseUrl = envRequerido("SUPABASE_URL");
    const anonKey = envRequerido("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

    const caller = createClient(supabaseUrl, anonKey, { global: { headers: { Authorization: authHeader } } });
    const { data: u, error: uErr } = await caller.auth.getUser();
    if (uErr || !u.user) return json({ error: "Sesión inválida." }, 401);
    const { error: oauthErr } = await caller.schema("sgc").rpc("rechazar_si_cliente_oauth");
    if (oauthErr?.code === "42501") return json({ error: "Esta acción no está permitida desde un conector externo (Claude)." }, 403);
    const { data: gestor } = await caller.schema("sgc").rpc("alquiler_gestor");
    if (!gestor) return json({ error: "No tienes permiso para crear personas externas de alquiler." }, 403);

    const b = await req.json();
    const contratoId = String(b.contratoId ?? "");
    const nombre = String(b.nombre ?? "").trim();
    const telefono = String(b.telefono ?? "").replace(/\D/g, "");
    const password = String(b.password ?? "");
    const papel = b.papel === "supervisor" ? "supervisor" : "operador";
    let correo = String(b.correo ?? "").trim().toLowerCase();
    if (!/^[0-9a-f-]{36}$/i.test(contratoId)) return json({ error: "Falta el contrato." }, 400);
    if (nombre.length < 2) return json({ error: "El nombre es obligatorio." }, 400);
    if (telefono.length < 7) return json({ error: "El teléfono es obligatorio (se usa como usuario si no hay correo)." }, 400);
    if (password.length < 8) return json({ error: "La contraseña temporal debe tener al menos 8 caracteres." }, 400);
    // Sin correo real: usuario sintético que no recibe correo (entra con usuario + contraseña).
    if (!correo) correo = `${telefono}@externo.constructorasd.com`;
    if (!correo.includes("@")) return json({ error: "Correo no válido." }, 400);

    const admin = createClient(supabaseUrl, serviceRoleKey, { db: { schema: "sgc" } });
    const { data: rol } = await admin.from("roles").select("id").eq("codigo", "alquiler_externo").single();
    if (!rol) return json({ error: "Falta el rol alquiler_externo (aplica la migración EM10)." }, 500);

    const { data: created, error: cErr } = await admin.auth.admin.createUser({
      email: correo, password, email_confirm: true, user_metadata: { nombre, externo: true },
    });
    if (cErr || !created.user) return json({ error: cErr?.message ?? "No se pudo crear el usuario." }, 400);
    const id = created.user.id;

    const revertir = async () => {
      await admin.from("usuarios_roles").delete().eq("usuario_id", id);
      await admin.from("usuarios").delete().eq("id", id);
      await admin.auth.admin.deleteUser(id);
    };

    const { error: pErr } = await admin.from("usuarios").insert({
      id, nombre, email: correo, telefono, activo: true, debe_cambiar_password: true, es_externo: true,
    });
    if (pErr) { await admin.auth.admin.deleteUser(id); return json({ error: `No se pudo crear el perfil: ${pErr.message}` }, 400); }

    const { error: rErr } = await admin.from("usuarios_roles").insert({ usuario_id: id, rol_id: rol.id, asignado_por: u.user.id });
    if (rErr) { await revertir(); return json({ error: `No se pudo asignar el rol: ${rErr.message}` }, 400); }

    // La asignación al contrato va con el token del llamador (la RPC verifica que sea gestor).
    const { error: aErr } = await caller.schema("sgc").rpc("alquiler_persona_asignar", {
      p_contrato: contratoId, p_usuario: id, p_papel: papel, p_externo: true,
    });
    if (aErr) { await revertir(); return json({ error: aErr.message }, 400); }

    await admin.from("audit_log").insert({
      actor_id: u.user.id, action: "usuario_externo_alquiler_creado", target_user_id: id,
      metadata: { contratoId, papel, correo_sintetico: correo.endsWith("@externo.constructorasd.com") },
    });

    return json({ userId: id, usuario: correo, papel });
  } catch (e) {
    return json({ error: e instanceof Error ? e.message : "Error desconocido." }, 500);
  }
});
