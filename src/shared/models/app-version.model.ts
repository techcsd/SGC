export type Plataforma = 'web' | 'movil' | 'movil_chat';

/** Etiqueta de cambio (estilo "Keep a Changelog"). */
export type CambioTag = 'nuevo' | 'mejora' | 'arreglo' | 'seguridad';

export interface CambioItem {
  t: CambioTag | string;
  d: string;
  /** AJ1 — módulo al que pertenece el cambio (agrupación de bullets, opcional). */
  m?: string;
}

export const CAMBIO_META: Record<string, { label: string; badge: string }> = {
  nuevo: { label: 'Nuevo', badge: 'success' },
  mejora: { label: 'Mejora', badge: 'info' },
  arreglo: { label: 'Arreglo', badge: 'warning' },
  seguridad: { label: 'Seguridad', badge: 'purple' },
};

/** Versión de la app (móvil o web) — rollout por etapas (R15) + historial/timeline. */
export interface AppVersion {
  id: string;
  version: string;
  plataforma: Plataforma;
  fecha: string | null;
  titulo: string | null;
  cambios: CambioItem[];
  url: string | null;
  /** CD6 — URL inmutable del deployment (Vercel) de esa versión; distinta de `url`
   *  (commit de GitHub). Solo Tecnología la abre, y apunta a dev. */
  deploy_url: string | null;
  notas: string | null;
  apk_url: string | null;
  /** Código numérico comparable (semver → entero). Derivado en BD si no se fija. */
  version_code: number | null;
  publicada: boolean;
  minima: boolean;
  created_at: string;
  publicada_at: string | null;
  publicada_por: string | null;
}

/** Convierte "1.10.0" → 1010000 para comparar versiones como SEMVER (no string). */
export function semverCode(version: string | null | undefined): number {
  const v = (version ?? '').replace(/[^0-9.]/g, '');
  const [maj = '0', min = '0', pat = '0'] = v.split('.');
  return (+maj || 0) * 1_000_000 + (+min || 0) * 1_000 + (+pat || 0);
}

export interface AppVersionFormData {
  version: string;
  notas: string | null;
  apk_url: string | null;
  publicada: boolean;
  minima: boolean;
}

/** CO1 — fila de sgc.dispositivos_listado() (Sistema › Versiones de la app). */
export interface DispositivoRow {
  usuario_id: string;
  usuario_nombre: string;
  plataforma: string;
  modelo: string | null;
  app_version: string | null;
  visto_at: string;
  primer_uso: string;
  atascado: boolean;
}

/** Resultado del RPC público sgc.version_publicada(). */
export interface VersionPublicada {
  version_publicada: string | null;
  version_code: number | null;
  notas: string | null;
  apk_url: string | null;
  version_minima: string | null;
  version_minima_code: number | null;
}
