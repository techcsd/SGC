import { servirAgenteAmbito } from "../_shared/agente-ambito.ts";
import { reglasConciliador, type DatosConciliador } from "../_shared/agentes-ambito-reglas.ts";

// ED F8 — Conciliador de Odoo (Nivel 1, SOLO LECTURA). Cron diario 6:30 a.m. RD + «Ejecutar ahora».
// No concilia ni toca Odoo: lee las discrepancias que ya guardó odoo_conciliar (sgc.odoo_discrepancias)
// y las vuelve hallazgos visibles para Inventario.
Deno.serve(servirAgenteAmbito({
  clave: "conciliador_odoo",
  ambito: "inventario",
  ejecutar: async (svc, ahoraIso) => {
    const { data, error } = await svc.rpc("agente_conciliador_datos");
    if (error) throw new Error(`agente_conciliador_datos: ${error.message}`);
    const hallazgos = reglasConciliador(data as DatosConciliador, ahoraIso);
    return { hallazgos, resumen: hallazgos.length ? `${hallazgos.length} discrepancia(s) con Odoo.` : "Sin discrepancias con Odoo." };
  },
}));
