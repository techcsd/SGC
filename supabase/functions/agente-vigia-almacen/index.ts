import { servirAgenteAmbito } from "../_shared/agente-ambito.ts";
import { reglasAlmacen, type DatosAlmacen } from "../_shared/agentes-ambito-reglas.ts";

// ED F8 — Vigía de Almacén (Nivel 1, solo detecta). Cron cada 10 min + «Ejecutar ahora».
// Stock bajo mínimo, solicitudes de material atascadas, conduces por cerrar, material no catalogado,
// faltantes por decidir y cortes con Odoo con error. Conduces sin firma del despachante: solo se deja
// constancia (el cron sgc-recordar-firma-despachante ya avisa; no se duplica).
Deno.serve(servirAgenteAmbito({
  clave: "vigia_almacen",
  ambito: "inventario",
  ejecutar: async (svc) => {
    const { data, error } = await svc.rpc("agente_almacen_datos");
    if (error) throw new Error(`agente_almacen_datos: ${error.message}`);
    const hallazgos = reglasAlmacen(data as DatosAlmacen);
    return { hallazgos, resumen: hallazgos.length ? `${hallazgos.length} pendiente(s) de almacén abiertos.` : "Almacén sin pendientes." };
  },
}));
