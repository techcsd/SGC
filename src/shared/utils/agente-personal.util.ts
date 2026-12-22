// EK1 — utilidades puras de «Mi agente» (probadas en agente-personal.util.spec.ts).
import { AgenteEntrega, AgenteRecordatorio, AgenteSolicitud, EntregaEstado, RecordatorioRepetir } from '../models/agente-personal.model';
import { BadgeVariant } from '../ui/badge/badge';

/** Minutos desde `ahora` hasta mañana a las `hora` (hora local). Mínimo 1. */
export function minutosHastaManana(ahora: Date, hora = 8): number {
  const m = new Date(ahora);
  m.setDate(m.getDate() + 1);
  m.setHours(hora, 0, 0, 0);
  return Math.max(1, Math.round((m.getTime() - ahora.getTime()) / 60000));
}

/** Valor de `<input type="datetime-local">` (hora local, sin zona) para una fecha. */
export function aInputLocal(d: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
}

/** Fecha por defecto de un recordatorio nuevo: dentro de 1 hora, redondeada a los 5 min. */
export function cuandoPorDefecto(ahora: Date): Date {
  const d = new Date(ahora.getTime() + 60 * 60000);
  d.setMinutes(Math.ceil(d.getMinutes() / 5) * 5, 0, 0);
  return d;
}

export function repetirDeSelect(valor: string): RecordatorioRepetir {
  return valor === 'diaria' || valor === 'semanal' ? { tipo: valor } : null;
}

export function repetirTexto(r: RecordatorioRepetir | undefined): string | null {
  if (!r) return null;
  if (r.tipo === 'diaria') return 'Todos los días';
  if (r.tipo === 'semanal') return 'Cada semana';
  return 'Ciertos días';
}

export function estadoEntregaVariante(e: EntregaEstado): BadgeVariant {
  switch (e) {
    case 'entregado': return 'success';
    case 'atrasado': return 'danger';
    case 'pendiente': return 'warning';
    default: return 'neutral';
  }
}

export function estadoEntregaTexto(e: EntregaEstado): string {
  switch (e) {
    case 'entregado': return 'Entregado';
    case 'atrasado': return 'Atrasado';
    case 'pendiente': return 'Pendiente';
    default: return 'Exento';
  }
}

export function estadoSolicitudTexto(s: AgenteSolicitud['estado']): string {
  switch (s) {
    case 'abierta': return 'Esperando respuesta';
    case 'respondida_auto': return 'Respondida por su agente';
    case 'respondida': return 'Respondida';
    case 'vencida': return 'Sin respuesta';
    default: return 'Cancelada';
  }
}

export interface EntregasAgrupadas {
  abiertas: AgenteEntrega[];
  cerradas: AgenteEntrega[];
}

/** Abiertas (pendiente/atrasado, las atrasadas primero) y cerradas (entregadas en los últimos días). */
export function agruparEntregas(entregas: AgenteEntrega[]): EntregasAgrupadas {
  const ordenadas = entregas
    .filter((e) => e.estado === 'pendiente' || e.estado === 'atrasado')
    .sort((a, b) => (a.estado === b.estado ? (a.vence_at ?? '').localeCompare(b.vence_at ?? '') : a.estado === 'atrasado' ? -1 : 1));
  // EM-H2 — una sola fila por entregable (la más urgente) con el conteo de las demás ocurrencias.
  const porNombre = new Map<string, AgenteEntrega>();
  for (const e of ordenadas) {
    const previa = porNombre.get(e.nombre);
    if (!previa) { porNombre.set(e.nombre, { ...e, otras: 0, atrasadas_n: e.estado === 'atrasado' ? 1 : 0 }); continue; }
    previa.otras = (previa.otras ?? 0) + 1;
    if (e.estado === 'atrasado') previa.atrasadas_n = (previa.atrasadas_n ?? 0) + 1;
  }
  const abiertas = [...porNombre.values()];
  const cerradas = entregas
    .filter((e) => e.estado === 'entregado')
    .sort((a, b) => (b.entregado_at ?? '').localeCompare(a.entregado_at ?? ''));
  return { abiertas, cerradas };
}

/** Preguntas que otra persona le hizo a la mía y siguen abiertas (las que puedo responder). */
export function preguntasParaMi(solicitudes: AgenteSolicitud[], miId: string): AgenteSolicitud[] {
  return solicitudes.filter((s) => s.para_usuario === miId && s.estado === 'abierta');
}

/** Recordatorios vivos ordenados por fecha. */
export function recordatoriosVivos(rs: AgenteRecordatorio[]): AgenteRecordatorio[] {
  return rs
    .filter((r) => r.estado === 'pendiente' || r.estado === 'enviado' || r.estado === 'pospuesto')
    .sort((a, b) => a.cuando.localeCompare(b.cuando));
}

/** «HH:mm» válido (00:00–23:59). */
export function horaValida(v: string | null | undefined): boolean {
  return !!v && /^([01]\d|2[0-3]):[0-5]\d$/.test(v);
}

/** El servidor puede devolver `time` como HH:mm:ss; la pantalla trabaja con HH:mm. */
export function horaCorta(v: string | null | undefined): string {
  return (v ?? '').slice(0, 5);
}

export const DIAS_CORTOS = ['', 'Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

/**
 * «Lun–vie» / «Vie» / «Lun, mié» a partir de días ISO (1=lun … 7=dom). `t` traduce cada pieza (por defecto, identidad)
 * para que en inglés/criollo no quede un texto compuesto en español.
 */
export function diasTexto(dias: number[], t: (s: string) => string = (s) => s): string {
  const d = [...new Set(dias)].sort((a, b) => a - b);
  if (d.length === 0) return '';
  if (d.length === 7) return t('Todos los días');
  const consecutivos = d.every((x, i) => i === 0 || x === d[i - 1] + 1);
  if (d.length >= 3 && consecutivos) return `${t(DIAS_CORTOS[d[0]])}–${t(DIAS_CORTOS[d[d.length - 1]]).toLowerCase()}`;
  return d.map((x) => t(DIAS_CORTOS[x])).join(', ');
}

export function frecuenciaTexto(f: string): string {
  switch (f) {
    case 'diaria': return 'Diaria';
    case 'semanal': return 'Semanal';
    case 'mensual': return 'Mensual';
    default: return 'Por evento';
  }
}
