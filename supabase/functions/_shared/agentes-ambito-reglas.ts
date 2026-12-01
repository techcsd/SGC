// ============================================================================
// ED F8 — reglas puras de los agentes de ÁMBITO (Flota / Inventario). Solo DETECTAN:
// devuelven hallazgos; nunca escriben sobre inventario, conduces ni dinero.
// (agentes-reglas.ts las re-exporta.)
// ============================================================================
export type SeveridadAmbito = "baja" | "media" | "alta" | "critica";
export interface HallazgoAmbito {
  severidad: SeveridadAmbito;
  titulo: string;
  detalle: string;
  /** Una vez por hallazgo abierto: la clave estable evita avisar dos veces lo mismo. */
  dedupe: string;
  ruta: string;
  origen: string;
}

const MS_DIA = 86_400_000;
export const SIN_SENAL_MIN = 15; // igual que el tablero vivo (tablero-vivo.ts)

/** Vencimiento de un documento (matrícula/seguro/marbete): 'vencido' o 'por_vencer' (≤ avisoDias). */
export function estadoVencimiento(
  fechaIso: string | null, ahoraIso: string, avisoDias = 30,
): { estado: "vencido" | "por_vencer"; dias: number } | null {
  if (!fechaIso) return null;
  const dias = Math.floor((Date.parse(fechaIso.slice(0, 10)) - Date.parse(ahoraIso.slice(0, 10))) / MS_DIA);
  if (dias < 0) return { estado: "vencido", dias };
  if (dias <= avisoDias) return { estado: "por_vencer", dias };
  return null;
}

export function sinSenal(ultimaPosIso: string | null, ahoraIso: string, minutos = SIN_SENAL_MIN): boolean {
  if (!ultimaPosIso) return true;
  return (Date.parse(ahoraIso) - Date.parse(ultimaPosIso)) / 60000 > minutos;
}

const NOMBRE_DOC: Record<string, string> = { matricula: "Matrícula", seguro: "Seguro", marbete: "Marbete" };

export interface DatosFlota {
  ahora: string;
  mantenimientos: { id: string; placa: string; tipo: string; descripcion: string | null; fecha: string | null; estado: string }[];
  vencimientos: { id: string; placa: string; doc: string; fecha: string }[];
  sin_inspeccion: { id: string; placa: string; ultima: string | null }[];
  en_uso: { vehiculo_id: string; placa: string; inicio_at: string; ultima_pos: string | null }[];
  transferencias: { id: string; salida_id: string; ofrecida_en: string }[];
}

