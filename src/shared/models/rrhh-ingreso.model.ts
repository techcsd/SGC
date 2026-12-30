// EO2 — RRHH › Ingreso (checklist de nuevo empleado). Forma que devuelven las RPC rrhh_ingreso_*.

export type IngresoItemEstado = 'pendiente' | 'completado' | 'no_aplica';
export type IngresoEstado = 'en_curso' | 'completado' | 'cancelado';
export type IngresoReglaAuto =
  | 'doc_cedula' | 'doc_foto' | 'contacto_emergencia' | 'afp_ars' | 'cuenta_banco' | 'doc_antecedentes'
  | 'doc_contrato' | 'correo_corporativo' | 'usuario_sgc' | 'csd_app' | 'laptop' | 'carnet';

export interface IngresoItem {
  id: string;
  clave: string;
  bloque: 1 | 2 | 3 | 4;
  orden: number;
  titulo: string;
  descripcion: string | null;
  regla_auto: IngresoReglaAuto | null;
  doc_tipo: string | null;
  tutorial_slug: string | null;
  estado: IngresoItemEstado;
  origen: 'manual' | 'auto';
  completado_at: string | null;
  completado_por_nombre: string | null;
  documento_id: string | null;
  nota: string | null;
  /** Carnet: id en Personal de obra, para abrir el expediente e imprimirlo. */
  ref_id: string | null;
  puede_marcar_visto: boolean;
}

export interface IngresoDetalle {
  existe: boolean;
  ingreso?: { id: string; estado: IngresoEstado; creado_at: string; completado_at: string | null } | null;
  empleado?: {
    id: string; nombre: string; apellido: string; cargo: string; departamento: string | null;
    fecha_ingreso: string; usuario_id: string | null;
  };
  puede_operar?: boolean;
  es_propio?: boolean;
  total?: number;
  completados?: number;
  items?: IngresoItem[];
}

export interface IngresoResumen {
  id: string;
  empleado_id: string;
  nombre: string;
  apellido: string;
  cargo: string;
  departamento: string | null;
  fecha_ingreso: string;
  creado_at: string;
  total: number;
  completados: number;
}

export interface DriveSugerencia { carpeta_id: string; nombre: string; con_rol: number; total_rol: number; }
export interface DriveSugerencias { disponible: boolean; carpetas: DriveSugerencia[]; motivo?: string; }

export const BLOQUES_INGRESO: { bloque: 1 | 2 | 3 | 4; titulo: string }[] = [
  { bloque: 1, titulo: 'Lo que nos entrega' },
  { bloque: 2, titulo: 'Cuentas y equipo' },
  { bloque: 3, titulo: 'Carpetas de Drive' },
  { bloque: 4, titulo: 'Cómo trabajamos aquí' },
];
