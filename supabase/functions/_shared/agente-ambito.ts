import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { corsHeaders } from "./cors.ts";
import { edgeSeguro } from "./edge-seguro.ts";
import { envRequerido } from "./env.ts";
import { agenteFrenado } from "./agente-pausa.ts";
import type { HallazgoAmbito } from "./agentes-ambito-reglas.ts";

// ============================================================================
// ED F8 — esqueleto común de los 5 agentes de ámbito (Flota / Inventario).
// Molde: agente-vigia (envRequerido, pausa, tope diario, edgeSeguro, CORS).
//
// Dos formas de invocarlo:
//   · pg_cron con `x-sync-secret` (INFRA_SYNC_SECRET).
//   · «Ejecutar ahora»: sesión real del usuario (admin, o es_flota_elevado /
//     es_inventario_elevado según el ámbito del agente).
//
// LÍMITE: solo detecta. Abre hallazgos (dedupe por clave_dedupe), avisa alta/crítica
// vía sgc.notificar_usuarios (dentro de agente_hallazgo_abrir) y guarda informes.
// NUNCA escribe sobre inventario, conduces ni dinero. Sin IA, costo 0.
// ============================================================================

export type Ambito = "flota" | "inventario";

export interface ResultadoAgente {
  hallazgos: HallazgoAmbito[];
  /** Texto corto para el evento (lo que ve la oficina). */
  resumen: string;
  /** El Resumen de Raykler no abre hallazgos: no cierra los ajenos. */
  sinHallazgos?: boolean;
  extra?: Record<string, unknown>;
}

export interface DefAgenteAmbito {
  clave: string;
  ambito: Ambito;
  /** Ámbitos cuyos usuarios elevados pueden pulsar «Ejecutar ahora» (por defecto, el propio). */
  ambitosPermitidos?: Ambito[];
  // deno-lint-ignore no-explicit-any
  ejecutar: (svc: any, ahoraIso: string) => Promise<ResultadoAgente>;
}

function json(req: Request, body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders(req), "Content-Type": "application/json" } });
}

export function servirAgenteAmbito(def: DefAgenteAmbito) {
  const SUPABASE_URL = envRequerido("SUPABASE_URL");
  const SUPABASE_SERVICE_ROLE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");

  return edgeSeguro({ nombre: `agente-${def.clave}` }, async (req: Request) => {
    if (req.method === "OPTIONS") return new Response(null, { status: 204, headers: corsHeaders(req) });
    if (req.method !== "POST") return json(req, { error: "Método no permitido" }, 405);

    const secret = req.headers.get("x-sync-secret");
    const esCron = !!secret && secret === Deno.env.get("INFRA_SYNC_SECRET");

    if (!esCron) {
      const authHeader = req.headers.get("Authorization") ?? "";
      if (!authHeader.replace("Bearer ", "")) return json(req, { error: "No autenticado", error_code: "no_auth" }, 401);
      const userClient = createClient(SUPABASE_URL, envRequerido("SUPABASE_ANON_KEY"), { global: { headers: { Authorization: authHeader } } });
      const { data: userData } = await userClient.auth.getUser();
      if (!userData?.user?.id) return json(req, { error: "Sesión inválida", error_code: "sesion_invalida" }, 401);
      const permitidos = def.ambitosPermitidos ?? [def.ambito];
      const [{ data: esAdmin }, { data: esFlota }, { data: esInv }] = await Promise.all([
        userClient.schema("sgc").rpc("is_admin"),
        permitidos.includes("flota") ? userClient.schema("sgc").rpc("es_flota_elevado") : Promise.resolve({ data: false }),
        permitidos.includes("inventario") ? userClient.schema("sgc").rpc("es_inventario_elevado") : Promise.resolve({ data: false }),
      ]);
      if (!esAdmin && !esFlota && !esInv) {
        return json(req, { error: "No tienes permiso para ejecutar este agente.", error_code: "no_autorizado" }, 403);
      }
    }

    const svc = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { db: { schema: "sgc" } });

    if (await agenteFrenado(svc, def.clave)) return json(req, { ok: true, pausado: true, agente: def.clave });

    const { data: agente } = await svc.from("agentes").select("id").eq("clave", def.clave).maybeSingle();
    const agenteId: string | null = agente?.id ?? null;
    if (!agenteId) return json(req, { error: "Agente no registrado.", error_code: "agente_desconocido" }, 404);

    // Tope diario: estos agentes no usan IA (costo 0), así que siempre corren; se deja constancia.
    const { data: bajoTope } = await svc.rpc("agente_bajo_tope", { p_agente: def.clave });

    const ahoraIso = new Date().toISOString();
    const r = await def.ejecutar(svc, ahoraIso);

    let nuevos = 0;
    if (!r.sinHallazgos) {
      for (const h of r.hallazgos) {
        const { data: id } = await svc.rpc("agente_hallazgo_abrir", {
          p_clave: def.clave, p_severidad: h.severidad, p_titulo: h.titulo, p_detalle: h.detalle,
          p_origen: h.origen, p_dedupe: h.dedupe, p_ruta: h.ruta,
        });
        if (id) nuevos++;
      }
      await svc.rpc("agente_hallazgos_cerrar_ausentes", { p_clave: def.clave, p_vigentes: r.hallazgos.map((h) => h.dedupe) });
    }

    const urgente = r.hallazgos.some((h) => h.severidad === "alta" || h.severidad === "critica");
    await svc.from("agente_eventos").insert({
      agente_id: agenteId, tipo: "ronda", estado: urgente ? "esperando_ok" : "observando", resumen: r.resumen,
      evidencia_json: { hallazgos: r.hallazgos.length, nuevos, via: esCron ? "cron" : "manual", bajo_tope: bajoTope !== false, ...(r.extra ?? {}) },
    });

    return json(req, { ok: true, agente: def.clave, hallazgos: r.hallazgos.length, nuevos });
  });
}
