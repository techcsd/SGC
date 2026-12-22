/**
 * EC5 — animación de cabecera: qué variante lleva cada pantalla. UN solo archivo para todo el mapa ruta → variante
 * (la web y la app usan los mismos ids; ver docs/ANIMACIONES-CABECERA.md). El SVG y el movimiento vienen del mock aprobado
 * (Claude Design: «Main» + «Modulos») y viven en `shared/ui/saludo-animado`.
 */
export const VARIANTES_CABECERA = [
  'grua', 'flota', 'inventario', 'compras', 'bitacora', 'gerencia', 'rrhh', 'proyectos', 'documentos', 'legal', 'ingenieria',
  'tareas', 'reuniones', 'tecnologia', 'developer', 'sistema', 'compa', 'mensajes',
] as const;

export type VarianteCabecera = (typeof VARIANTES_CABECERA)[number];

/** Tamaños en px: 72 solo junto a «Bienvenido» del Dashboard; 40 junto al título de cada pantalla; 32 en la barra superior (respaldo). */
export type TamanoCabecera = 72 | 40 | 32;

/**
 * Primer segmento de la URL → variante. Es EXPLÍCITO a propósito: una ruta de primer nivel que no aparezca aquí hace fallar la prueba
 * (`cabecera-animada.spec.ts` recorre todas las rutas del menú), así ningún módulo nuevo queda sin variante por olvido.
 * Sin módulo (Configuración, Perfil, Dudas, Soporte…) → la grúa del Dashboard.
 */
export const VARIANTE_POR_SEGMENTO: Record<string, VarianteCabecera> = {
  dashboard: 'grua', '': 'grua', perfil: 'grua', configuracion: 'grua', ajustes: 'grua', dudas: 'grua', soporte: 'grua',
  'app-movil': 'grua', practica: 'grua', demo: 'grua', herramientas: 'grua', 'historial-versiones': 'grua', borrador: 'grua',
  'por-firmar': 'grua', d: 'grua', 'conduce-qr': 'grua', 'conduce-recibir': 'grua', notas: 'tareas',
  direccion: 'gerencia', inventario: 'inventario', compras: 'compras', rrhh: 'rrhh', proyectos: 'proyectos', obra: 'proyectos',
  flota: 'flota', alquiler: 'flota', transporte: 'flota', incentivos: 'flota', 'mi-rendimiento': 'flota', 'solicitudes-movimiento': 'flota',
  bitacora: 'bitacora', documentos: 'documentos', legal: 'legal', ingenieria: 'ingenieria', tareas: 'tareas', reuniones: 'reuniones',
  tecnologia: 'tecnologia', admin: 'sistema', mensajes: 'mensajes', asistente: 'compa', claude: 'compa', 'mi-agente': 'compa', calendario: 'reuniones',
};

/** Pantallas de Tecnología que son de desarrollo (Developer: cursor que parpadea). */
const RX_DEVELOPER = /^\/tecnologia\/(dev-notes|qa|issues|jira)(\/|$)/;

const segmento = (url: string): string => url.split(/[?#]/)[0].split('/').filter(Boolean)[0] ?? '';

/** ¿Esta ruta es el Dashboard (que tiene SU propia grúa de 72 px junto a «Bienvenido»)? */
export function esDashboard(url: string): boolean {
  return segmento(url) === '' || segmento(url) === 'dashboard';
}

export function varianteParaRuta(url: string): VarianteCabecera {
  const path = url.split(/[?#]/)[0];
  if (RX_DEVELOPER.test(path)) return 'developer';
  return VARIANTE_POR_SEGMENTO[segmento(url)] ?? 'grua';
}

/** ¿El primer segmento está mapeado de forma explícita? (lo usa la prueba para detectar módulos sin variante) */
export function tieneVarianteExplicita(url: string): boolean {
  return segmento(url) in VARIANTE_POR_SEGMENTO;
}
