// EK2 — Calendario unificado: contrato de las RPC `sgc.calendario_mi_estado()` y
// `sgc.calendario_mis_eventos(desde, hasta)`.

export type CalendarioCapa = 'google' | 'sgc' | 'agente';
export type CalendarioSubtipo =
  | 'reunion' | 'tarea' | 'mantenimiento' | 'doc_flota' | 'poliza' | 'recordatorio' | 'entregable' | 'evento';
export type CalendarioEstadoConexion = 'pendiente' | 'conectado' | 'no_empresa' | 'sin_permiso' | 'error';

export interface CalendarioEstadoModel {
  estado: CalendarioEstadoConexion;
  ultimo_sync: string | null;
  /** Mensaje ya amigable en español (nunca texto técnico). */
  ultimo_error: string | null;
  email: string | null;
  es_empresa: boolean;
  minutos_desde_sync: number | null;
}

export interface CalendarioEventoModel {
  id: string;
  capa: CalendarioCapa;
  titulo: string;
  /** timestamptz ISO. */
  inicio: string;
  fin: string | null;
  todo_el_dia: boolean;
  lugar: string | null;
  enlace: string | null;
  estado: string | null;
  ref_tabla: string | null;
  ref_id: string | null;
  privado: boolean;
  subtipo: CalendarioSubtipo | null;
}

export type CalendarioVista = 'dia' | 'semana' | 'mes' | 'agenda';
