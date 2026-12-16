// CZ3/CZ9 — Vault ("Bóveda") de Administración. Metadata SOLO (nunca el valor
// cifrado — las columnas secretas están reveocadas a `authenticated`, se leen
// únicamente a través de la edge `boveda`).

export type BovedaTipo = 'cuenta' | 'api' | '2fa' | 'nota' | 'archivo';

export interface BovedaEntrada {
  id: string;
  tipo: BovedaTipo;
  nombre: string;
  sitio_url: string | null;
  usuario_texto: string | null;
  // DH4 — persona responsable DENTRO del SGC (distinto de `usuario_texto`, que es
  // el usuario/login del SITIO externo).
  responsable_id: string | null;
  responsable_nombre?: string | null;
  archivo_path: string | null;
  archivo_nombre: string | null;
  archivo_mime: string | null;
  etiquetas: string[];
  rotar_cada_dias: number | null;
  ultima_rotacion: string | null;
  notas: string | null;
  creado_por: string | null;
  created_at: string;
  updated_at: string;
}

export type BovedaEstadoRotacion = 'al_dia' | 'por_rotar' | 'vencida' | 'sin_rotacion';

export interface BovedaAcceso {
  id: string;
  usuario_id: string;
  entrada_id: string | null;
  accion: string;
  detalle: string | null;
  ip: string | null;
  user_agent: string | null;
  created_at: string;
}

/** EJ3 — fila del registro de accesos con nombres resueltos por la RPC `boveda_accesos_listar`. */
export interface BovedaAccesoFila extends BovedaAcceso {
  usuario_nombre: string;
  entrada_nombre: string | null;
  entrada_eliminada: boolean;
  total: number;
}

export interface BovedaAccesosContadores {
  aperturas_7d: number;
  reveladas_7d: number;
  fallos_7d: number;
  bloqueos_7d: number;
}

export interface BovedaAccesosFiltro {
  desde?: string | null;
  hasta?: string | null;
  accion?: string | null;
  usuario?: string | null;
  entrada?: string | null;
  buscar?: string | null;
  limit?: number;
  offset?: number;
}