export function reglasFlota(d: DatosFlota): HallazgoAmbito[] {
  const h: HallazgoAmbito[] = [];
  for (const m of d.mantenimientos ?? []) {
    const e = estadoVencimiento(m.fecha, d.ahora, 7);
    if (!e) continue;
    h.push({
      severidad: e.estado === "vencido" ? "alta" : "media", origen: "mantenimientos",
      titulo: e.estado === "vencido" ? `Mantenimiento vencido: ${m.placa}` : `Mantenimiento por vencer: ${m.placa}`,
      detalle: `${m.tipo}${m.descripcion ? " — " + m.descripcion : ""}. ${e.estado === "vencido" ? `Venció hace ${-e.dias} día(s)` : `Vence en ${e.dias} día(s)`}.`,
      dedupe: `mant:${m.id}:${e.estado}`, ruta: "/flota/mantenimientos",
    });
  }
  for (const v of d.vencimientos ?? []) {
    const e = estadoVencimiento(v.fecha, d.ahora);
    if (!e) continue;
    const doc = NOMBRE_DOC[v.doc] ?? v.doc;
    h.push({
      severidad: e.estado === "vencido" ? "alta" : "media", origen: "vehiculos",
      titulo: e.estado === "vencido" ? `${doc} vencido: ${v.placa}` : `${doc} por vencer: ${v.placa}`,
      detalle: e.estado === "vencido" ? `Venció hace ${-e.dias} día(s) (${v.fecha}).` : `Vence en ${e.dias} día(s) (${v.fecha}).`,
      dedupe: `doc:${v.id}:${v.doc}:${e.estado}`, ruta: `/flota/vehiculos/${v.id}`,
    });
  }
  for (const s of d.sin_inspeccion ?? []) {
    h.push({
      severidad: "baja", origen: "checklists_vehiculo", titulo: `Inspección sin completar: ${s.placa}`,
      detalle: s.ultima ? `Última inspección: ${s.ultima}. Se usó en los últimos 14 días.` : "Nunca tuvo inspección y se usó en los últimos 14 días.",
      dedupe: `insp:${s.id}`, ruta: "/flota/checklists",
    });
  }
  for (const u of d.en_uso ?? []) {
    if (!sinSenal(u.ultima_pos, d.ahora)) continue;
    h.push({
      severidad: "media", origen: "chofer_ultima_posicion", titulo: `Vehículo en uso sin señal: ${u.placa}`,
      detalle: `Más de ${SIN_SENAL_MIN} min sin posición GPS (en uso desde ${u.inicio_at.slice(0, 16).replace("T", " ")}).`,
      dedupe: `senal:${u.vehiculo_id}`, ruta: "/flota/seguimiento",
    });
  }
  // La RPC recordar_transferencias_pendientes ya avisa a 4 h / 12 h: aquí NO se notifica, solo se enlaza.
  for (const t of d.transferencias ?? []) {
    const horas = (Date.parse(d.ahora) - Date.parse(t.ofrecida_en)) / 3_600_000;
    if (horas < 4) continue;
    h.push({
      severidad: "baja", origen: "conduce_transferencias", titulo: "Transferencia de conduce sin responder",
      detalle: `Ofrecida hace ${Math.floor(horas)} h. El sistema ya recuerda al chofer a las 4 h y 12 h.`,
      dedupe: `transf:${t.id}`, ruta: "/flota/transferencias",
    });
  }
  return h;
}

export interface DatosCombustible {
  anormales: { id: string; placa: string; fecha: string; motivo_alerta: string | null }[];
  km_pendiente: { id: string; placa: string; fecha: string }[];
  recientes: { id: string; vehiculo_id: string; placa: string; fecha: string; galones: number | null }[];
  dias_sin_registrar: number | null;
}

export function duplicadosCombustible(
  r: DatosCombustible["recientes"],
): { placa: string; fecha: string; galones: number; ids: string[] }[] {
  const g = new Map<string, { placa: string; fecha: string; galones: number; ids: string[] }>();
  for (const x of r ?? []) {
    if (x.galones == null) continue;
    const k = `${x.vehiculo_id}|${x.fecha}|${Number(x.galones).toFixed(1)}`;
    const e = g.get(k) ?? { placa: x.placa, fecha: x.fecha, galones: Number(x.galones), ids: [] };
    e.ids.push(x.id);
    g.set(k, e);
  }
  return [...g.values()].filter((e) => e.ids.length > 1);
}

export function reglasCombustible(d: DatosCombustible, umbralCaidaDias = 3): HallazgoAmbito[] {
  const h: HallazgoAmbito[] = [];
  for (const a of d.anormales ?? []) {
    h.push({
      severidad: "alta", origen: "registros_combustible", titulo: `Echada anormal: ${a.placa} (${a.fecha})`,
      detalle: a.motivo_alerta ?? "Rendimiento fuera de rango; espera revisión.", dedupe: `anormal:${a.id}`, ruta: "/flota/combustible-log",
    });
  }
  if ((d.km_pendiente ?? []).length) {
    const n = d.km_pendiente.length;
    h.push({
      severidad: "media", origen: "registros_combustible", titulo: `${n} echada(s) con kilometraje pendiente`,
      detalle: d.km_pendiente.slice(0, 5).map((k) => `${k.placa} ${k.fecha}`).join(", ") + (n > 5 ? "…" : ""),
      dedupe: "km_pendiente", ruta: "/flota/combustible-log",
    });
  }
  for (const dup of duplicadosCombustible(d.recientes)) {
    h.push({
      severidad: "media", origen: "registros_combustible", titulo: `Posible echada duplicada: ${dup.placa} (${dup.fecha})`,
      detalle: `${dup.ids.length} registros del mismo día con ${dup.galones.toFixed(1)} galones.`,
      dedupe: `dup:${[...dup.ids].sort().join("+")}`, ruta: "/flota/combustible-log",
    });
  }
  if (d.dias_sin_registrar != null && d.dias_sin_registrar > umbralCaidaDias) {
    h.push({
      severidad: d.dias_sin_registrar > 7 ? "alta" : "media", origen: "registros_combustible",
      titulo: `El registro de combustible lleva ${d.dias_sin_registrar} días sin movimiento`,
      detalle: "No hay ninguna echada real registrada en ese tiempo; puede que el registro esté caído.",
      dedupe: "registro_caido", ruta: "/flota/combustible-log",
    });
  }
  return h;
}

