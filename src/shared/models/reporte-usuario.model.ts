export type ReporteTipo = 'comentario' | 'bug' | 'sugerencia';
export type ReporteEstado = 'abierto' | 'en_progreso' | 'resuelto' | 'descartado';

/** A photo attached to a user report (captured from the app, bucket `reportes`). */
export interface ReporteFoto {
  id: string;
  reporte_id: string;
  storage_path: string;
  created_at: string;
}

export interface ReporteUsuario {
  id: string;
  /** EM3 — código legible RP-00001 (referencia para Claude Code y para hablar de un reporte). */
  codigo: string;
  usuario_id: string;
  usuario?: { nombre: string; email: string };
  tipo: ReporteTipo;
  asunto: string;
  descripcion: string;
  estado: ReporteEstado;
  asignado_a: string | null;
  /** EH7a — original del que este reporte es duplicado, y cuándo lo editó su autor. */
  duplicado_de?: string | null;
  editado_en?: string | null;
  asignado?: { nombre: string } | null;
  respuesta_admin: string | null;
  created_at: string;
  updated_at: string;
  resuelto_en: string | null;
  fotos?: ReporteFoto[];
  /** DX10 — documentos adjuntos (PDF/Word/Excel/CSV/TXT). */
  adjuntos?: ReporteAdjunto[];
  // DB6 — resumen con IA guardado con el reporte (nota de ronda / prompt de hotfix).
  ia_resumen?: ReporteIaResumen | null;
  ia_resumen_at?: string | null;
  // EL2 — reporte por nota de voz: el audio (privado, bucket `reportes`), lo que dijo y el resumen para leer sin escuchar.
  origen?: 'texto' | 'voz';
  voz_audio_path?: string | null;
  voz_duracion_s?: number | null;
  voz_transcripcion?: string | null;
  voz_resumen?: ReporteVozEstructurado | null;
  voz_estado?: ReporteVozEstado | null;
  voz_audio_borrado_en?: string | null;
}

export type ReporteVozEstado = 'pendiente' | 'listo' | 'fallo' | 'sin_consentimiento';

/** EL2 — salida de la edge `reporte-desde-voz` (lo que la IA entendió de la nota de voz). */
export interface ReporteVozEstructurado {
  tipo: ReporteTipo;
  asunto: string;
  descripcion: string;
  pantalla: string | null;
  pasos: string[];
  impide_trabajar: boolean;
  resumen: string[];
}

export interface ReporteAdjunto {
  id: string;
  reporte_id: string;
  storage_path: string;
  nombre_original: string;
  mime: string;
  tamano_bytes: number;
  created_at: string;
}

/** DB6 — salida de la edge `resumir-reporte`, persistida en `ia_resumen`. */
export interface ReporteIaResumen {
  resumen_ronda: string;
  es_hotfix: boolean;
  motivo: string;
  prompt_hotfix: string | null;
}

export const REPORTE_TIPO_LABELS: Record<ReporteTipo, string> = {
  comentario: 'Comentario',
  bug: 'Error / Bug',
  sugerencia: 'Sugerencia',
};

export const REPORTE_ESTADO_LABELS: Record<ReporteEstado, string> = {
  abierto: 'Abierto',
  en_progreso: 'En progreso',
  resuelto: 'Resuelto',
  descartado: 'Descartado',
};
