/**
 * CL2/CL5 — Registro ÚNICO del movimiento de la web (fuente del catálogo
 * `admin/animaciones` y de `sgc.movimiento_catalogo`). Cada `celebrar()`,
 * `momento()` y cada directiva usan un id de aquí (via `MOTION_IDS`), para que no
 * exista animación "suelta". La prueba unitaria (`catalogo-movimiento.spec.ts`)
 * verifica que todo id usado está registrado y que todo id registrado se usa.
 *
 * Niveles (docs/MOVIMIENTO.md): grande (overlay ≤1.6s) · mediano (~0.8s sin velo) ·
 * base (micro-movimiento de pantalla: listas, KPIs, pestañas, estado…).
 */
export type MovimientoNivel = 'grande' | 'mediano' | 'base';
export type MovimientoSistema = 'web' | 'app';

export interface MovimientoEntry {
  id: string;
  nombre: string;
  nivel: MovimientoNivel;
  sistema: MovimientoSistema;
  /** Dónde sale (texto corto para el catálogo). */
  donde: string;
  /** Pantallas/áreas donde aplica. */
  pantallas: string[];
  duracionMs: number;
  curva: string;
  /** Qué hace con "reducidas" / prefers-reduced-motion. */
  reducido: string;
  desdeVersion: string;
  /** Clave de vista previa en el catálogo (CL5). */
  previewKey: string;
  estado: 'en_uso' | 'pendiente';
}

/** Ids canónicos — ÚNICA forma de referenciar una animación en el código. */
export const MOTION_IDS = {
  // Grandes (overlay) — CJ2/CJ3/CM2
  celebracionConduce: 'celebracion-conduce',
  celebracionRuta: 'celebracion-ruta',
  loginReveal: 'login-reveal',
  // Medianos (0.8s, sin velo) — CL2/CL5
  momentoEntrada: 'momento-entrada',
  momentoSalida: 'momento-salida',
  momentoAprobado: 'momento-aprobado',
  momentoFirma: 'momento-firma',
  momentoCombustible: 'momento-combustible',
  momentoChecklist: 'momento-checklist',
  momentoMantenimiento: 'momento-mantenimiento',
  momentoMensaje: 'momento-mensaje',
  momentoDocumento: 'momento-documento',
  momentoUso: 'momento-uso',
  // Base (micro-movimiento de pantalla)
  baseStagger: 'base-stagger',
  baseCountUp: 'base-count-up',
  baseEstadoPulse: 'base-estado-pulse',
  // DB1 — «Hoy, en vivo» (Inicio): feed que entra deslizándose + flota que se
  // desliza entre posiciones (tablero-vivo.scss; solo transform/opacity).
  tableroVivoFeed: 'tablero-vivo-feed',
  tableroVivoFlota: 'tablero-vivo-flota',
  // DF5-B — Pulso de obras (Ronda DF, F6b): anillo que respira en naranja
  // mientras falta el parte del día (solo box-shadow, sin transform de layout).
  pulsoObraPendiente: 'pulso-obra-pendiente',
  // EM6 — entrada/salida de lo que aparece y desaparece (animate.enter / animate.leave).
  entraModal: 'entra-modal',
  entraMenu: 'entra-menu',
  entraToast: 'entra-toast',
  entraPanel: 'entra-panel',
  entraBloque: 'entra-bloque',
  entraLista: 'entra-lista',
  // EC5 — animación junto al saludo del Dashboard (grúa, 72 px) y al título de cada pantalla (variante del módulo, 40 px).
  cabeceraAnimada: 'cabecera-animada',
} as const;

export type MotionId = (typeof MOTION_IDS)[keyof typeof MOTION_IDS];

const V = '1.163.0';

