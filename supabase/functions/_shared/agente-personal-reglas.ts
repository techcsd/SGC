// ============================================================================
// EK2 (PROMPT-174) — reglas PURAS del agente personal. Sin red ni BD: todo lo que decide
// «cuándo / a quién / qué» vive aquí para poder probarlo (agente-personal-reglas.test.ts).
// Zona horaria: RD = UTC-4 todo el año (sin horario de verano).
// ============================================================================

const MS_MIN = 60_000;
const MS_HORA = 3_600_000;
const MS_DIA = 86_400_000;
const OFFSET_RD_MS = 4 * MS_HORA;

export const NO_PERMISO = "No tengo permiso para decirte eso.";
export const MAX_INTENTOS = 3;

// ── Fechas en RD ─────────────────────────────────────────────────────────────────────────
export interface PartesRD { anio: number; mes: number; dia: number; hh: number; mm: number; isodow: number; fecha: string; minutos: number }

export function partesRD(d: Date): PartesRD {
  const s = new Date(d.getTime() - OFFSET_RD_MS);
  const anio = s.getUTCFullYear(), mes = s.getUTCMonth() + 1, dia = s.getUTCDate();
  const hh = s.getUTCHours(), mm = s.getUTCMinutes();
  return {
    anio, mes, dia, hh, mm, isodow: s.getUTCDay() === 0 ? 7 : s.getUTCDay(),
    fecha: `${anio}-${String(mes).padStart(2, "0")}-${String(dia).padStart(2, "0")}`,
    minutos: hh * 60 + mm,
  };
}

/** 'YYYY-MM-DD' + 'HH:MM' (hora RD) → instante UTC. */
export function rdAUtc(fecha: string, hora: string): Date {
  const [y, m, d] = fecha.split("-").map(Number);
  const [hh, mm] = hora.split(":").map(Number);
  return new Date(Date.UTC(y, m - 1, d, hh, mm) + OFFSET_RD_MS);
}

export function sumarDiasFecha(fecha: string, n: number): string {
  const [y, m, d] = fecha.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d) + n * MS_DIA).toISOString().slice(0, 10);
}

/** Inicio (00:00 RD) del día de `d`, como instante UTC. */
export function inicioDiaRD(d: Date): Date {
  return rdAUtc(partesRD(d).fecha, "00:00");
}

export function aMinutos(hhmm: string | null | undefined, defecto: number): number {
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec((hhmm ?? "").trim());
  return m ? Number(m[1]) * 60 + Number(m[2]) : defecto;
}

// ── Horas de silencio ────────────────────────────────────────────────────────────────────
export interface Silencio { desde?: string | null; hasta?: string | null; domingo?: boolean | null }

/** ¿`ahora` cae en las horas de silencio de la persona? (por defecto 19:00–06:30 RD + domingos). */
export function enSilencio(ahora: Date, s: Silencio | null | undefined): boolean {
  const p = partesRD(ahora);
  if ((s?.domingo ?? true) && p.isodow === 7) return true;
  const desde = aMinutos(s?.desde, 19 * 60), hasta = aMinutos(s?.hasta, 6 * 60 + 30);
  if (desde === hasta) return false;
  return desde < hasta ? (p.minutos >= desde && p.minutos < hasta) : (p.minutos >= desde || p.minutos < hasta);
}

/** Crítico = marcado urgente, o algo que vence en menos de 1 hora (y aún no venció). Rompe el silencio. */
export function esCritico(ahora: Date, o: { urgente?: boolean; vence_at?: string | null }): boolean {
  if (o.urgente) return true;
  if (!o.vence_at) return false;
  const falta = Date.parse(o.vence_at) - ahora.getTime();
  return falta >= 0 && falta < MS_HORA;
}

/** Decisión de entrega: 'enviar' | 'diferir' (queda pendiente para la próxima corrida fuera del silencio). */
export function decidirEntrega(ahora: Date, s: Silencio | null | undefined, o: { urgente?: boolean; vence_at?: string | null }): "enviar" | "diferir" {
  return !enSilencio(ahora, s) || esCritico(ahora, o) ? "enviar" : "diferir";
}

// ── Insistencia de preguntas entre agentes ───────────────────────────────────────────────
const HORA_INI_LAB = 8 * 60, HORA_FIN_LAB = 18 * 60; // 08:00–18:00 RD, lunes a sábado