export interface DatosAlmacen {
  bajo_minimo: { bodega: string; total: number; top: { codigo: string; nombre: string; cantidad: number; minimo: number }[] }[];
  solicitudes: { id: string; folio: string; edad_horas: number; urgencia: string | null }[];
  por_cerrar: { id: string; dias_abierto: number }[];
  sin_firma_emisor: number;
  no_catalogado: number;
  faltantes_odoo: number;
  corte_con_problema: { bodega: string; fecha_corte: string | null; apertura_error: string }[];
}

export function reglasAlmacen(d: DatosAlmacen, horasSolicitud = 24, diasConduce = 2): HallazgoAmbito[] {
  const h: HallazgoAmbito[] = [];
  for (const b of d.bajo_minimo ?? []) {
    h.push({
      severidad: "media", origen: "articulos", titulo: `${b.total} artículo(s) bajo mínimo en ${b.bodega}`,
      detalle: b.top.map((t) => `${t.nombre}: ${t.cantidad}/${t.minimo}`).join("; "), dedupe: `minimo:${b.bodega}`, ruta: "/inventario/reposicion",
    });
  }
  for (const s of d.solicitudes ?? []) {
    if (s.edad_horas < horasSolicitud) continue;
    h.push({
      severidad: s.edad_horas >= 72 ? "alta" : "media", origen: "solicitudes_material", titulo: `Solicitud ${s.folio} atascada`,
      detalle: `Lleva ${s.edad_horas} h sin aprobarse${s.urgencia && s.urgencia !== "normal" ? ` (urgencia ${s.urgencia})` : ""}.`,
      dedupe: `sol:${s.id}`, ruta: "/inventario/requisiciones",
    });
  }
  const viejos = (d.por_cerrar ?? []).filter((c) => c.dias_abierto >= diasConduce);
  if (viejos.length) {
    h.push({
      severidad: viejos.some((c) => c.dias_abierto >= 7) ? "alta" : "media", origen: "salidas_inventario",
      titulo: `${viejos.length} conduce(s) por cerrar`,
      detalle: `El más viejo lleva ${Math.max(...viejos.map((c) => c.dias_abierto))} día(s) sin recepción.`,
      dedupe: "conduces_por_cerrar", ruta: "/inventario/pendientes-cierre",
    });
  }
  // El cron sgc-recordar-firma-despachante ya avisa a cada despachante: solo se deja constancia.
  if ((d.sin_firma_emisor ?? 0) > 0) {
    h.push({
      severidad: "baja", origen: "salidas_inventario", titulo: `${d.sin_firma_emisor} conduce(s) sin firma del despachante`,
      detalle: "El sistema ya recuerda al despachante cada 2 h; esto solo lo deja a la vista.", dedupe: "sin_firma_emisor", ruta: "/inventario/conduces",
    });
  }
  if ((d.no_catalogado ?? 0) > 0) {
    h.push({
      severidad: "media", origen: "salida_items_libres", titulo: `${d.no_catalogado} material(es) no catalogado(s) por vincular`,
      detalle: "Salieron en un conduce como ítem libre y aún no se vinculan al catálogo.", dedupe: "no_catalogado", ruta: "/inventario/material-no-catalogado",
    });
  }
  if ((d.faltantes_odoo ?? 0) > 0) {
    h.push({
      severidad: "media", origen: "odoo_solicitudes_ajuste", titulo: `${d.faltantes_odoo} faltante(s) con Odoo por decidir`,
      detalle: "Hay ajustes por faltante pendientes de decisión.", dedupe: "faltantes_odoo", ruta: "/inventario/ajustes-odoo",
    });
  }
  for (const c of d.corte_con_problema ?? []) {
    h.push({
      severidad: "alta", origen: "odoo_corte_bodega", titulo: `Corte con Odoo con error: ${c.bodega}`,
      detalle: c.apertura_error.slice(0, 300), dedupe: `corte:${c.bodega}`, ruta: "/inventario/apertura",
    });
  }
  return h;
}