export const CATALOGO_MOVIMIENTO: MovimientoEntry[] = [
  {
    id: MOTION_IDS.entraModal, nombre: 'Ventana (modal)', nivel: 'base', sistema: 'web',
    donde: 'Diálogos, formularios en ventana, confirmaciones', pantallas: ['shared/form-drawer', 'shared/confirm-dialog'],
    duracionMs: 220, curva: 'var(--ease-salida)', reducido: 'Solo fundido (opacidad)', desdeVersion: '1.249.0',
    previewKey: 'entraModal', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.entraMenu, nombre: 'Menú / selector', nivel: 'base', sistema: 'web',
    donde: 'Menús desplegables y selectores', pantallas: ['shared/menus'],
    duracionMs: 150, curva: 'var(--ease-salida)', reducido: 'Solo fundido (opacidad)', desdeVersion: '1.249.0',
    previewKey: 'entraMenu', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.entraToast, nombre: 'Aviso (toast)', nivel: 'base', sistema: 'web',
    donde: 'Avisos flotantes', pantallas: ['shared/toast'],
    duracionMs: 220, curva: 'var(--ease-salida)', reducido: 'Solo fundido (opacidad)', desdeVersion: '1.249.0',
    previewKey: 'entraToast', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.entraPanel, nombre: 'Panel lateral', nivel: 'base', sistema: 'web',
    donde: 'Paneles y hojas laterales', pantallas: ['shared/form-drawer'],
    duracionMs: 240, curva: 'var(--ease-salida)', reducido: 'Solo fundido (opacidad)', desdeVersion: '1.249.0',
    previewKey: 'entraPanel', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.entraBloque, nombre: 'Bloque que aparece', nivel: 'base', sistema: 'web',
    donde: 'Bloques que se muestran u ocultan por acción del usuario', pantallas: ['global'],
    duracionMs: 180, curva: 'var(--ease-salida)', reducido: 'Solo fundido (opacidad)', desdeVersion: '1.249.0',
    previewKey: 'entraBloque', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.entraLista, nombre: 'Lista escalonada', nivel: 'base', sistema: 'web',
    donde: 'Filas y tarjetas que cargan', pantallas: ['global'],
    duracionMs: 180, curva: 'var(--ease-salida)', reducido: 'Solo fundido (opacidad)', desdeVersion: '1.249.0',
    previewKey: 'entraLista', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.celebracionConduce, nombre: 'Conduce creado', nivel: 'grande', sistema: 'web',
    donde: 'Al emitir un conduce (normal o externo)', pantallas: ['inventario/conduce', 'inventario/conduce-externo-form'],
    duracionMs: 1600, curva: 'var(--ease-out)', reducido: 'Solo el check + el texto', desdeVersion: '1.159.0',
    previewKey: 'celebracion-conduce', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.celebracionRuta, nombre: 'Ruta creada', nivel: 'grande', sistema: 'web',
    donde: 'Al crear una ruta', pantallas: ['flota/rutas'],
    duracionMs: 1600, curva: 'var(--ease-out)', reducido: 'Solo el check + el texto', desdeVersion: '1.159.0',
    previewKey: 'celebracion-ruta', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.loginReveal, nombre: 'Logo al entrar', nivel: 'grande', sistema: 'web',
    donde: 'Después de iniciar sesión (variante A · Trazo)', pantallas: ['auth'],
    duracionMs: 1800, curva: 'cubic-bezier(.65,0,.35,1)', reducido: 'Logo estático + fundido 200ms',
    desdeVersion: '1.168.0', previewKey: 'login-reveal', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoEntrada, nombre: 'Entrada registrada', nivel: 'grande', sistema: 'web',
    donde: 'Caja que entra al almacén', pantallas: ['inventario/entradas', 'inventario/confirmaciones'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-entrada', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoSalida, nombre: 'Salida / despacho', nivel: 'grande', sistema: 'web',
    donde: 'Caja que sale', pantallas: ['inventario/salidas', 'bitacora/entregas'],
    duracionMs: 1800, curva: 'var(--ease-in)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-salida', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoAprobado, nombre: 'Aprobación', nivel: 'grande', sistema: 'web',
    donde: 'Sello APROBADA', pantallas: ['compras/ordenes', 'inventario/requisiciones', 'rrhh/ausencias', 'legal/aprobaciones'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-aprobado', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoFirma, nombre: 'Firma', nivel: 'grande', sistema: 'web',
    donde: 'Trazo de firma', pantallas: ['legal/contratos', 'legal/firmas-pendientes', 'documentos/generar'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-firma', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoCombustible, nombre: 'Combustible', nivel: 'grande', sistema: 'web',
    donde: 'Gota que se llena', pantallas: ['flota/combustible', 'flota/combustible-log'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-combustible', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoChecklist, nombre: 'Checklist / inspección', nivel: 'grande', sistema: 'web',
    donde: 'Puntos tachados en cascada', pantallas: ['flota/checklists', 'inventario/conteos'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-checklist', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoMantenimiento, nombre: 'Mantenimiento cerrado', nivel: 'grande', sistema: 'web',
    donde: 'La llave gira', pantallas: ['flota/mantenimientos'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-mantenimiento', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoMensaje, nombre: 'Mensaje / nota enviada', nivel: 'grande', sistema: 'web',
    donde: 'Avión de papel', pantallas: ['mensajes', 'notas'],
    duracionMs: 1800, curva: 'var(--ease-in)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-mensaje', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoDocumento, nombre: 'Documento generado', nivel: 'grande', sistema: 'web',
    donde: 'Hoja impresa', pantallas: ['documentos/generar', 'documentos/plantillas'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: V,
    previewKey: 'momento-documento', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.momentoUso, nombre: 'Vehículo tomado', nivel: 'grande', sistema: 'web',
    donde: 'Llave que gira (escena CN5)', pantallas: ['flota/responsabilidad'],
    duracionMs: 1800, curva: 'var(--ease-out)', reducido: 'Velo + check + texto', desdeVersion: '1.179.0',
    previewKey: 'momento-uso', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.baseStagger, nombre: 'Lista escalonada', nivel: 'base', sistema: 'web',
    donde: 'Filas/tarjetas entran 30ms escalonadas (máx. 8, 1.ª carga)', pantallas: ['listas y tablas'],
    duracionMs: 220, curva: 'var(--ease-out)', reducido: 'Aparecen sin desplazamiento', desdeVersion: V,
    previewKey: 'base-stagger', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.baseCountUp, nombre: 'KPI que cuenta', nivel: 'base', sistema: 'web',
    donde: 'Los números suben hasta su valor (600ms)', pantallas: ['dashboards y KPIs'],
    duracionMs: 600, curva: 'var(--ease-out)', reducido: 'Muestra el número final directo', desdeVersion: V,
    previewKey: 'base-count-up', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.baseEstadoPulse, nombre: 'Chip de estado con pulso', nivel: 'base', sistema: 'web',
    donde: 'El chip late corto al cambiar de estado', pantallas: ['tablas, tarjetas, fichas'],
    duracionMs: 320, curva: 'var(--ease-out)', reducido: 'Cambia de color sin latido', desdeVersion: V,
    previewKey: 'base-estado-pulse', estado: 'en_uso',
  },
  // DB1 — «Hoy, en vivo» (tablero del Inicio, nivel mediano de la tabla CJ4).
  {
    id: MOTION_IDS.tableroVivoFeed, nombre: 'Evento del tablero en vivo', nivel: 'mediano', sistema: 'web',
    donde: 'Cada evento nuevo del feed «Hoy, en vivo» entra deslizándose desde arriba', pantallas: ['dashboard'],
    duracionMs: 500, curva: 'var(--ease-out)', reducido: 'El evento aparece sin deslizarse', desdeVersion: '1.205.0',
    previewKey: 'tablero-vivo-feed', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.tableroVivoFlota, nombre: 'Flota que se desliza en el mapa', nivel: 'mediano', sistema: 'web',
    donde: 'Los vehículos del mapa esquemático se deslizan a su nueva posición al llegar un reporte GPS', pantallas: ['dashboard'],
    duracionMs: 1200, curva: 'var(--ease-out)', reducido: 'El punto salta a la posición nueva sin animar', desdeVersion: '1.205.0',
    previewKey: 'tablero-vivo-flota', estado: 'en_uso',
  },
  {
    id: MOTION_IDS.pulsoObraPendiente, nombre: 'Pulso de obra pendiente', nivel: 'base', sistema: 'web',
    donde: 'Anillo que respira en naranja mientras la obra no tiene parte del día; se apaga al llegar',
    pantallas: ['dashboard'],
    duracionMs: 1800, curva: 'ease-in-out', reducido: 'El anillo queda estático (naranja o verde, sin latido)', desdeVersion: '1.207.0',
    previewKey: 'pulso-obra-pendiente', estado: 'en_uso',
  },
  // EC5 — cabecera animada (nivel base: micro-movimiento de pantalla, nunca más de uno a la vez).
  {
    id: MOTION_IDS.cabeceraAnimada, nombre: 'Animación de cabecera', nivel: 'base', sistema: 'web',
    donde: 'Grúa junto a «Bienvenido» en el Dashboard (72 px) y la variante de cada módulo junto al título de la pantalla (40 px)',
    pantallas: ['dashboard', 'todas las pantallas de módulo'],
    duracionMs: 6000, curva: 'ease-in-out', reducido: 'Queda quieta (imagen fija); también quieta con la pestaña oculta o fuera de pantalla',
    desdeVersion: '1.235.0', previewKey: 'cabecera-animada', estado: 'en_uso',
  },
];