/** Suma `horas` HORAS LABORABLES (08:00–18:00 RD, lun–sáb) a `desde`. */
export function sumarHorasLaborables(desde: Date, horas = 4): Date {
  // Se trabaja en «reloj RD» (el instante corrido -4 h, leído con getUTC*).
  let t = desde.getTime() - OFFSET_RD_MS;
  const dow = (x: number) => { const d = new Date(x).getUTCDay(); return d === 0 ? 7 : d; };
  const minDia = (x: number) => { const d = new Date(x); return d.getUTCHours() * 60 + d.getUTCMinutes(); };
  const inicioDia = (x: number) => x - (x % MS_DIA);
  const siguienteLaborable = (x: number) => {
    let d = inicioDia(x) + MS_DIA;
    while (dow(d) === 7) d += MS_DIA;
    return d + HORA_INI_LAB * MS_MIN;
  };
  // normaliza al horario laboral
  if (dow(t) === 7 || minDia(t) >= HORA_FIN_LAB) t = siguienteLaborable(t);
  else if (minDia(t) < HORA_INI_LAB) t = inicioDia(t) + HORA_INI_LAB * MS_MIN;
  let restante = Math.round(horas * 60);
  while (restante > 0) {
    const disponible = HORA_FIN_LAB - minDia(t);
    const uso = Math.min(restante, disponible);
    t += uso * MS_MIN;
    restante -= uso;
    if (restante > 0) t = siguienteLaborable(t);
  }
  return new Date(t + OFFSET_RD_MS);
}

export type AccionInsistencia = "esperar" | "preguntar" | "vencer";

/** Pregunta abierta: ¿qué toca ahora? Máximo 3 intentos; después, vencida. */
export function decidirInsistencia(o: { intentos: number; proximo_intento: string | null }, ahora: Date, max = MAX_INTENTOS): AccionInsistencia {
  if (o.proximo_intento && Date.parse(o.proximo_intento) > ahora.getTime()) return "esperar";
  return o.intentos >= max ? "vencer" : "preguntar";
}

// ── IA: consentimiento y tope diario ─────────────────────────────────────────────────────
export function puedeUsarIA(o: { consentimiento: boolean; gastoHoyUsd: number; topeUsd: number }): { ok: boolean; motivo: "sin_consentimiento" | "tope_diario" | null } {
  if (!o.consentimiento) return { ok: false, motivo: "sin_consentimiento" };
  if (o.topeUsd <= 0 || o.gastoHoyUsd >= o.topeUsd) return { ok: false, motivo: "tope_diario" };
  return { ok: true, motivo: null };
}

export function textoSinIA(motivo: "sin_consentimiento" | "tope_diario" | null): string {
  if (motivo === "sin_consentimiento") return "No uso inteligencia artificial porque no has dado tu consentimiento (Configuración › Privacidad). Funciono con lo básico.";
  if (motivo === "tope_diario") return "Hoy ya usé mi límite de inteligencia artificial para ti, así que respondo solo con lo básico hasta mañana.";
  return "";
}

// ── Reportes por persona ─────────────────────────────────────────────────────────────────
export type TipoInforme = "manana" | "dia" | "semana" | "equipo";
export interface ReporteCfg { tipo: TipoInforme; hora: string; dias: number[] }
export const REPORTES_DEFECTO: ReporteCfg[] = [
  { tipo: "manana", hora: "07:00", dias: [1, 2, 3, 4, 5, 6] },
  { tipo: "dia", hora: "18:00", dias: [1, 2, 3, 4, 5] },
  { tipo: "semana", hora: "16:00", dias: [5] },
];
export const VENTANA_REPORTE_MIN = 120;

/** `hora_reportes` puede ser texto «HH:MM» (aplica al resumen de la mañana) u objeto {manana,dia,semana,equipo}. */
export function horaElegida(hora_reportes: unknown, tipo: TipoInforme): string | null {
  if (typeof hora_reportes === "string") return tipo === "manana" ? hora_reportes : null;
  if (hora_reportes && typeof hora_reportes === "object") {
    const v = (hora_reportes as Record<string, unknown>)[tipo];
    return typeof v === "string" ? v : null;
  }
  return null;
}

