// AR1 — Registro de Personal de obra.

export type Nacionalidad = 'dominicano' | 'haitiano' | 'otro';
// AV4 — id_permiso_trabajo = el "ID" que RRHH describe como permiso de trabajo (haitianos).
export type TipoDocumento = 'cedula' | 'id_permiso_trabajo' | 'pasaporte' | 'carnet_electoral' | 'ninguno';
export type EstadoPersonal = 'activo' | 'inactivo';
// AV4 — estado de aseguramiento (flag manual + fecha + documento de respaldo opcional).
export type AseguramientoEstado = 'asegurado' | 'no_asegurado' | 'desconocido';

/** Los 5 tipos de foto de evidencia (en orden del wizard). */
export type FotoTipo = 'persona' | 'documento' | 'pared' | 'carnet' | 'persona_carnet_cedula';

export interface Cargo {
  id: string;
  codigo: string;
  nombre: string;
  descripcion?: string | null;
  categoria?: string | null;
  activo: boolean;
  orden: number;
}

export interface PersonalFoto {
  id: string;
  personal_id: string;
  tipo: FotoTipo;
  foto_path: string;
  created_at: string;
}

export interface PersonalFirma {
  id: string;
  personal_id: string;
  plantilla_id?: string | null;
  documento_nombre: string;
  firma_path: string;
  documento_path?: string | null;
  metodo: 'pad' | 'foto';
  // AZ1 — snapshot congelado del documento firmado (valores resueltos + HTML final).
  valores?: Record<string, string> | null;
  documento_html?: string | null;
  firmado_at: string;
}

// CF1 — líneas de firma por rol de un documento (empleador/testigos además del trabajador).
export type FirmaRol = 'trabajador' | 'empleador' | 'testigo_1' | 'testigo_2';
export type FirmaLineaEstado = 'pendiente' | 'firmado' | 'papel';

export interface FirmaLinea {
  id: string;
  firma_id: string;
  rol: FirmaRol;
  estado: FirmaLineaEstado;
  metodo: 'pad' | 'foto' | 'fisico' | null;
  firma_path: string | null;
  firmante_nombre: string | null;
  firmante_cedula: string | null;
  firmado_por: string | null;
  firmado_at: string | null;
}

export const FIRMA_ROL_LABEL: Record<FirmaRol, string> = {
  trabajador: 'El trabajador',
  empleador: 'El empleador',
  testigo_1: 'Testigo 1',
  testigo_2: 'Testigo 2',
};

export interface FirmaPendienteBandeja {
  firma_id: string;
  personal_id: string;
  trabajador: string;
  documento_nombre: string;
  proyecto: string | null;
  proyecto_id: string | null;
  firmado_trabajador_at: string;
  roles_pendientes: FirmaRol[] | null;
  dias: number;
}

export interface PersonalObra {
  id: string;
  proyecto_id: string;
  nombre: string;
  apellido?: string | null;
  nacionalidad: Nacionalidad;
  tipo_documento: TipoDocumento;
  documento_numero?: string | null;
  cargo_id?: string | null;
  empleado_id?: string | null;
  telefono?: string | null;
  notas?: string | null;
  // AV4 — eje TECNICO (cuadrilla) + aseguramiento + activo en la obra (ciclo de import).
  cuadrilla?: string | null;
  aseguramiento_estado?: AseguramientoEstado;
  aseguramiento_fecha?: string | null;
  aseguramiento_doc_path?: string | null;
  activo_en_obra?: boolean;
  carnet_numero?: string | null;
  carnet_emitido_at?: string | null;
  carnet_emitido_por?: string | null;
  estado: EstadoPersonal;
  es_prueba?: boolean;
  registrado_por?: string | null;
  registrado_por_nombre?: string | null; // CE2 — nombre resuelto por el RPC definer
  tiene_contrato?: boolean; // CE1 — hay al menos una firma/contrato
  tiene_foto_persona?: boolean; // CE1/CE4 — foto de la persona cargada
  domicilio?: string | null; // CF7 — domicilio del trabajador (contrato)
  fecha_nacimiento?: string | null; // EJ6 — la pide Aseguramiento
  maestro_id?: string | null; // EJ6 — encargado de cuadrilla (Recibo de descargo maestro)
  tarifa_hora?: number | null; // CF7 — salario por hora (contrato)
  lote_import?: string | null; // AT5/AV4 — presente si vino de una importación
  documento_numero_norm?: string | null; // BL5 — dígitos del documento (dedupe)
  // CE9/CE16 — borrado lógico (papelera 30 días / descartado al fusionar).
  eliminado_at?: string | null;
  eliminado_motivo?: string | null;
  // AX2 — usuario del sistema enlazado (acceso por cédula del capataz).
  usuario_id?: string | null;
  created_at: string;
  updated_at: string;
  // joins
  cargo?: Cargo | null;
  proyecto?: { nombre: string; codigo?: string | null } | null;
  registrador?: { nombre: string } | null; // BL5 — quién lo registró
}

/** CE16 — un grupo de posibles duplicados (mismo documento normalizado). */
export interface DuplicadoGrupo {
  documento: string;
  registros: {
    id: string;
    nombre: string;
    documento_numero: string | null;
    tipo_documento: string;
    proyecto_id: string;
    proyecto: string | null;
    importado: boolean;
    registrado_por: string | null;
    created_at: string;
    fotos: number;
    firmas: number;
  }[];
}

