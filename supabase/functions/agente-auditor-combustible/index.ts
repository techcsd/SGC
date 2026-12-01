import { servirAgenteAmbito } from "../_shared/agente-ambito.ts";
import { reglasCombustible, type DatosCombustible } from "../_shared/agentes-ambito-reglas.ts";

// ED F8 — Auditor de Combustible (Nivel 1, solo detecta). Cron diario 6:00 a.m. RD + «Ejecutar ahora».
// Echadas anormales en espera, km pendiente, posibles duplicados y caída del registro
// (dias_sin_registrar = hoy - max(fecha) de registros reales; lo calcula agente_combustible_datos()).
Deno.serve(servirAgenteAmbito({
  clave: "auditor_combustible",
  ambito: "flota",
  ejecutar: async (svc) => {
    const { data, error } = await svc.rpc("agente_combustible_datos");
    if (error) throw new Error(`agente_combustible_datos: ${error.message}`);
    const hallazgos = reglasCombustible(data as DatosCombustible);
    return { hallazgos, resumen: hallazgos.length ? `${hallazgos.length} hallazgo(s) de combustible.` : "Combustible sin novedades." };
  },
}));