/** Si el reporte toca ahora, devuelve su periodo ('YYYY-MM-DD' RD); si no, null. Ventana: [hora, hora+2 h). */
export function reporteDebido(
  ahora: Date, cfg: ReporteCfg, opts: { horaPersona?: string | null; puedeCambiarHora?: boolean } = {},
): string | null {
  const p = partesRD(ahora);
  if (!cfg.dias.includes(p.isodow)) return null;
  const hora = opts.puedeCambiarHora !== false && opts.horaPersona && /^\d{1,2}:\d{2}$/.test(opts.horaPersona) ? opts.horaPersona : cfg.hora;
  const ini = aMinutos(hora, aMinutos(cfg.hora, 0));
  return p.minutos >= ini && p.minutos < ini + VENTANA_REPORTE_MIN ? p.fecha : null;
}

/** Une los reportes de las plantillas de los roles de la persona (el primero de cada tipo gana). */
export function reportesDePlantillas(plantillas: { reportes?: unknown }[]): ReporteCfg[] {
  const vistos = new Map<TipoInforme, ReporteCfg>();
  for (const pl of plantillas) {
    const arr = Array.isArray(pl.reportes) ? pl.reportes : [];
    for (const r of arr as Record<string, unknown>[]) {
      const tipo = r?.tipo as TipoInforme;
      if (!["manana", "dia", "semana", "equipo"].includes(tipo) || vistos.has(tipo)) continue;
      vistos.set(tipo, { tipo, hora: typeof r.hora === "string" ? r.hora : "07:00", dias: Array.isArray(r.dias) ? (r.dias as number[]).map(Number) : [1, 2, 3, 4, 5] });
    }
  }
  if (!plantillas.length) return REPORTES_DEFECTO;
  return [...vistos.values()];
}

/** Cuánto tiempo después de generado un informe sigue valiendo la pena entregarlo (silencio → se entrega al salir de él). */
export function vigenciaInformeMs(tipo: TipoInforme): number {
  return (tipo === "dia" ? 16 : 24) * MS_HORA;
}

// ── Recordatorios: repetición ────────────────────────────────────────────────────────────
export interface Repetir { tipo: "diaria" | "semanal" | "dias"; dias?: number[] }

/**
 * Siguiente ocurrencia (estrictamente > `ahora`) conservando la hora RD de `cuando`.
 * Decisión de diseño: al enviar un recordatorio que repite se CREA una fila nueva con esa fecha
 * (la enviada queda `enviado`), así «Hecho» sobre el aviso de hoy no mata la serie.
 */
export function siguienteRepeticion(cuando: Date, repetir: Repetir | null | undefined, ahora: Date): Date | null {
  if (!repetir) return null;
  const base = partesRD(cuando);
  const hora = `${String(base.hh).padStart(2, "0")}:${String(base.mm).padStart(2, "0")}`;
  let fecha = base.fecha;
  for (let i = 0; i < 400; i++) {
    fecha = sumarDiasFecha(fecha, 1);
    const c = rdAUtc(fecha, hora);
    if (c.getTime() <= ahora.getTime()) continue;
    const dow = partesRD(c).isodow;
    if (repetir.tipo === "diaria") return c;
    if (repetir.tipo === "semanal") { if (dow === base.isodow) return c; continue; }
    if (repetir.tipo === "dias") {
      const dias = (repetir.dias ?? []).map(Number);
      if (!dias.length) return null;
      if (dias.includes(dow)) return c;
    }
  }
  return null;
}

// ── Recordatorios: lenguaje natural determinista ─────────────────────────────────────────
export interface RecordatorioParseado { texto: string; cuando: Date; repetir: Repetir | null; hora_explicita: boolean }

const DIAS_SEMANA: Record<string, number> = { lunes: 1, martes: 2, miercoles: 3, jueves: 4, viernes: 5, sabado: 6, domingo: 7 };

function sinAcentos(s: string): string { return s.normalize("NFD").replace(/[̀-ͯ]/g, ""); }

/**
 * Entiende «recuérdame mañana a las 8 llamar al proveedor», «avísame en 2 horas …», «el lunes a las 9 am …»,
 * «todos los días a las 7 …», «cada viernes …». Devuelve null si no encuentra CUÁNDO (el motor pregunta).
 * Hora sin am/pm: 1–6 se toma como tarde (3 → 3 p. m.), el resto tal cual; el aviso siempre confirma la fecha exacta.
 */
