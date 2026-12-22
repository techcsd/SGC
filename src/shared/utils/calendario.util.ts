// EK2 — Helpers puros del Calendario (rangos por vista, matriz del mes, solape de
// eventos en la semana, rutas al registro del SGC).
//
// Zona horaria: America/Santo_Domingo = UTC-4 fijo (sin horario de verano). Todo el
// cálculo de "qué día es" se hace con ese desfase explícito, NO con la zona del
// navegador, para que el calendario sea el mismo en cualquier máquina. Los días se
// manejan como strings `YYYY-MM-DD` y NUNCA se pasan por `new Date('YYYY-MM-DD')`
// (parsea como UTC y corre el día; ver feedback "Date string comparison bug"): la
// aritmética de fechas usa `Date.UTC(y, m, d)` y getters UTC sobre partes enteras.

import { CalendarioCapa, CalendarioEventoModel, CalendarioVista } from '../models/calendario.model';

export const TZ_CALENDARIO = 'America/Santo_Domingo';
export const OFFSET_MIN = -240;
export const MIN_DIA = 1440;
/** Alto mínimo (en minutos) con el que se dibuja un evento corto en la cuadrícula. */
export const MIN_SEGMENTO = 30;

const MS_MIN = 60_000;

const pad = (n: number) => String(n).padStart(2, '0');

export function partesFecha(f: string): [number, number, number] {
  const [y, m, d] = f.split('-').map(Number);
  return [y, m, d];
}

