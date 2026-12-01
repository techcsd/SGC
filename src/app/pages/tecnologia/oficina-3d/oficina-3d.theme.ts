// EB-F8 — TEMA ÚNICO de la Oficina 3D: colores, materiales, luces y posiciones. El aspecto sale del mock
// aprobado (27-nov-2026); si hay que retocar el look, se toca SOLO este archivo.
// Los textos de usuario NO viven aquí (van por i18n en el componente); aquí solo claves técnicas y nombres de reserva.

import type { AgenteClave } from '../../../../shared/services/agentes.service';
import type { EstadoEscritorio } from './oficina-3d.reductor';

/** Definición de un escritorio. `filtro` (regex en texto) separa a G1/G2, que comparten el agente `guardian`. */
export interface DefEscritorio {
  id: string;
  agente: AgenteClave;
  filtro?: string;
  nombre: string; // nombre de reserva (si el catálogo aún no cargó); el real viene de sgc.agentes
  rol: string; // clave i18n (texto en español)
  color: number; // camisa / aro / mug
  piel: number;
  pelo: number;
  x: number;
  z: number;
}

/** Ámbito de una oficina: sistema = la de Tecnología (8 agentes), flota / inventario = las de Raykler. */
export type AmbitoOficina = 'sistema' | 'flota' | 'inventario';

const ESCRITORIOS_SISTEMA: readonly DefEscritorio[] = [
  { id: 'ingeniero', agente: 'ingeniero', nombre: 'Ingeniero', rol: 'Escribe el código', color: 0x4da3ff, piel: 0xe0ac8a, pelo: 0x2b1d14, x: -8.4, z: -2.2 },
  { id: 'g1', agente: 'guardian', filtro: '\\bG1\\b', nombre: 'Guardián G1', rol: 'Revisa seguridad y reglas', color: 0x3ecf8e, piel: 0x8d5a3c, pelo: 0x111111, x: -4.2, z: -2.2 },
  { id: 'g2', agente: 'guardian', filtro: '\\bG2\\b', nombre: 'Guardián G2', rol: 'Revisa calidad y regresión', color: 0x2dd4bf, piel: 0xf1c9a5, pelo: 0x6b4a2a, x: 0, z: -2.2 },
  { id: 'vigia', agente: 'vigia', nombre: 'Vigía', rol: 'Errores y caídas', color: 0xfbbf24, piel: 0xc68642, pelo: 0x1b1b1b, x: 4.2, z: -2.2 },
  { id: 'escriba', agente: 'escriba', nombre: 'Escriba', rol: 'Propone código por PR', color: 0xf472b6, piel: 0xd9a47c, pelo: 0x3a2a1e, x: 8.4, z: -2.2 },
  { id: 'capataz', agente: 'capataz', nombre: 'Capataz', rol: 'Cobertura de obra', color: 0xfb923c, piel: 0xb98660, pelo: 0x222222, x: -2.2, z: 2.9 },
  { id: 'soporte', agente: 'soporte', nombre: 'Soporte', rol: 'Reportes de usuarios', color: 0x60a5fa, piel: 0xf0c3a0, pelo: 0x5a3a22, x: 1.2, z: 2.9 },
  { id: 'auditor', agente: 'auditor', nombre: 'Auditor', rol: 'Consistencia de datos', color: 0xa3e635, piel: 0xe5b48f, pelo: 0x808080, x: 4.6, z: 2.9 },
  { id: 'cronista', agente: 'cronista', nombre: 'Cronista', rol: 'Informe diario', color: 0xc084fc, piel: 0xe8b890, pelo: 0x7a2e2e, x: 8.0, z: 2.9 },
] as const;

// ED F9 — escritorios de las oficinas por ámbito (mismos colores/skins del tema; fila trasera centrada).
const RESUMEN_RAYKLER: DefEscritorio = { id: 'resumen_raykler', agente: 'resumen_raykler', nombre: 'Resumen de Raykler', rol: 'Informe diario 7:00 a.m.', color: 0xc084fc, piel: 0xe8b890, pelo: 0x7a2e2e, x: 4.2, z: -2.2 };
const ESCRITORIOS_FLOTA: readonly DefEscritorio[] = [
  { id: 'vigia_flota', agente: 'vigia_flota', nombre: 'Vigía de Flota', rol: 'Mantenimiento, documentos y señal', color: 0xfbbf24, piel: 0xc68642, pelo: 0x1b1b1b, x: -4.2, z: -2.2 },
  { id: 'auditor_combustible', agente: 'auditor_combustible', nombre: 'Auditor de Combustible', rol: 'Echadas anormales y duplicadas', color: 0xa3e635, piel: 0xe5b48f, pelo: 0x808080, x: 0, z: -2.2 },
  RESUMEN_RAYKLER,
] as const;
const ESCRITORIOS_INVENTARIO: readonly DefEscritorio[] = [
  { id: 'vigia_almacen', agente: 'vigia_almacen', nombre: 'Vigía de Almacén', rol: 'Stock, solicitudes y conduces', color: 0xfb923c, piel: 0xb98660, pelo: 0x222222, x: -4.2, z: -2.2 },
  { id: 'conciliador_odoo', agente: 'conciliador_odoo', nombre: 'Conciliador de Odoo', rol: 'Discrepancias con Odoo', color: 0x60a5fa, piel: 0xf0c3a0, pelo: 0x5a3a22, x: 0, z: -2.2 },
  RESUMEN_RAYKLER,
] as const;

