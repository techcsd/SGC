import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { createClient } from "jsr:@supabase/supabase-js@2";
import { configDesdeEntorno, OdooClient, OdooError, verificarHostEscritura } from "../_shared/odoo-client.ts";
import { escrituraOdooHabilitada, seleccionarAdaptadoresOc } from "../_shared/odoo-oc.ts";
import { seleccionarAdaptadoresProveedores } from "../_shared/odoo-proveedores.ts";
import { crearProductoMock, crearProductoReal } from "../_shared/odoo-productos.ts";
import { CacheOdoo, ttlDesdeEntorno } from "../_shared/odoo-cache.ts";
import { LimitePorUsuario } from "../_shared/odoo-limite.ts";
import { CircuitoOdoo } from "../_shared/odoo-circuito.ts";
import { SemaforoOdoo } from "../_shared/odoo-semaforo.ts";
import { envRequerido } from "../_shared/env.ts";
import { edgeSeguro } from "../_shared/edge-seguro.ts";
import { ACCIONES, type Accion } from "./acciones.ts";
import { type Capacidades, type Deps, manejar } from "./handler.ts";

// PoC "Odoo como fuente de verdad" — gateway de SOLO LECTURA (stock). Ver
// docs/EVALUACION-ACCESO-DIRECTO-ODOO-2026-10-16.md. Secrets: ODOO_URL, ODOO_DB,
// ODOO_USER, ODOO_API_KEY, ODOO_COMPANY_ID (opcional, 1). Opcionales:
// ODOO_CACHE_TTL_S_<ACCION> (0 = sin caché), ODOO_CORS_ORIGINS (lista separada
// por comas), ODOO_CIRCUITO_UMBRAL/ODOO_CIRCUITO_ENFRIAMIENTO_MS (CY23) y
// ODOO_MAX_CONCURRENTE (CY23, semáforo global). CY24 Fase C: las escrituras de OC
// van a Odoo SOLO con ODOO_ESCRITURA_HABILITADA=true; si no, adaptadores mock.
const SUPABASE_URL = envRequerido("SUPABASE_URL");
const SUPABASE_ANON_KEY = envRequerido("SUPABASE_ANON_KEY");
// CY24 Fase C — compras.crear necesita service role (D5: el edge relee todo, nunca confía en el cliente).
const SUPABASE_SERVICE_ROLE_KEY = envRequerido("SUPABASE_SERVICE_ROLE_KEY");

const ORIGENES_POR_DEFECTO = [
  "https://sgcconstructorasd.com",
  "https://sgc-ashen.vercel.app",
  "https://dev.sgcconstructorasd.com",
  "https://app.sgcconstructorasd.com",
  "https://app-dev.sgcconstructorasd.com",
  "http://localhost:4200",
];

let cliente: OdooClient | null = null; // reutiliza el uid autenticado entre requests del isolate
let adminCliente: ReturnType<typeof createClient> | null = null; // CY24 Fase C — reutiliza el cliente service role entre requests del isolate

const obtenerOdoo = () => (cliente ??= new OdooClient(configDesdeEntorno()));

const caches = Object.fromEntries(
  ACCIONES.map((a) => [a, new CacheOdoo(ttlDesdeEntorno(a))]),
) as Record<Accion, CacheOdoo>;

const deps: Deps = {
  async autenticar(authHeader: string): Promise<Capacidades | null> {
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      db: { schema: "sgc" }, global: { headers: { Authorization: authHeader } },
    });
    const { data: u, error: uErr } = await supabase.auth.getUser();
    if (uErr && (uErr.name === "AuthRetryableFetchError" || (uErr.status ?? 0) >= 500)) throw uErr; // infraestructura → 503
    if (uErr || !u?.user) return null; // JWT inválido o vencido
    const { data: cap, error } = await supabase.rpc("capacidades_asistente");
    if (error) throw new Error(`capacidades_asistente: ${error.message}`); // infraestructura → 503
    if (!cap) return null;
    return { usuario_id: u.user.id, es_admin: !!cap.es_admin, modulos: Array.isArray(cap.modulos) ? cap.modulos : [] };
  },
  odoo: obtenerOdoo,
  adaptadorOc: {
    ...seleccionarAdaptadoresOc(escrituraOdooHabilitada(), obtenerOdoo),
    ...seleccionarAdaptadoresProveedores(escrituraOdooHabilitada(), obtenerOdoo),
    crearProducto: escrituraOdooHabilitada() ? crearProductoReal(obtenerOdoo) : crearProductoMock,
  },
  // DS-08: traslados.crear/validar/cancelar/devolver solo si ODOO_ESCRITURA_HABILITADA y el host pasa la guardia DS-02.
  bloqueoEscrituraTraslados() {
    if (!escrituraOdooHabilitada()) return "La escritura hacia Odoo está deshabilitada en este entorno.";
    try { verificarHostEscritura(configDesdeEntorno().url); } catch (e) {
      if (e instanceof OdooError) return "El servidor Odoo configurado no está autorizado para escritura.";
      throw e;
    }
    return null;
  },
  // Con el JWT del USUARIO (no service role): la función decide por auth.uid(). Solo lectura.
  async puedeVerBodega(authHeader: string, bodegaId: string): Promise<boolean> {
    const supabase = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      db: { schema: "sgc" }, global: { headers: { Authorization: authHeader } },
    });
    const { data, error } = await supabase.rpc("puede_ver_inventario_bodega", { p_bodega_id: bodegaId });
    if (error) throw new Error(`puede_ver_inventario_bodega: ${error.message}`); // infraestructura -> 500 genérico
    return data === true;
  },
  admin: () => (adminCliente ??= createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, { db: { schema: "sgc" } })),
  caches,
  limite: new LimitePorUsuario(),
  circuito: new CircuitoOdoo(
    Number(Deno.env.get("ODOO_CIRCUITO_UMBRAL") ?? "5"),
    Number(Deno.env.get("ODOO_CIRCUITO_ENFRIAMIENTO_MS") ?? "30000"),
  ),
  semaforo: new SemaforoOdoo(Number(Deno.env.get("ODOO_MAX_CONCURRENTE") ?? "8")),
  origenes: (Deno.env.get("ODOO_CORS_ORIGINS")?.split(",").map((s) => s.trim()).filter(Boolean)) ?? ORIGENES_POR_DEFECTO,
};

Deno.serve(edgeSeguro({ nombre: "odoo-api" }, (req: Request) => manejar(req, deps)));