export interface PersonalConteos {
  total: number;
  por_cargo: { cargo: string; codigo: string | null; total: number }[];
  por_nacionalidad: { nacionalidad: string; total: number }[];
}

export const NACIONALIDADES: { value: Nacionalidad; label: string }[] = [
  { value: 'dominicano', label: 'Dominicano' },
  { value: 'haitiano', label: 'Haitiano' },
  { value: 'otro', label: 'Otra' },
];

export const TIPOS_DOCUMENTO: { value: TipoDocumento; label: string }[] = [
  { value: 'cedula', label: 'Cédula' },
  { value: 'id_permiso_trabajo', label: 'ID / permiso de trabajo' },
  { value: 'pasaporte', label: 'Pasaporte' },
  { value: 'carnet_electoral', label: 'Carnet electoral' },
  { value: 'ninguno', label: 'Sin documento' },
];

// AV4 — estados de aseguramiento para el semáforo de la vista de control.
export const ASEGURAMIENTO_ESTADOS: { value: AseguramientoEstado; label: string }[] = [
  { value: 'asegurado', label: 'Asegurado' },
  { value: 'no_asegurado', label: 'No asegurado' },
  { value: 'desconocido', label: 'Sin dato' },
];

/** Guía de las 5 fotos del expediente (orden + instrucción). Al registrar solo se piden 3: ver FOTOS_REGISTRO. */
export const FOTOS_GUIA: { tipo: FotoTipo; label: string; ayuda: string }[] = [
  { tipo: 'persona', label: 'Foto de la persona', ayuda: 'Rostro visible, de frente.' },
  { tipo: 'documento', label: 'Foto del documento', ayuda: 'Cédula o pasaporte, legible.' },
  { tipo: 'pared', label: 'Foto pegado a la pared', ayuda: 'Cuerpo de frente contra la pared (tipo ficha).' },
  { tipo: 'carnet', label: 'Foto del carnet', ayuda: 'El carnet emitido, legible.' },
  { tipo: 'persona_carnet_cedula', label: 'Persona con carnet y cédula', ayuda: 'Sosteniendo el carnet y la cédula, rostro visible.' },
];

/** EI7 — fotos que se piden AL REGISTRAR (aún no hay carnet): persona, documento, pared. */
export const FOTOS_REGISTRO = FOTOS_GUIA.filter((g) => g.tipo === 'persona' || g.tipo === 'documento' || g.tipo === 'pared');
/** EI7 — fotos de la ENTREGA del carnet (opcionales; se piden con el carnet ya emitido). */
export const FOTOS_ENTREGA_CARNET = FOTOS_GUIA.filter((g) => g.tipo === 'carnet' || g.tipo === 'persona_carnet_cedula');

export const NACIONALIDAD_LABEL: Record<string, string> = {
  dominicano: 'Dominicano',
  haitiano: 'Haitiano',
  otro: 'Otra',
};

/** EJ6 — documento legal del expediente (contrato por obra, descargos, renuncia). */
export type PersonalDocCategoria = 'contrato_obra' | 'descargo_csd' | 'descargo_maestro' | 'carta_renuncia';
export type PersonalDocEstado = 'generado' | 'por_firmar' | 'firmado' | 'anulado';

export interface PersonalDocumento {
  id: string;
  personal_id: string;
  plantilla_id: string | null;
  plantilla_version: number | null;
  categoria: PersonalDocCategoria | 'otro';
  estado: PersonalDocEstado;
  valores: Record<string, string>;
  docx_path: string | null;
  pdf_path: string | null;
  firmado_path: string | null;
  generado_at: string;
  firmado_at: string | null;
}

export const PERSONAL_DOC_LABEL: Record<PersonalDocCategoria, string> = {
  contrato_obra: 'Contrato por obra o servicio',
  descargo_csd: 'Recibo de descargo (empresa)',
  descargo_maestro: 'Recibo de descargo (maestro)',
  carta_renuncia: 'Carta de renuncia',
};
export const PERSONAL_DOC_ESTADO_LABEL: Record<PersonalDocEstado | 'no_generado', string> = {
  no_generado: 'No generado', generado: 'Generado', por_firmar: 'Por firmar', firmado: 'Firmado', anulado: 'Anulado',
};

/** EJ6 — solicitud de aseguramiento (bandeja de RRHH). */
export type AseguramientoSolicitudEstado = 'por_asegurar' | 'faltan_datos' | 'enviado' | 'asegurado' | 'rechazado' | 'baja_pendiente' | 'dado_de_baja';
export interface AseguramientoFila {
  id: string; tipo: 'alta' | 'baja'; estado: AseguramientoSolicitudEstado; created_at: string; updated_at: string; personal_id: string;
  nombre: string; documento: string | null; tipo_documento: string | null; cargo: string | null; obra: string | null;
  fecha_nacimiento: string | null; tarifa_hora: number | null;
  cedula_path: string | null; contrato_firmado_path: string | null; contrato_firmado_at: string | null;
  poliza_numero: string | null; aseguradora: string | null; vence: string | null; pdf_path: string | null;
  falta_texto: string | null; notas: string | null; pedido_por_nombre: string | null;
}
export const ASEGURAMIENTO_ESTADO_LABEL: Record<AseguramientoSolicitudEstado, string> = {
  por_asegurar: 'Por asegurar', faltan_datos: 'Faltan datos', enviado: 'Enviado a la aseguradora', asegurado: 'Asegurado',
  rechazado: 'Rechazado', baja_pendiente: 'Baja pendiente', dado_de_baja: 'Dado de baja',
};
