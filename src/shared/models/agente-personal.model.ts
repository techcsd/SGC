// EK1 (PROMPT-174 F3) — «Mi agente»: modelos del agente personal por rol.
// Fuente de verdad del contrato: sql/2026-12-18-ek1-agentes-personales.sql

export type AvisosMensajesEn = 'auto' | 'csd_chat' | 'csd_app' | 'ambas';

export interface AgenteAjustes {
  canales: { campana: boolean; push: boolean; correo: boolean; whatsapp: boolean };
  silencio: { desde: string; hasta: string; domingo: boolean };
  hora_reportes: string | null;
  avisos_mensajes_en: AvisosMensajesEn;
  recordar_evento_min: number;
}

export const AJUSTES_POR_DEFECTO: AgenteAjustes = {
  canales: { campana: true, push: true, correo: false, whatsapp: false },
  silencio: { desde: '19:00', hasta: '06:30', domingo: true },
  hora_reportes: null,
  avisos_mensajes_en: 'auto',
  recordar_evento_min: 15,
};

export interface AgenteEstadoPersona {
  usuario_id: string;
  activo: boolean;
  pausado: boolean;
  ajustes: Partial<AgenteAjustes>;
  ultima_corrida?: string | null;
}

export type EntregaEstado = 'pendiente' | 'entregado' | 'atrasado' | 'exento';

export interface AgenteEntrega {
  id: string;
  nombre: string;
  frecuencia: 'diaria' | 'semanal' | 'mensual' | 'por_evento';
  detector: string;
  periodo: string;
  vence_at: string | null;
  estado: EntregaEstado;
  entregado_at: string | null;
  detectado_por: 'trigger' | 'conciliacion' | 'manual' | null;
  /** EM11.6 — pantalla del pendiente («Ir al pendiente»); null si no hay una. */
  ruta?: string | null;
  /** EM-H2 — al agrupar: cuántas ocurrencias más de la misma entrega siguen abiertas, y cuántas de ellas atrasadas. */
  otras?: number;
  atrasadas_n?: number;
}

export type RecordatorioRepetir = { tipo: 'diaria' | 'semanal' | 'dias'; dias?: number[] } | null;

export interface AgenteRecordatorio {
  id: string;
  texto: string;
  cuando: string;
  repetir: RecordatorioRepetir;
  origen: 'usuario' | 'agente' | 'entregable' | 'calendario';
  estado: 'pendiente' | 'enviado' | 'pospuesto' | 'hecho' | 'cancelado';
}

export type SolicitudEstado = 'abierta' | 'respondida_auto' | 'respondida' | 'vencida' | 'cancelada';

export interface AgenteSolicitud {
  id: string;
  de_usuario: string;
  de_nombre: string;
  para_usuario: string;
  para_nombre: string;
  pregunta: string;
  estado: SolicitudEstado;
  respuesta: string | null;
  respondida_por: 'agente' | 'persona' | null;
  intentos: number;
  created_at: string;
}

export type InformeTipo = 'dia' | 'semana' | 'equipo' | 'manana';

export interface AgenteInforme {
  id: string;
  tipo: InformeTipo;
  periodo: string;
  created_at: string;
  pdf_path: string | null;
}

export interface AgenteContadores {
  por_entregar: number;
  atrasadas: number;
  recordatorios: number;
  preguntas: number;
}

export interface AgentePanel {
  agente: AgenteEstadoPersona | null;
  entregas: AgenteEntrega[];
  recordatorios: AgenteRecordatorio[];
  solicitudes: AgenteSolicitud[];
  informes: AgenteInforme[];
  contadores: AgenteContadores;
}

export interface AgenteEquipoFila {
  usuario_id: string;
  nombre: string;
  roles: string | null;
  entregadas_semana: number;
  pendientes: number;
  atrasadas: number;
  preguntas_sin_respuesta: number;
}

/** EN3 — una entrega atrasada o de hoy (`agente_equipo_detalle`; sin texto libre de la persona). */
export interface AgenteEquipoEntrega {
  entrega_id: string;
  nombre: string;
  periodo: string;
  vence_at: string | null;
  estado: 'pendiente' | 'atrasado';
  vehiculo: string | null;
}

export interface AgenteEquipoDetalle {
  usuario_id: string;
  nombre: string;
  atrasadas: AgenteEquipoEntrega[];
  hoy: AgenteEquipoEntrega[];
  recordado_hoy: boolean;
}

/** Fila de `sgc.assistant_memory` (lo que el asistente recuerda de la persona). */
export interface AgenteMemoria {
  id: string;
  clave: string;
  valor: string;
  updated_at: string;
}

// ── Admin › Agentes por rol ─────────────────────────────────────────────────

/** Lista cerrada de detectores (check de `agente_entregables.detector`). */
export const DETECTORES = [
  'bitacora_dia',
  'informe_semanal_obra',
  'requisicion_semana',
  'tarea_completada',
  'documento_subido',
  'personal_doc_firmado',
  'combustible_registro',
  'checklist_vehiculo',
  'manual',
] as const;
export type Detector = (typeof DETECTORES)[number];

/** Texto humano de cada detector («cómo sabe que se entregó»). */
export const DETECTOR_LABEL: Record<Detector, string> = {
  bitacora_dia: 'Bitácora del día en su obra',
  informe_semanal_obra: 'Informe semanal de obra enviado',
  requisicion_semana: 'Requisición creada en su obra',
  tarea_completada: 'Tarea completada',
  documento_subido: 'Documento generado o subido',
  personal_doc_firmado: 'Documento de personal firmado',
  combustible_registro: 'Registro de combustible',
  checklist_vehiculo: 'Checklist de vehículo',
  manual: 'La persona lo marca a mano',
};

export const FRECUENCIAS = ['diaria', 'semanal', 'mensual', 'por_evento'] as const;
export type Frecuencia = (typeof FRECUENCIAS)[number];

export interface PlantillaReporte {
  tipo: InformeTipo;
  hora: string;
  dias: number[];
}

export interface PlantillaAutonomia {
  solo: string[];
  borrador: string[];
  nunca: string[];
}

export interface AgentePlantillaRol {
  rol_id: number;
  activo: boolean;
  instrucciones: string;
  herramientas: string[];
  autonomia: PlantillaAutonomia;
  reportes: PlantillaReporte[];
  tope_diario_usd: number;
  persona_puede_cambiar_hora: boolean;
  ve_equipo_de: string[];
  semilla_ek: boolean;
}

export interface AgenteEntregable {
  id: string;
  rol_id: number | null;
  usuario_id: string | null;
  nombre: string;
  frecuencia: Frecuencia;
  dias: number[];
  hora_limite: string;
  detector: Detector;
  espera_rol_id: number | null;
  activo: boolean;
  semilla_ek: boolean;
}

/** Rol con su conteo de personas (para la lista de la izquierda). */
export interface RolConAgentes {
  id: number;
  codigo: string;
  nombre: string;
  personas: number;
  plantilla: AgentePlantillaRol | null;
}

export const TIPO_INFORME_LABEL: Record<InformeTipo, string> = {
  manana: 'Resumen de la mañana',
  dia: 'Resumen del día',
  semana: 'Semana de mi obra',
  equipo: 'Resumen del equipo',
};
