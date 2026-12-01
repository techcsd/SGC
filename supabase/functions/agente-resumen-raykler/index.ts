import { servirAgenteAmbito } from "../_shared/agente-ambito.ts";
import { informeAmbitoMd, type SeveridadAmbito } from "../_shared/agentes-ambito-reglas.ts";

// ED F8 — Resumen de Raykler (Nivel 1). Cron diario 7:00 a.m. RD + «Ejecutar ahora».
// Informe de Flota e Inventario con lo urgente primero. SIEMPRE se guarda en
// sgc.agente_informes_ambito (una fila por ámbito y día) y se muestra en el módulo;
// NO se envía por correo ni por ningún otro canal. No abre hallazgos propios.
function fechaRD(): string {
  return new Date(Date.now() - 4 * 3600 * 1000).toISOString().slice(0, 10); // RD = UTC-4 todo el año
}

Deno.serve(servirAgenteAmbito({
  clave: "resumen_raykler",
  ambito: "flota",
  ambitosPermitidos: ["flota", "inventario"],
  ejecutar: async (svc) => {
    const fecha = fechaRD();
    const conteo: Record<string, number> = {};
    for (const ambito of ["flota", "inventario"] as const) {
      const { data: agentes } = await svc.from("agentes").select("id").eq("ambito", ambito);
      const ids = (agentes ?? []).map((a: { id: string }) => a.id);
      const { data: abiertos } = ids.length
        ? await svc.from("agente_hallazgos").select("severidad, titulo, detalle").in("agente_id", ids).in("estado", ["abierto", "en_progreso"])
        : { data: [] };
      const lista = (abiertos ?? []) as { severidad: SeveridadAmbito; titulo: string; detalle: string | null }[];
      conteo[ambito] = lista.length;
      const { error } = await svc.from("agente_informes_ambito").upsert(
        { ambito, fecha, contenido_md: informeAmbitoMd(ambito, fecha, lista), resumen: { abiertos: lista.length, urgentes: lista.filter((x) => x.severidad === "alta" || x.severidad === "critica").length } },
        { onConflict: "ambito,fecha" },
      );
      if (error) throw new Error(`informe ${ambito}: ${error.message}`);
    }
    return {
      hallazgos: [], sinHallazgos: true, extra: conteo,
      resumen: `Informe del ${fecha} guardado: Flota ${conteo.flota}, Inventario ${conteo.inventario} abierto(s).`,
    };
  },
}));
