/**
 * Helpers for working with `YYYY-MM-DD` date-only strings from Postgres `date` columns.
 *
 * Never do `new Date(fechaString)` on one of these — it parses as UTC midnight, which
 * shifts the effective local date backward a day in this app's UTC-4 timezone. Every
 * function here works from local date parts (string split or `getFullYear/Month/Date`)
 * instead, so results always match the calendar day a person in Santo Domingo expects.
 */

/**
 * Local `YYYY-MM-DD` calendar date of a `timestamptz` (offset-aware, e.g. `created_at`).
 * The timestamp carries an explicit UTC offset (`Z`), so `new Date()` is correct here.
 * Ideal para comparar el día de un mensaje contra `todayIso()` / `daysAgoIso(1)`.
 */
export function timestampLocalIso(ts: string | null | undefined): string {
  if (!ts) return '';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Today's date as a local `YYYY-MM-DD` string. */
export function todayIso(): string {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** Formats a `YYYY-MM-DD` string for display, e.g. `2026-07-02` → `02/07/2026`.
 * CE11 — defensive: if a full ISO timestamp (carries `T`) is passed by mistake, delegate to
 * formatTimestampDisplay instead of splitting on `-` and producing garbage like
 * `31T17:21:11.058+00:00/08/2026`. The correct fix is still to call the timestamp-aware
 * formatter directly, but this guard prevents raw timestamps leaking into the UI. */
export function formatFechaDisplay(fecha: string | null | undefined): string {
  if (!fecha) return '—';
  if (fecha.includes('T')) return formatTimestampDisplay(fecha);
  const [y, m, d] = fecha.split('-');
  if (!y || !m || !d) return fecha;
  return `${d}/${m}/${y}`;
}

/**
 * Formats a full ISO timestamp (e.g. a `timestamptz` column like `created_at`) as a local
 * calendar date, e.g. `2026-07-03T01:00:00Z` → `02/07/2026` for someone in Santo Domingo
 * (UTC-4). Do NOT `.slice(0, 10)` a timestamp before calling formatFechaDisplay — that
 * extracts the UTC calendar date, which is the wrong day for anything submitted roughly
 * 8pm–midnight local time. `new Date(timestamp)` is correct here specifically because the
 * string carries an explicit UTC offset (`Z`), unlike a bare `YYYY-MM-DD` date-only string.
 */
export function formatTimestampDisplay(timestamp: string | null | undefined): string {
  if (!timestamp) return '—';
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return '—';
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${day}/${m}/${y}`;
}

/**
 * Formats a time-of-day string as 12-hour with AM/PM. Accepts `HH:mm` or
 * `HH:mm:ss` (Postgres `time` columns), e.g. `17:30:00` → `5:30 PM`, `08:00` → `8:00 AM`.
 */
export function formatHora12(hora: string | null | undefined): string {
  if (!hora) return '—';
  const parts = hora.split(':');
  let h = Number(parts[0]);
  const m = parts[1] ?? '00';
  if (isNaN(h)) return hora;
  const period = h >= 12 ? 'p.m.' : 'a.m.';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m.padStart(2, '0')} ${period}`;
}

/**
 * Human-readable tenure since a `YYYY-MM-DD` ingreso date — accurate to the month,
 * e.g. `Menos de 1 mes`, `5 meses`, `1 año`, `2 años 3 meses`. Computed from local
 * date parts (never `new Date(dateOnlyString)`, which would shift a day in UTC-4).
 */
export function formatAntiguedad(fecha: string | null | undefined): string {
  if (!fecha) return '—';
  const [y, m, d] = fecha.split('-').map(Number);
  if (!y || !m || !d) return '—';
  const today = new Date();
  let months = (today.getFullYear() - y) * 12 + (today.getMonth() + 1 - m);
  if (today.getDate() < d) months--; // current month not yet completed
  if (months < 0) return '—';
  if (months === 0) return 'Menos de 1 mes';
  if (months < 12) return `${months} mes${months !== 1 ? 'es' : ''}`;
  const years = Math.floor(months / 12);
  const remMonths = months % 12;
  const yearPart = `${years} año${years !== 1 ? 's' : ''}`;
  return remMonths > 0 ? `${yearPart} ${remMonths} mes${remMonths !== 1 ? 'es' : ''}` : yearPart;
}

const MESES_ABREV = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
const DIAS_ABREV = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'];

/**
 * AT17 — Hora del día (12h con a.m./p.m.) a partir de un timestamptz, ej.
 * `2026-08-17T12:04:00Z` → `8:04 a.m.` en Santo Domingo (UTC-4). Correcto usar
 * `new Date(ts)` porque el string trae offset explícito (Z/+00). Complementa a
 * `formatTimestampDisplay` (que da solo la fecha) para mostrar fecha + hora.
 */
export function formatHoraTimestamp(timestamp: string | null | undefined): string {
  if (!timestamp) return '—';
  const d = new Date(timestamp);
  if (isNaN(d.getTime())) return '—';
  let h = d.getHours();
  const m = String(d.getMinutes()).padStart(2, '0');
  const period = h >= 12 ? 'p.m.' : 'a.m.';
  h = h % 12;
  if (h === 0) h = 12;
  return `${h}:${m} ${period}`;
}

/**
 * AT17 — Fecha + hora homologada (12h), ej. `17/08/2026 8:04 p.m.`. Fuente única
 * para checklists, inspecciones, reportes, usos, avisos y actas que hoy solo
 * muestran la fecha.
 */
export function formatFechaHoraDisplay(timestamp: string | null | undefined): string {
  if (!timestamp) return '—';
  const fecha = formatTimestampDisplay(timestamp);
  if (fecha === '—') return '—';
  return `${fecha} ${formatHoraTimestamp(timestamp)}`;
}

/**
 * U9 — Etiqueta corta de día para un `YYYY-MM-DD` (date-only), ej. `lun 14`.
 * Calculada desde partes locales (nunca `new Date(dateOnly)`, que desplaza un día
 * en UTC-4). Ideal para pronósticos/mini-calendarios.
 */
export function formatDiaCorto(fecha: string | null | undefined): string {
  if (!fecha) return '—';
  const [y, m, d] = fecha.split('-').map(Number);
  if (!y || !m || !d) return fecha;
  const dow = new Date(y, m - 1, d).getDay();
  return `${DIAS_ABREV[dow]} ${d}`;
}

/**
 * U9 — Fecha+hora humana es-DO de un `timestamptz`, ej. `14 jul 2026, 3:45 p. m.`.
 * Construida a mano (sin depender de datos de locale de Intl). El timestamp trae
 * offset UTC (`Z`), así que `new Date` es correcto aquí.
 */
export function formatFechaHumana(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  let h = d.getHours();
  const min = String(d.getMinutes()).padStart(2, '0');
  const period = h >= 12 ? 'p. m.' : 'a. m.';
  h = h % 12;
  if (h === 0) h = 12;
  return `${d.getDate()} ${MESES_ABREV[d.getMonth()]} ${d.getFullYear()}, ${h}:${min} ${period}`;
}

// BL3 — día de la semana completo (capitalizado). Construido a mano igual que
// MESES_ABREV para no depender de datos de locale de Intl (el WebView de Android
// puede no traerlos; ver docstring de formatFechaHumana).
const DIAS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];

/**
 * BL3 — Igual que `formatFechaHumana` pero anteponiendo el día de la semana, ej.
 * `Lunes 7 sep 2026, 10:22 a. m.`. Uso puntual (Historial/Versiones de la app);
 * NO cambiar `formatFechaHumana`, que la comparten 9 pantallas.
 */
export function formatFechaHumanaConDia(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return `${DIAS[d.getDay()]} ${formatFechaHumana(ts)}`;
}

/**
 * CQ3 — Igual que `formatFechaHumana` pero con segundos, ej. `16 oct 2026,
 * 3:45:07 p. m.` — para el panel de detalle de Auditoría ("cuándo" exacto al
 * segundo). Uso puntual; NO cambiar `formatFechaHumana`.
 */
export function formatFechaHumanaConSegundos(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  let h = d.getHours();
  const min = String(d.getMinutes()).padStart(2, '0');
  const seg = String(d.getSeconds()).padStart(2, '0');
  const period = h >= 12 ? 'p. m.' : 'a. m.';
  h = h % 12;
  if (h === 0) h = 12;
  return `${d.getDate()} ${MESES_ABREV[d.getMonth()]} ${d.getFullYear()}, ${h}:${min}:${seg} ${period}`;
}

/**
 * CQ3 — etiqueta de agrupación por día para una línea de tiempo (Auditoría ›
 * Actividad): "Hoy", "Ayer", o "Jueves 16 oct" para lo demás. Compara por fecha
 * LOCAL (no UTC), igual cuidado que `formatDiaCorto`.
 */
export function etiquetaDiaAgrupador(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  const hoy = new Date();
  const mismoDia = (a: Date, b: Date) =>
    a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
  if (mismoDia(d, hoy)) return 'Hoy';
  const ayer = new Date(hoy);
  ayer.setDate(ayer.getDate() - 1);
  if (mismoDia(d, ayer)) return 'Ayer';
  return `${DIAS[d.getDay()]} ${d.getDate()} ${MESES_ABREV[d.getMonth()]}`;
}

/**
 * U9 — Fecha media es-DO de un `timestamptz`, sin hora, ej. `14 jul 2026`.
 * Para listados donde la hora no aporta. El timestamp trae offset UTC (`Z`).
 */
export function formatFechaMedia(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  return `${d.getDate()} ${MESES_ABREV[d.getMonth()]} ${d.getFullYear()}`;
}

/**
 * U9 — Fecha relativa corta ("hace 5 min", "hace 2 h", "ayer") para lo reciente;
 * para más de ~2 días cae a `formatFechaHumana`. Ideal para Avisos/notificaciones.
 */
export function formatFechaRelativa(ts: string | null | undefined): string {
  if (!ts) return '—';
  const d = new Date(ts);
  if (isNaN(d.getTime())) return '—';
  const secs = Math.floor((Date.now() - d.getTime()) / 1000);
  if (secs < 0) return formatFechaHumana(ts);
  if (secs < 60) return 'hace un momento';
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `hace ${mins} min`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `hace ${hrs} h`;
  const days = Math.floor(hrs / 24);
  if (days === 1) return 'ayer';
  if (days < 3) return `hace ${days} días`;
  return formatFechaHumana(ts);
}

/**
 * U23 — Duración legible a partir de minutos: `88` → `1 h 28 min`, `45` → `45 min`,
 * `120` → `2 h`, `1600` → `1 d 2 h` (EJ1: desde 24 h se expresa en días). Acepta número o string; null/NaN → `—`.
 */
export function formatearDuracion(minutos: number | string | null | undefined): string {
  if (minutos == null || minutos === '') return '—';
  const total = Math.round(Number(minutos));
  if (isNaN(total) || total < 0) return '—';
  if (total < 60) return `${total} min`;
  if (total >= 1440) {
    const d = Math.floor(total / 1440);
    const hr = Math.floor((total % 1440) / 60);
    return hr > 0 ? `${d} d ${hr} h` : `${d} d`;
  }
  const h = Math.floor(total / 60);
  const m = total % 60;
  return m > 0 ? `${h} h ${m} min` : `${h} h`;
}

/** Whether a `YYYY-MM-DD` fecha falls within [from, to] (inclusive), both optional. */
export function isDateInRange(fecha: string, from?: string | null, to?: string | null): boolean {
  if (from && fecha < from) return false;
  if (to && fecha > to) return false;
  return true;
}

/** A `YYYY-MM-DD` string for `n` days from today (negative for the past), computed from local date parts. */
export function daysFromNowIso(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() + n);
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

/** A `YYYY-MM-DD` string for `n` days before today, computed from local date parts. */
export function daysAgoIso(n: number): string {
  return daysFromNowIso(-n);
}

/** The `YYYY-MM` month key of a `YYYY-MM-DD` fecha, for grouping/filtering by month. */
export function monthKey(fecha: string): string {
  return fecha.slice(0, 7);
}

/** Full years elapsed between a `YYYY-MM-DD` date and today (e.g. years of service, age). */
export function yearsSince(fecha: string): number {
  const [y, m, d] = fecha.split('-').map(Number);
  const today = new Date();
  let years = today.getFullYear() - y;
  const anniversaryPassed = today.getMonth() + 1 > m || (today.getMonth() + 1 === m && today.getDate() >= d);
  if (!anniversaryPassed) years--;
  return years;
}

/** Days from today until a `YYYY-MM-DD` date (negative if it's already past). */
export function daysUntil(fecha: string): number {
  const [y, m, d] = fecha.split('-').map(Number);
  const target = new Date(y, m - 1, d);
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  target.setHours(0, 0, 0, 0);
  return Math.round((target.getTime() - today.getTime()) / 86_400_000);
}
