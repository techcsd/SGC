import { servirAgenteAmbito } from "../_shared/agente-ambito.ts";
import { reglasFlota, type DatosFlota } from "../_shared/agentes-ambito-reglas.ts";

// ED F8 — Vigía de Flota (Nivel 1, solo detecta). Cron cada 10 min + «Ejecutar ahora».
// Mantenimientos vencidos/por vencer, seguro/matrícula/marbete, inspecciones sin completar,
// vehículos en uso sin señal >15 min y transferencias de conduce sin responder (solo enlaza:
// la RPC recordar_transferencias_pendientes ya recuerda a 4 h / 12 h).
Deno.serve(servirAgenteAmbito({
  clave: "vigia_flota",
  ambito: "flota",
  ejecutar: async (svc) => {
    const { data, error } = await svc.rpc("agente_flota_datos");
    if (error) throw new Error(`agente_flota_datos: ${error.message}`);
    const hallazgos = reglasFlota(data as DatosFlota);
    return { hallazgos, resumen: hallazgos.length ? `${hallazgos.length} pendiente(s) de flota abiertos.` : "Flota sin pendientes." };
  },
}));