export interface DatosConciliador {
  instancia: boolean;
  discrepancias: { id: string; tipo: string; detalle: string | null; primera_vez: string; folio: string | null }[];
  ultima_corrida_error: string | null;
  inciertos_abiertos: number;
}

export function reglasConciliador(d: DatosConciliador, ahoraIso: string): HallazgoAmbito[] {
  if (!d.instancia) return [];
  const h: HallazgoAmbito[] = [];
  for (const x of d.discrepancias ?? []) {
    const dias = Math.floor((Date.parse(ahoraIso) - Date.parse(x.primera_vez)) / MS_DIA);
    h.push({
      severidad: dias >= 3 ? "alta" : "media", origen: "odoo_discrepancias",
      titulo: `Discrepancia con Odoo (${x.tipo.replaceAll("_", " ")})${x.folio ? " — " + x.folio : ""}`,
      detalle: `${x.detalle ?? ""} Abierta hace ${dias} día(s).`.trim(), dedupe: `disc:${x.id}`, ruta: "/inventario/ajustes-odoo",
    });
  }
  if ((d.inciertos_abiertos ?? 0) > 0) {
    h.push({
      severidad: "media", origen: "salidas_inventario", titulo: `${d.inciertos_abiertos} conduce(s) con estado incierto en Odoo`,
      detalle: "Odoo no confirmó si recibió el movimiento.", dedupe: "inciertos", ruta: "/inventario/ajustes-odoo",
    });
  }
  if (d.ultima_corrida_error) {
    h.push({
      severidad: "media", origen: "odoo_conciliacion_corridas", titulo: "La última conciliación con Odoo terminó con error",
      detalle: d.ultima_corrida_error.slice(0, 300), dedupe: "corrida_error", ruta: "/inventario/oficina",
    });
  }
  return h;
}

const ORDEN_SEV: Record<SeveridadAmbito, number> = { critica: 0, alta: 1, media: 2, baja: 3 };
export function ordenarUrgentesPrimero<T extends { severidad: SeveridadAmbito }>(l: T[]): T[] {
  return [...l].sort((a, b) => ORDEN_SEV[a.severidad] - ORDEN_SEV[b.severidad]);
}

/** Informe diario (markdown) de UN ámbito: lo urgente primero. */
export function informeAmbitoMd(
  ambito: "flota" | "inventario", fecha: string,
  abiertos: { severidad: SeveridadAmbito; titulo: string; detalle?: string | null }[],
): string {
  const nombre = ambito === "flota" ? "Flota" : "Inventario";
  const l = ordenarUrgentesPrimero(abiertos);
  const urg = l.filter((x) => x.severidad === "alta" || x.severidad === "critica");
  const resto = l.filter((x) => !urg.includes(x));
  const linea = (x: { titulo: string; detalle?: string | null }) => `- ${x.titulo}${x.detalle ? ` — ${x.detalle}` : ""}`;
  const partes = [`# Resumen de ${nombre} — ${fecha}`, ""];
  if (!l.length) return partes.concat(["Todo en orden: no hay pendientes abiertos de los agentes."]).join("\n");
  if (urg.length) partes.push(`## Urgente (${urg.length})`, ...urg.map(linea), "");
  if (resto.length) partes.push(`## Para revisar (${resto.length})`, ...resto.map(linea), "");
  return partes.join("\n").trimEnd();
}
