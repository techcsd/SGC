/** ED — Veto de personal de obra (docs/VETO-PERSONAL-OBRA.md). */
export type VetoCategoria =
  | 'conducta_violenta' | 'acoso' | 'robo_hurto' | 'fraude' | 'falsificacion_documentos'
  | 'abandono_obra' | 'seguridad_grave' | 'consumo_sustancias' | 'otro';

export const VETO_CATEGORIAS: { value: VetoCategoria; label: string }[] = [
  { value: 'conducta_violenta', label: 'Conducta violenta' },
  { value: 'acoso', label: 'Acoso' },
  { value: 'robo_hurto', label: 'Robo o hurto' },
  { value: 'fraude', label: 'Fraude' },
  { value: 'falsificacion_documentos', label: 'Falsificación de documentos' },
  { value: 'abandono_obra', label: 'Abandono de obra' },
  { value: 'seguridad_grave', label: 'Falta grave de seguridad' },
  { value: 'consumo_sustancias', label: 'Consumo de sustancias en obra' },
  { value: 'otro', label: 'Otro' },
];

export const VETO_MOTIVO_MIN = 15;
/** EI5 — mínimo del motivo de «Es otra persona». */
export const VETO_MOTIVO_EXCEPCION_MIN = 10;
/** Código estable que devuelven el trigger (mensaje) y los importadores (campo `codigo`). */
export const PERSONA_VETADA = 'persona_vetada';

export function vetoCategoriaLabel(c: string | null | undefined): string {
  return VETO_CATEGORIAS.find((x) => x.value === c)?.label ?? 'Otro';
}

export interface VetoInfo {
  id: string;
  nombre: string;
  categoria: VetoCategoria;
  motivo: string;
  vetado_por: string | null;
  vetado_por_nombre: string | null;
  vetado_at: string;
}

/** EI5 — dato que identifica a la persona y coincidió con un veto vigente. */
export type VetoDatoCoincide = 'documento' | 'documento_digitos' | 'nombre' | 'telefono';

export const VETO_DATO_LABEL: Record<VetoDatoCoincide, string> = {
  documento: 'documento',
  documento_digitos: 'documento',
  nombre: 'nombre completo',
  telefono: 'teléfono',
};

/** «nombre completo, documento» a partir de los datos que coincidieron (sin repetidos). */
export function vetoCoincideTexto(datos: readonly string[] | null | undefined): string {
  const out: string[] = [];
  for (const d of datos ?? []) {
    const l = VETO_DATO_LABEL[d as VetoDatoCoincide] ?? d;
    if (!out.includes(l)) out.push(l);
  }
  return out.join(', ');
}

export interface VetoConsulta {
  vetado: boolean;
  veto: VetoInfo | null;
  posible_coincidencia: { veto_id: string; nombre: string; categoria: VetoCategoria; tiene_documento: boolean }[];
  /** EI5 — true si el servidor bloqueará el registro (documento, nombre completo o teléfono coinciden). */
  bloquea?: boolean;
  coincide_por?: VetoDatoCoincide[];
  coincidencias?: { veto_id: string; nombre: string; categoria: VetoCategoria; dato: VetoDatoCoincide }[];
}

/** Persona vetada registrada (activa) en una obra. */
export interface VetadoEnObra {
  personal_id: string;
  proyecto_id: string;
  proyecto_nombre: string;
  nombre: string;
  documento: string | null;
  veto_id: string;
  categoria: VetoCategoria;
  motivo: string;
  vetado_por: string | null;
  vetado_por_nombre: string | null;
  vetado_at: string;
  activo_en_obra: boolean;
}

export interface VetoListado {
  id: string;
  nombre: string;
  documento: string | null;
  categoria: VetoCategoria;
  motivo: string;
  estado: 'vigente' | 'levantado';
  vetado_at: string;
  es_prueba?: boolean;
  vetado_por_nombre: string | null;
  levantado_at: string | null;
  levantado_motivo: string | null;
  obras_activas: { personal_id: string; proyecto_id: string; proyecto_nombre: string }[];
}

/** Alerta (sin bloqueo) de un candidato de Reclutamiento. */
export interface VetoAlertaCandidato {
  alerta: boolean;
  nivel: 'documento' | 'nombre' | null;
  categoria: VetoCategoria | null;
}