export const ESCRITORIOS_POR_AMBITO: Record<AmbitoOficina, readonly DefEscritorio[]> = {
  sistema: ESCRITORIOS_SISTEMA,
  flota: ESCRITORIOS_FLOTA,
  inventario: ESCRITORIOS_INVENTARIO,
};

/** Compatibilidad: la oficina de Tecnología (sin cambio de comportamiento). */
export const ESCRITORIOS: readonly DefEscritorio[] = ESCRITORIOS_SISTEMA;

/** «Tu mesa»: lo que espera la decisión de Xaviel (zona roja). */
export const MESA = { x: -6.4, z: 3.6, giro: 0.4, madera: 0x4a2020, baliza: 0xff3b3b, balizaApagada: 0x7a1c1c, luz: 0xff4b4b } as const;

export const SALA = { w: 24, d: 15, h: 5.2 } as const;

/** Colores visibles de cada estado (aro, punto de la etiqueta, chips del panel). */
export const COLOR_ESTADO: Record<EstadoEscritorio, number> = {
  reposo: 0x4ade80,
  trabajando: 0xfbbf24,
  esperando: 0x60a5fa,
  bloqueado: 0xf87171,
  pausado: 0x94a3b8,
};

/** Claves i18n (texto en español) de cada estado. */
export const ETIQUETA_ESTADO: Record<EstadoEscritorio, string> = {
  reposo: 'En reposo',
  trabajando: 'Trabajando',
  esperando: 'Esperando',
  bloqueado: 'Necesita humano',
  pausado: 'Pausado',
};

export const hexCss = (n: number): string => '#' + n.toString(16).padStart(6, '0');

export const TEMA = {
  fondo: { dia: 0x0d131b, noche: 0x070b11 },
  niebla: { cerca: 26, lejos: 55 },
  camara: { fov: 42, pos: [1.5, 8.8, 16.2] as const, objetivo: [0, 1.4, -0.5] as const, minDist: 5, maxDist: 28, polarMax: Math.PI * 0.47, polarMin: 0.35, azimut: 0.9 },
  piso: { base: '#6f5238', tablones: ['#8a6a4b', '#94734f', '#7f6045', '#9a7a56', '#876847'] },
  losa: 0x1c2530,
  pared: 0xd9dde3,
  friso: 0x2a3f55,
  zocalo: 0xf2f4f7,
  marcoVentana: 0xf5f6f8,
  ventanas: [-4.2, 0.2, 4.6],
  cielo: { dia: ['#6fb4ff', '#dff0ff'], noche: ['#0a1230', '#27406b'] },
  alfombra: { base: 0x2f4560, borde: 0xd8b36a },
  mueble: { madera: 0xb48a5e, oscuro: 0x232b34, blanco: 0xf1f3f6, silla: 0x252c36 },
  plantas: [
    [-10.4, -6.4, 1.5],
    [10.6, -6.5, 1.4],
    [-10.3, 6.4, 1.2],
    [10.5, 6.2, 1.2],
    [-11.0, 0.5, 0.9],
  ] as const,
  libros: [0x4da3ff, 0xf87171, 0xfbbf24, 0x3ecf8e, 0xc084fc],
  pizarra: { y: 3.1, ancho: 9.0, alto: 2.81, marco: 0x10161d, fondo: '#0b1219', barra: '#16212d', tarjeta: '#121c27', tinta: '#e8eef5', tenue: '#7e93a8', tinta2: '#9fb3c8', ticker: '#d6e2ee', acento: '#4da3ff', colReportes: '#f87171', colDev: '#fbbf24', colProd: '#4ade80' },
  luces: {
    dia: { sol: 2.6, solColor: 0xfff0d6, hemi: 0.55, relleno: 0.5, entorno: 0.35, exposicion: 1.0, puntual: 4, bloom: 0.45 },
    noche: { sol: 0.25, solColor: 0x8fa8ff, hemi: 0.18, relleno: 0.1, entorno: 0.12, exposicion: 1.15, puntual: 9, bloom: 0.85 },
    hemiCielo: 0xcfe3ff,
    hemiSuelo: 0x3a3228,
    solPos: [-14, 10, 4] as const,
    rellenoColor: 0x9cc0ff,
    puntualColor: 0xffe9c0,
  },
  puestoPizarra: [
    [-1.5, -5.4],
    [0, -5.4],
    [1.5, -5.4],
    [3, -5.4],
  ] as const,
  /** Presets de calidad (auto-baja si los fps no llegan). `escala` = tope del pixel ratio. */
  calidad: {
    alta: { sombras: true, mapa: 2048, bloom: true, escala: 2 },
    media: { sombras: true, mapa: 1024, bloom: false, escala: 1.25 },
    baja: { sombras: false, mapa: 512, bloom: false, escala: 1 },
  },
  particulas: { cantidad: 140, color: 0xfff1c9, tamano: 0.045 },
} as const;

export type NivelCalidad = keyof typeof TEMA.calidad;
