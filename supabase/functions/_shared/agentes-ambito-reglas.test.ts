import { assertEquals } from "jsr:@std/assert@1";
import {
  estadoVencimiento, sinSenal, reglasFlota, reglasCombustible, duplicadosCombustible,
  reglasAlmacen, reglasConciliador, informeAmbitoMd,
  type DatosFlota, type DatosCombustible, type DatosAlmacen,
} from "./agentes-ambito-reglas.ts";

const NOW = "2026-12-01T12:00:00.000Z";
const flotaVacia: DatosFlota = { ahora: NOW, mantenimientos: [], vencimientos: [], sin_inspeccion: [], en_uso: [], transferencias: [] };

Deno.test("estadoVencimiento: vencido / por vencer / lejano / nulo", () => {
  assertEquals(estadoVencimiento("2026-11-29", NOW)?.estado, "vencido");
  assertEquals(estadoVencimiento("2026-12-10", NOW)?.estado, "por_vencer");
  assertEquals(estadoVencimiento("2027-03-01", NOW), null);
  assertEquals(estadoVencimiento(null, NOW), null);
});
Deno.test("sinSenal: 20 min sí, 5 min no, sin posición sí", () => {
  assertEquals(sinSenal("2026-12-01T11:40:00.000Z", NOW), true);
  assertEquals(sinSenal("2026-12-01T11:55:00.000Z", NOW), false);
  assertEquals(sinSenal(null, NOW), true);
});
Deno.test("reglasFlota: caso con hallazgos", () => {
  const h = reglasFlota({
    ...flotaVacia,
    mantenimientos: [{ id: "m1", placa: "A1", tipo: "preventivo", descripcion: null, fecha: "2026-11-20", estado: "pendiente" }],
    vencimientos: [{ id: "v1", placa: "A1", doc: "seguro", fecha: "2026-12-05" }],
    en_uso: [{ vehiculo_id: "v1", placa: "A1", inicio_at: "2026-12-01T08:00:00Z", ultima_pos: "2026-12-01T11:00:00Z" }],
    transferencias: [
      { id: "t1", salida_id: "s1", ofrecida_en: "2026-12-01T06:00:00Z" },
      { id: "t2", salida_id: "s2", ofrecida_en: "2026-12-01T11:00:00Z" },
    ],
  });
  assertEquals(h.length, 4);
  assertEquals(h.find((x) => x.dedupe === "mant:m1:vencido")?.severidad, "alta");
  assertEquals(h.some((x) => x.dedupe === "transf:t2"), false); // menos de 4 h no cuenta
});
Deno.test("reglasFlota: caso limpio", () => {
  assertEquals(reglasFlota(flotaVacia), []);
});
Deno.test("reglasCombustible: anormal, km pendiente, duplicado y registro caído", () => {
  const d: DatosCombustible = {
    anormales: [{ id: "a", placa: "P1", fecha: "2026-11-30", motivo_alerta: "x" }],
    km_pendiente: [{ id: "k", placa: "P1", fecha: "2026-11-30" }],
    recientes: [
      { id: "r1", vehiculo_id: "v", placa: "P1", fecha: "2026-11-30", galones: 10.04 },
      { id: "r2", vehiculo_id: "v", placa: "P1", fecha: "2026-11-30", galones: 10.02 },
    ],
    dias_sin_registrar: 9,
  };
  assertEquals(duplicadosCombustible(d.recientes).length, 1);
  const h = reglasCombustible(d);
  assertEquals(h.length, 4);
  assertEquals(h.find((x) => x.dedupe === "registro_caido")?.severidad, "alta");
});
Deno.test("reglasCombustible: caso limpio", () => {
  assertEquals(reglasCombustible({ anormales: [], km_pendiente: [], recientes: [], dias_sin_registrar: 1 }), []);
});
Deno.test("reglasAlmacen: caso con hallazgo y caso limpio", () => {
  const limpio: DatosAlmacen = { bajo_minimo: [], solicitudes: [], por_cerrar: [], sin_firma_emisor: 0, no_catalogado: 0, faltantes_odoo: 0, corte_con_problema: [] };
  assertEquals(reglasAlmacen(limpio), []);
  const h = reglasAlmacen({
    ...limpio,
    bajo_minimo: [{ bodega: "Central", total: 2, top: [{ codigo: "C1", nombre: "Cemento", cantidad: 1, minimo: 10 }] }],
    solicitudes: [
      { id: "s1", folio: "REQ-000001", edad_horas: 80, urgencia: "normal" },
      { id: "s2", folio: "REQ-000002", edad_horas: 3, urgencia: "normal" },
    ],
    por_cerrar: [{ id: "c1", dias_abierto: 9 }, { id: "c2", dias_abierto: 0 }],
    sin_firma_emisor: 2, no_catalogado: 1, faltantes_odoo: 1,
    corte_con_problema: [{ bodega: "Central", fecha_corte: null, apertura_error: "falló" }],
  });
  assertEquals(h.length, 7);
  assertEquals(h.find((x) => x.dedupe === "sol:s1")?.severidad, "alta");
  assertEquals(h.some((x) => x.dedupe === "sol:s2"), false);
});
Deno.test("reglasConciliador: caso con hallazgo, sin instancia y limpio", () => {
  const base = { instancia: true, discrepancias: [], ultima_corrida_error: null, inciertos_abiertos: 0 };
  assertEquals(reglasConciliador(base, NOW), []);
  assertEquals(reglasConciliador({ ...base, instancia: false, inciertos_abiertos: 3 }, NOW), []);
  const h = reglasConciliador({ ...base, discrepancias: [{ id: "d1", tipo: "picking_huerfano", detalle: "x", primera_vez: "2026-11-20T00:00:00Z", folio: null }] }, NOW);
  assertEquals(h[0].severidad, "alta");
});
Deno.test("informeAmbitoMd: urgente primero y caso limpio", () => {
  const md = informeAmbitoMd("flota", "2026-12-01", [{ severidad: "baja", titulo: "B" }, { severidad: "alta", titulo: "A" }]);
  assertEquals(md.indexOf("## Urgente") < md.indexOf("## Para revisar"), true);
  assertEquals(informeAmbitoMd("inventario", "2026-12-01", []).includes("Todo en orden"), true);
});