function aFecha(ms: number): string {
  const d = new Date(ms);
  return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

function msDeFecha(f: string): number {
  const [y, m, d] = partesFecha(f);
  return Date.UTC(y, m - 1, d);
}

export function sumarDias(f: string, n: number): string {
  return aFecha(msDeFecha(f) + n * 86_400_000);
}

/** Suma meses conservando el día cuando existe (31-ene + 1 mes → 28/29-feb). */
export function sumarMeses(f: string, n: number): string {
  const [y, m, d] = partesFecha(f);
  const total = y * 12 + (m - 1) + n;
  const ny = Math.floor(total / 12);
  const nm = total % 12;
  const ultimo = new Date(Date.UTC(ny, nm + 1, 0)).getUTCDate();
  return `${ny}-${pad(nm + 1)}-${pad(Math.min(d, ultimo))}`;
}

/** 0 = lunes … 6 = domingo. */
export function diaSemanaLunes(f: string): number {
  const dow = new Date(msDeFecha(f)).getUTCDay(); // 0 = domingo
  return (dow + 6) % 7;
}

export function inicioSemana(f: string): string {
  return sumarDias(f, -diaSemanaLunes(f));
}

export function diasEntre(desde: string, hasta: string): number {
  return Math.round((msDeFecha(hasta) - msDeFecha(desde)) / 86_400_000);
}

export function listaDias(desde: string, hasta: string): string[] {
  const out: string[] = [];
  for (let i = 0, n = diasEntre(desde, hasta); i <= n; i++) out.push(sumarDias(desde, i));
  return out;
}

export interface FechaHoraLocal { fecha: string; min: number }

/** Instante ISO (timestamptz) → fecha y minuto del día en hora de Santo Domingo. */
export function aLocal(iso: string): FechaHoraLocal {
  const t = Date.parse(iso);
  const s = new Date(t + OFFSET_MIN * MS_MIN);
  return { fecha: aFecha(s.getTime()), min: s.getUTCHours() * 60 + s.getUTCMinutes() };
}

/** Hoy (fecha local de Santo Domingo) a partir de un instante en ms. */
export function hoyLocal(ahoraMs: number = Date.now()): string {
  return aFecha(ahoraMs + OFFSET_MIN * MS_MIN);
}

export function minutoLocal(ahoraMs: number = Date.now()): number {
  const s = new Date(ahoraMs + OFFSET_MIN * MS_MIN);
  return s.getUTCHours() * 60 + s.getUTCMinutes();
}

/** Instante ISO (UTC) del inicio del día local `f` (00:00 UTC-4 = 04:00Z). */
export function instanteInicioDia(f: string): string {
  return new Date(msDeFecha(f) - OFFSET_MIN * MS_MIN).toISOString();
}

export interface RangoVista {
  /** Primer y último día visibles (inclusive), `YYYY-MM-DD`. */
  diaDesde: string;
  diaHasta: string;
  /** Ventana de consulta: [desde, hasta) en instantes ISO. */
  desde: string;
  hasta: string;
}

export const DIAS_AGENDA = 14;

/** Filas (semanas) × 7 días de la vista de mes, empezando en lunes. */
export function matrizMes(ancla: string): { fecha: string; delMes: boolean }[][] {
  const [y, m] = partesFecha(ancla);
  const primero = `${y}-${pad(m)}-01`;
  const diasMes = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const inicio = inicioSemana(primero);
  const filas = Math.ceil((diaSemanaLunes(primero) + diasMes) / 7);
  const out: { fecha: string; delMes: boolean }[][] = [];
  for (let r = 0; r < filas; r++) {
    const fila: { fecha: string; delMes: boolean }[] = [];
    for (let c = 0; c < 7; c++) {
      const fecha = sumarDias(inicio, r * 7 + c);
      fila.push({ fecha, delMes: fecha.slice(0, 7) === `${y}-${pad(m)}` });
    }
    out.push(fila);
  }
  return out;
}

export function rangoVista(vista: CalendarioVista, ancla: string): RangoVista {
  let diaDesde: string;
  let diaHasta: string;
  switch (vista) {
    case 'dia':
      diaDesde = diaHasta = ancla;
      break;
    case 'semana':
      diaDesde = inicioSemana(ancla);
      diaHasta = sumarDias(diaDesde, 6);
      break;
    case 'mes': {
      const m = matrizMes(ancla);
      diaDesde = m[0][0].fecha;
      diaHasta = m[m.length - 1][6].fecha;
      break;
    }
    case 'agenda':
      diaDesde = ancla;
      diaHasta = sumarDias(ancla, DIAS_AGENDA - 1);
      break;
  }
  return { diaDesde, diaHasta, desde: instanteInicioDia(diaDesde), hasta: instanteInicioDia(sumarDias(diaHasta, 1)) };
}

export function navegar(vista: CalendarioVista, ancla: string, dir: -1 | 1): string {
  switch (vista) {
    case 'dia': return sumarDias(ancla, dir);
    case 'semana': return sumarDias(ancla, 7 * dir);
    case 'mes': return sumarMeses(ancla, dir);
    case 'agenda': return sumarDias(ancla, DIAS_AGENDA * dir);
  }
}

// ── Eventos por día ─────────────────────────────────────────────────────────

/** Fecha de un evento de todo el día. Google manda la fecha pura; si el servidor la guardó como
 *  medianoche UTC (`…T00:00:00Z`) la fecha es la de la cadena, no la convertida a UTC-4 (que
 *  correría el día hacia atrás). Si la guardó como medianoche local (04:00Z) se convierte normal. */
function fechaTodoElDia(iso: string): string {
  const t = Date.parse(iso);
  const d = new Date(t);
  if (d.getUTCHours() === 0 && d.getUTCMinutes() === 0) return aFecha(t);
  return aLocal(iso).fecha;
}

export interface SpanDias { desde: string; hasta: string; ini: FechaHoraLocal; fin: FechaHoraLocal }

/** Primer y último día (inclusive) que toca el evento, más sus horas locales. */
export function spanDeEvento(ev: Pick<CalendarioEventoModel, 'inicio' | 'fin' | 'todo_el_dia'>): SpanDias {
  if (ev.todo_el_dia) {
    const desde = fechaTodoElDia(ev.inicio);
    // El fin de Google es exclusivo (el evento del 18 trae fin = 19).
    let hasta = ev.fin ? sumarDias(fechaTodoElDia(ev.fin), -1) : desde;
    if (diasEntre(desde, hasta) < 0) hasta = desde;
    return { desde, hasta, ini: { fecha: desde, min: 0 }, fin: { fecha: hasta, min: MIN_DIA } };
  }
  const ini = aLocal(ev.inicio);
  let fin = ev.fin ? aLocal(ev.fin) : ini;
  if (fin.fecha < ini.fecha || (fin.fecha === ini.fecha && fin.min < ini.min)) fin = ini;
  let hasta = fin.fecha;
  // Termina exactamente a medianoche → no ocupa el día siguiente.
  if (fin.min === 0 && fin.fecha > ini.fecha) {
    hasta = sumarDias(fin.fecha, -1);
    fin = { fecha: hasta, min: MIN_DIA };
  }
  return { desde: ini.fecha, hasta, ini, fin };
}

export function eventoTocaDia(ev: CalendarioEventoModel, fecha: string): boolean {
  const s = spanDeEvento(ev);
  return s.desde <= fecha && fecha <= s.hasta;
}

export function eventosDelDia(evs: CalendarioEventoModel[], fecha: string): CalendarioEventoModel[] {
  return ordenarEventos(evs.filter((e) => eventoTocaDia(e, fecha)));
}

export function ordenarEventos(evs: CalendarioEventoModel[]): CalendarioEventoModel[] {
  return [...evs].sort((a, b) => {
    if (a.todo_el_dia !== b.todo_el_dia) return a.todo_el_dia ? -1 : 1;
    return a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : a.titulo.localeCompare(b.titulo);
  });
}

export interface SegmentoDia { ev: CalendarioEventoModel; ini: number; fin: number }
export interface SegmentoColocado extends SegmentoDia { col: number; cols: number }

/** Tramo (en minutos del día) que ocupa un evento con hora dentro del día `fecha`. */
export function segmentoEnDia(ev: CalendarioEventoModel, fecha: string): SegmentoDia {
  const s = spanDeEvento(ev);
  const ini = fecha === s.desde ? s.ini.min : 0;
  const fin = fecha === s.hasta ? s.fin.min : MIN_DIA;
  return { ev, ini, fin: Math.max(fin, ini + MIN_SEGMENTO) };
}

/** Reparte en columnas los eventos que se solapan (como Google Calendar): cada grupo de
 *  eventos encadenados por solape comparte el mismo número de columnas. */
export function colocarSolapes(segs: SegmentoDia[]): SegmentoColocado[] {
  const orden = [...segs].sort((a, b) => a.ini - b.ini || b.fin - a.fin);
  const out: SegmentoColocado[] = [];
  let grupo: SegmentoColocado[] = [];
  let finGrupo = -1;
  let finCol: number[] = [];
  const cerrar = () => {
    for (const g of grupo) g.cols = finCol.length;
    out.push(...grupo);
    grupo = [];
    finCol = [];
    finGrupo = -1;
  };
  for (const s of orden) {
    if (grupo.length && s.ini >= finGrupo) cerrar();
    let col = finCol.findIndex((f) => f <= s.ini);
    if (col < 0) { col = finCol.length; finCol.push(s.fin); } else finCol[col] = s.fin;
    grupo.push({ ...s, col, cols: 1 });
    finGrupo = Math.max(finGrupo, s.fin);
  }
  if (grupo.length) cerrar();
  return out;
}

/** Eventos con hora de un día, ya colocados para la cuadrícula. */
export function layoutDia(evs: CalendarioEventoModel[], fecha: string): SegmentoColocado[] {
  return colocarSolapes(evs.filter((e) => !e.todo_el_dia && !esEntrega(e) && eventoTocaDia(e, fecha)).map((e) => segmentoEnDia(e, fecha)));
}

/** EM8 — las entregas del agente no tienen duración: van a la franja «Entregas y todo el día», no a la cuadrícula. */
export function esEntrega(ev: CalendarioEventoModel): boolean {
  return ev.capa === 'agente' && ev.subtipo === 'entregable';
}

/** EM8 — un evento de menos de 45 min se pinta en una sola línea «Título · hora». */
export const MIN_DURACION_DOS_LINEAS = 45;

export function filtrarPorCapas(evs: CalendarioEventoModel[], activas: ReadonlySet<CalendarioCapa>): CalendarioEventoModel[] {
  return evs.filter((e) => activas.has(e.capa));
}

// ── Presentación ────────────────────────────────────────────────────────────

/** `h:mm AM/PM` a partir de minutos desde medianoche. */
export function formatoHora(min: number): string {
  const m = ((min % MIN_DIA) + MIN_DIA) % MIN_DIA;
  const h = Math.floor(m / 60);
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${h12}:${pad(m % 60)} ${h < 12 ? 'AM' : 'PM'}`;
}

export function horaDeEvento(ev: CalendarioEventoModel): string {
  return ev.todo_el_dia ? '' : formatoHora(aLocal(ev.inicio).min);
}

export function rangoHorasDeEvento(ev: CalendarioEventoModel): string {
  if (ev.todo_el_dia) return '';
  const s = spanDeEvento(ev);
  const a = formatoHora(s.ini.min);
  return ev.fin && (s.fin.fecha !== s.ini.fecha || s.fin.min !== s.ini.min) ? `${a} – ${formatoHora(s.fin.min % MIN_DIA)}` : a;
}

/** Fecha `YYYY-MM-DD` formateada con Intl (a mediodía UTC para que ninguna zona la corra). */
export function etiquetaFecha(f: string, locale: string, opts: Intl.DateTimeFormatOptions): string {
  const [y, m, d] = partesFecha(f);
  return new Intl.DateTimeFormat(locale, { ...opts, timeZone: 'UTC' }).format(new Date(Date.UTC(y, m - 1, d, 12)));
}

/** Clave i18n + parámetro para «sincronizado hace …». */
export function textoHace(min: number | null | undefined): { clave: string; n?: number } {
  if (min == null || min < 1) return { clave: 'hace un momento' };
  if (min < 60) return { clave: 'hace {n} min', n: Math.round(min) };
  if (min < MIN_DIA) return { clave: 'hace {n} h', n: Math.floor(min / 60) };
  return { clave: 'hace {n} d', n: Math.floor(min / MIN_DIA) };
}

/** Ruta del SGC al registro detrás de un evento de la capa SGC/agente; `null` si no se sabe
 *  (mejor omitir el enlace que mandar a una pantalla equivocada). */
export function rutaRegistro(ev: Pick<CalendarioEventoModel, 'capa' | 'ref_tabla' | 'ref_id'>): string[] | null {
  if (ev.capa === 'google' || !ev.ref_tabla) return null;
  switch (ev.ref_tabla) {
    case 'reuniones':
    case 'reunion':
      return ev.ref_id ? ['/reuniones', ev.ref_id] : null;
    case 'tareas':
    case 'tarea':
      // Las tareas no tienen ficha propia: se abren desde "Mis tareas".
      return ['/tareas', 'mis-tareas'];
    default:
      return null;
  }
}