export function parsearRecordatorio(entrada: string, ahora: Date): RecordatorioParseado | null {
  const orig = entrada.normalize("NFC").trim();
  let norm = sinAcentos(orig).toLowerCase();
  if (norm.length !== orig.length) return null; // no se puede mapear con seguridad
  // fechas del calendario («el 24 de diciembre», «24/12») no se interpretan aquí: que las lea la IA o se pregunte
  if (/\d{1,2}\s+de\s+(enero|febrero|marzo|abril|mayo|junio|julio|agosto|septiembre|setiembre|octubre|noviembre|diciembre)|\d{1,2}[\/-]\d{1,2}/.test(norm)) return null;
  const quitar = (re: RegExp): RegExpExecArray | null => {
    const m = re.exec(norm);
    if (m) { norm = norm.slice(0, m.index) + " ".repeat(m[0].length) + norm.slice(m.index + m[0].length); }
    return m;
  };
  const hoy = partesRD(ahora);
  let repetir: Repetir | null = null;
  let dowRep: number | null = null; // «cada lunes»
  let esDiaSemana = false; // «el lunes»: si ya pasó, la próxima semana
  let fecha: string | null = null;
  let relativo: Date | null = null;
  let minutos: number | null = null;
  let horaExplicita = false;

  // relativo: «en 2 horas», «en 30 minutos», «en 3 dias»
  const rel = quitar(/\ben\s+(\d{1,3}|un|una|media)\s*(minutos?|min|horas?|hrs?|dias?)\b/);
  if (rel) {
    const n = rel[1] === "media" ? 0.5 : (rel[1] === "un" || rel[1] === "una") ? 1 : Number(rel[1]);
    const u = rel[2];
    if (u.startsWith("min")) relativo = new Date(ahora.getTime() + n * MS_MIN);
    else if (u.startsWith("h")) relativo = new Date(ahora.getTime() + n * MS_HORA);
    else relativo = new Date(ahora.getTime() + n * MS_DIA);
  }

  // repetición
  if (quitar(/\b(todos los dias|cada dia|diariamente)\b/)) repetir = { tipo: "diaria" };
  else {
    const rs = quitar(/\b(?:todos los|cada)\s+(lunes|martes|miercoles|jueves|viernes|sabado|domingo)s?\b/);
    if (rs) { repetir = { tipo: "semanal" }; dowRep = DIAS_SEMANA[rs[1]]; }
  }

  // día suelto
  if (!relativo) {
    if (quitar(/\bpasado manana\b/)) fecha = sumarDiasFecha(hoy.fecha, 2);
    else if (quitar(/\bmanana\b(?!\s+(?:de la )?(?:manana|tarde|noche))/)) fecha = sumarDiasFecha(hoy.fecha, 1);
    else if (quitar(/\bhoy\b/)) fecha = hoy.fecha;
    else {
      const d = quitar(/\b(?:el\s+)?(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/);
      if (d) {
        const dow = DIAS_SEMANA[d[1]];
        fecha = sumarDiasFecha(hoy.fecha, (dow - hoy.isodow + 7) % 7);
        esDiaSemana = true; // dicho en ese mismo día: hoy solo si la hora aún no pasó
      }
    }
  }

  // hora: «a las 8», «a las 8:30 pm», «a las 3 de la tarde»
  const h = quitar(/\b(?:a\s+las?|a\s+la|las)\s+(\d{1,2})(?::(\d{2}))?\s*(am|pm|a\.m\.|p\.m\.|de la manana|de la tarde|de la noche|de la madrugada)?/);
  if (h) {
    let hh = Number(h[1]);
    const mi = h[2] ? Number(h[2]) : 0;
    const marca = h[3] ?? "";
    if (hh > 23 || mi > 59) return null;
    const pm = /^p|tarde|noche/.test(marca);
    const am = /^a|manana|madrugada/.test(marca);
    if (pm && hh < 12) hh += 12;
    else if (am && hh === 12) hh = 0;
    else if (!marca && hh >= 1 && hh <= 6) hh += 12;
    minutos = hh * 60 + mi;
    horaExplicita = true;
  }

  let cuando: Date;
  if (relativo) {
    cuando = relativo;
  } else if (fecha || dowRep || repetir) {
    const horaTxt = minutos == null ? "08:00" : `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
    if (dowRep) {
      const delta = (dowRep - hoy.isodow + 7) % 7;
      let c = rdAUtc(sumarDiasFecha(hoy.fecha, delta), horaTxt);
      if (c.getTime() <= ahora.getTime()) c = rdAUtc(sumarDiasFecha(hoy.fecha, delta + 7), horaTxt);
      cuando = c;
    } else if (fecha) {
      let c = rdAUtc(fecha, horaTxt);
      if (c.getTime() <= ahora.getTime()) c = new Date(c.getTime() + 7 * MS_DIA * (partesRD(c).fecha === hoy.fecha && /\b(lunes|martes|miercoles|jueves|viernes|sabado|domingo)\b/.test(sinAcentos(orig).toLowerCase()) ? 1 : 0));
      cuando = c;
    } else {
      // «todos los días a las 7»: la próxima vez que sean las 7
      let c = rdAUtc(hoy.fecha, horaTxt);
      if (c.getTime() <= ahora.getTime()) c = rdAUtc(sumarDiasFecha(hoy.fecha, 1), horaTxt);
      cuando = c;
    }
  } else if (minutos != null) {
    // solo una hora: la próxima vez que den esas
    const horaTxt = `${String(Math.floor(minutos / 60)).padStart(2, "0")}:${String(minutos % 60).padStart(2, "0")}`;
    let c = rdAUtc(hoy.fecha, horaTxt);
    if (c.getTime() <= ahora.getTime()) c = rdAUtc(sumarDiasFecha(hoy.fecha, 1), horaTxt);
    cuando = c;
  } else {
    return null;
  }
  if (cuando.getTime() <= ahora.getTime()) return null;

  // texto: lo que queda sin el verbo ni las expresiones de tiempo
  quitar(/^\s*(recuerdame|recuerda|avisame|acuerdame|recordarme|ponme un recordatorio|recordatorio)\b/);
  // `quitar` rellena con espacios lo que consumió: se reconstruye desde la original
  let resto = [...orig].map((ch, i) => (norm[i] === " " && ch !== " " ? " " : ch)).join("");
  resto = resto.replace(/\s+/g, " ").trim().replace(/^(?:que|de|para|a)\s+/i, "").replace(/^[,.;:\-–—\s]+|[,.;:\-–—\s]+$/g, "").trim();
  resto = resto.replace(/^(?:que|de|para)\s+/i, "");
  return { texto: resto.slice(0, 500), cuando, repetir, hora_explicita: horaExplicita };
}

export function pareceRecordatorio(texto: string): boolean {
  return /\b(recu[eé]rdame|av[ií]same|acu[eé]rdame|ponme un recordatorio|recordatorio)\b/i.test(texto);
}

// ── Preguntas entre agentes: qué dato pide ───────────────────────────────────────────────
const TIPOS: { tipo: string; re: RegExp }[] = [
  { tipo: "bitacora_dia", re: /\b(bitacora|parte diario|parte del dia)\b/ },
  { tipo: "requisicion_semana", re: /\b(requisicion|requisiciones|solicitud de material|materiales)\b/ },
  { tipo: "informe_semanal_obra", re: /\b(informe semanal|informe de obra|informe)\b/ },
  { tipo: "checklist_vehiculo", re: /\b(checklist|check list|inspeccion del vehiculo)\b/ },
  { tipo: "combustible_registro", re: /\b(combustible|gasoil|gasolina|echada)\b/ },
  { tipo: "tarea_completada", re: /\b(tarea|tareas)\b/ },
  { tipo: "documento_subido", re: /\b(documento|documentos|contrato|plantilla)\b/ },
  { tipo: "personal_doc_firmado", re: /\b(firmo|firmado|firma)\b.*\b(personal|empleado|rrhh)\b|\b(documento de personal)\b/ },
];

export function tiposDePregunta(pregunta: string): string[] {
  const n = sinAcentos(pregunta).toLowerCase();
  const out: string[] = [];
  for (const t of TIPOS) if (t.re.test(n)) out.push(t.tipo);
  // «informe» solo no debe pisar a «bitácora»; si hay más de uno específico, se quita el genérico
  return out.length > 1 && out.includes("documento_subido") ? out.filter((x) => x !== "documento_subido") : out;
}

/** Desde cuándo mirar: «hoy» → 00:00 RD; «ayer»; «esta semana» → lunes; por defecto, 7 días. */
export function desdeDePregunta(pregunta: string, ahora: Date): Date {
  const n = sinAcentos(pregunta).toLowerCase();
  const p = partesRD(ahora);
  if (/\bayer\b/.test(n)) return rdAUtc(sumarDiasFecha(p.fecha, -1), "00:00");
  if (/\bhoy\b/.test(n)) return rdAUtc(p.fecha, "00:00");
  if (/\b(esta semana|semana)\b/.test(n)) return rdAUtc(sumarDiasFecha(p.fecha, 1 - p.isodow), "00:00");
  return new Date(ahora.getTime() - 7 * MS_DIA);
}

/** «¿Rafael mandó la bitácora?» → «rafael». null si no parece una pregunta sobre otra persona. */
export function nombreEnPregunta(texto: string): string | null {
  const t = texto.normalize("NFC").trim();
  const m = /^[¿\s]*(?:(?:dime|me dices|puedes decirme|sabes)\s+)?(?:si\s+)?(?:ya\s+)?([\p{L}][\p{L}.\s]{1,60}?)\s+(?:ya\s+)?(?:mand[oó]|entreg[oó]|envi[oó]|hizo|subi[oó]|registr[oó]|firm[oó]|complet[oó]|termin[oó]|llen[oó]|cre[oó])(?!\p{L})/iu.exec(t);
  if (!m) return null;
  const nombre = m[1].replace(/^(?:el|la|ya|que|si)\s+/i, "").trim();
  return nombre.length >= 2 ? nombre : null;
}

export interface HechoLite { tipo: string; resumen: string; ocurrido_at: string }
export interface EntregaLite { nombre: string; estado: string; vence_at: string | null; entregado_at: string | null }

function horaCorta(iso: string): string {
  const p = partesRD(new Date(iso));
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${h12}:${String(p.mm).padStart(2, "0")} ${p.hh < 12 ? "a. m." : "p. m."}`;
}
export function fechaCorta(iso: string): string {
  const p = partesRD(new Date(iso));
  return `${String(p.dia).padStart(2, "0")}/${String(p.mes).padStart(2, "0")}`;
}
/** Cierra con punto sin duplicarlo («p. m.» ya trae uno). */
export const punto = (t: string) => (t.endsWith(".") ? t : t + ".");
export function cuandoTexto(iso: string, ahora: Date): string {
  const p = partesRD(new Date(iso)), h = partesRD(ahora);
  if (p.fecha === h.fecha) return `hoy a las ${horaCorta(iso)}`;
  if (p.fecha === sumarDiasFecha(h.fecha, 1)) return `mañana a las ${horaCorta(iso)}`;
  if (p.fecha === sumarDiasFecha(h.fecha, -1)) return `ayer a las ${horaCorta(iso)}`;
  return `el ${fechaCorta(iso)} a las ${horaCorta(iso)}`;
}

/**
 * Respuesta automática con hechos PERMITIDOS. `permitidos` ya viene filtrado por agente_puede_ver_hecho;
 * `bloqueado` = el que pregunta no puede ver este tipo → texto exacto, sin ningún dato.
 * Devuelve null si no hay con qué contestar (entonces se le pregunta a la persona).
 */
export function respuestaDesdeHechos(o: {
  nombre: string; bloqueado: boolean; permitidos: HechoLite[]; entregas: EntregaLite[]; ahora: Date;
}): string | null {
  if (o.bloqueado) return NO_PERMISO;
  if (o.permitidos.length) {
    const h = [...o.permitidos].sort((a, b) => b.ocurrido_at.localeCompare(a.ocurrido_at))[0];
    const resumen = h.resumen.split("|")[0];
    return `Sí. ${o.nombre} registró «${resumen}» ${punto(cuandoTexto(h.ocurrido_at, o.ahora))}`;
  }
  const pend = o.entregas.filter((e) => e.estado === "pendiente" || e.estado === "atrasado");
  if (pend.length) {
    const e = pend[0];
    const vence = e.vence_at ? ` Vence ${punto(cuandoTexto(e.vence_at, o.ahora))}` : "";
    return e.estado === "atrasado"
      ? `Todavía no. «${e.nombre}» de ${o.nombre} está atrasado.${vence}`
      : `Todavía no. «${e.nombre}» de ${o.nombre} sigue pendiente.${vence}`;
  }
  return null;
}
