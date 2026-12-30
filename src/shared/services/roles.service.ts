import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** AG12 — nivel de permiso por submódulo. */
export type NivelPermiso = 'ver' | 'operar';
/** Mapa "modulo.submodulo" → nivel. */
export type PermisosMap = Record<string, NivelPermiso>;

export interface Rol {
  id: number;
  codigo: string;
  nombre: string;
  modulos: string[];
  // AG12 — permisos granulares por submódulo (aditivo; null/{} = solo módulos).
  permisos?: PermisosMap | null;
  descripcion?: string;
  // AO6 — el rol comparte ubicación por defecto (choferes/transportistas).
  comparte_ubicacion?: boolean;
}

export interface RolUpdatePayload {
  nombre: string;
  modulos: string[];
  permisos?: PermisosMap;
  descripcion?: string;
  comparte_ubicacion?: boolean;
}

export interface RolCreatePayload {
  nombre: string;
  modulos: string[];
  permisos?: PermisosMap;
  descripcion?: string;
  comparte_ubicacion?: boolean;
}

/**
 * AN4 — accesos efectivos (unión de roles). `submodulos` solo lista los grants
 * granulares EXPLÍCITOS más allá de los módulos completos.
 */
export interface AccesosEfectivos {
  modulos: string[];
  submodulos: PermisosMap;
}

/** AN4 — usuarios con 2+ roles (candidatos a limpieza de la auditoría). */
export interface UsuarioMultiRol {
  usuario_id: string;
  nombre: string;
  email: string;
  n_roles: number;
  roles: { id: number; codigo: string; nombre: string }[];
  modulos: string[];
}

/**
 * Módulos de permiso. `desc` explica QUÉ desbloquea cada módulo para que el
 * admin sepa exactamente qué acceso concede al marcarlo. `sensible` resalta los
 * módulos de acceso amplio/administrativo que conviene asignar con cuidado.
 */
export interface ModuloInfo {
  key: string;
  label: string;
  desc: string;
  sensible?: boolean;
}

export const MODULOS_DISPONIBLES: ModuloInfo[] = [
  { key: 'inventario', label: 'Inventario', desc: 'Almacenes, artículos, entradas/salidas, conduces, conteos y requisiciones. Ver y mover stock.' },
  { key: 'compras', label: 'Compras', desc: 'Solicitudes y órdenes de compra a proveedores; aprobar y recibir compras.' },
  { key: 'rrhh', label: 'RRHH', desc: 'Personas y administración de la empresa: empleados, contratos, organigrama, asistencia, ausencias/vacaciones, nómina, gastos, trámites y proveedores administrativos.' },
  { key: 'proyectos', label: 'Proyectos', desc: 'Obras y proyectos, partidas planeadas, avance, pagado vs trabajado y ranking de encargados.' },
  { key: 'flota', label: 'Flota', desc: 'Vehículos, conductores, uso de vehículo, inspección vehículo, combustible, mantenimientos, rutas y avisos de flota.' },
  { key: 'transporte', label: 'Transporte (chofer)', desc: 'Funciones de logística del chofer: rutas por tipo (material/personal/traslado), conduces recibidos y compras/recepciones de ferretería que Almacén confirma. Alcance limitado, sin el módulo Inventario completo.' },
  { key: 'bitacora', label: 'Bitácora', desc: 'Bitácora del día de obra, visitas e incidentes: crear y consultar bitácoras.' },
  { key: 'documentos', label: 'Documentos', desc: 'Rellenar y descargar documentos a partir de plantillas.' },
  { key: 'plantillas', label: 'Plantillas (crear/editar)', desc: 'Crear y editar las plantillas de documentos, no solo usarlas.' },
  { key: 'legal', label: 'Legal', desc: 'Expedientes legales, contratos y aprobaciones (rol jurídico).' },
  { key: 'tareas', label: 'Tareas (asignar)', desc: 'Asignar y dar seguimiento a tareas de otros. Todo usuario ya tiene "Mis tareas" sin este módulo.' },
  { key: 'obra', label: 'Producción de Obra', desc: 'Gestión de producción en obra: plan del día y charla de seguridad, no conformidades e incidentes, checklists de calidad, subcontratistas y cubicaciones, avance real e informe semanal. Rol gerente de producción / capataz.' },
  { key: 'ingenieria', label: 'Ingeniería', desc: 'AT6 — Herramientas del ingeniero de obra: Solicitud de movimiento (logística ingeniero→transporte). Espejo del módulo Ingeniería de la app. Los referentes ven y gestionan todas las solicitudes.' },
  { key: 'tecnologia', label: 'Tecnología', desc: 'Activos de TI: inventario tecnológico (equipos, tipos, ubicación, fotos), guía de herramientas, homologación, matriz puesto × herramienta y compras tecnológicas. La consola de plataforma "Developer" (versiones, QA, monitoreo, errores) es aparte y depende del rol Tecnología.' },
  { key: 'incentivos', label: 'Incentivos (choferes)', desc: 'AT1 — Informe semanal de desempeño por chofer con puntaje y badge de cumplimiento, aprobar/declinar el incentivo con historial y export para nómina. Lo gestionan Logística y Transportación, Gerencia y Administración. (El chofer ve solo su propio rendimiento, sin este módulo.)' },
  { key: 'direccion', label: 'Gerencia (vista ejecutiva)', desc: 'Vista ejecutiva: KPIs y dashboards consolidados de gerencia. (Clave interna: direccion.)', sensible: true },
  { key: 'plataforma', label: 'Plataforma (app)', desc: 'Personalización de la app: orden y tamaño de los módulos del launcher. Permiso delegable, no requiere ser administrador.' },
  { key: 'sistema', label: 'Sistema', desc: 'DH3 — Pantallas informativas visibles a todo usuario por defecto (historial de versiones, guía de herramientas). Aquí se puede OCULTAR alguna a un rol específico; no es necesario marcarlo para que el rol las vea.' },
  { key: 'alquiler', label: 'Alquiler de maquinaria', desc: 'EM10 — Contratos de máquinas alquiladas a clientes, reportes diarios de horas con foto del talonario, aprobación y estado de cuenta (horas × tarifa). Las personas externas del cliente usan solo este módulo.' },
  { key: 'reuniones', label: 'Reuniones', desc: 'CP8 — Programar reuniones, agenda, notas, acuerdos → tareas y actas. Por defecto: gerencia/dirección, ingenieros, logística, legal y RRHH.' },
  { key: 'admin', label: 'Administración', desc: 'Usuarios, roles y permisos, versiones de la app, auditoría y reportes. Acceso máximo — asignar con cuidado.', sensible: true },
];

/**
 * AG12 — catálogo de submódulos por módulo, para la matriz de permisos granulares.
 * `enforced` marca los que ya se gatean end-to-end por submódulo (menú + ruta + RLS).
 * El resto se guarda y quedará gateado a medida que se extienda el modelo; el
 * checkbox del módulo padre sigue dando 'operar' sobre todos sus submódulos.
 */
export interface SubmoduloInfo {
  key: string;
  label: string;
  enforced?: boolean;
  /** AS4 — descripción en lenguaje humano de una línea (qué desbloquea el submódulo). */
  descripcion?: string;
}
export const SUBMODULOS: Record<string, SubmoduloInfo[]> = {
  // AW5 — Bitácora. `ver_todas` es una CAPACIDAD de supervisión (no una pantalla):
  // concede ver las bitácoras de TODOS los ingenieros (no solo las propias).
  // Gateado end-to-end (RLS + RPC). Lista de roles EDITABLE desde aquí sin deploy.
  bitacora: [
    { key: 'bitacora.ver_todas', label: 'Ver todas las bitácoras (supervisión)', enforced: true,
      descripcion: 'Ver las bitácoras de todos los ingenieros, no solo las propias (supervisión).' },
  ],
  // DB4 — Pagos semanales con descargo (montos = dato sensible; los RPC re-validan
  // con gates propios por obra además de este submódulo de pantalla).
  ingenieria: [
    { key: 'ingenieria.pagos', label: 'Pagos de la semana (descargos)', enforced: true,
      descripcion: 'Armar la semana de pagos del personal de obra, capturar firmas de descargo y enviar el reporte a Legal/Gerencia.' },
  ],
  // AN2 — Inventario, Flota y Compras: submódulos gateados end-to-end
  // (menú + ruta + RLS). Ver = leer; Operar = crear/editar/eliminar.
  compras: [
    { key: 'compras.proveedores', label: 'Proveedores', enforced: true,
      descripcion: 'Catálogo de proveedores: crear, editar y consultar.' },
    { key: 'compras.ordenes', label: 'Órdenes de compra', enforced: true,
      descripcion: 'Órdenes de compra a proveedores: emitir, aprobar y recibir.' },
    { key: 'compras.solicitudes', label: 'Solicitudes de compra', enforced: true,
      descripcion: 'Pedir materiales o servicios y darles seguimiento hasta la orden.' },
  ],
  inventario: [
    { key: 'inventario.entradas', label: 'Entradas', enforced: true,
      descripcion: 'Recibir mercancía y registrar entradas al almacén.' },
    { key: 'inventario.salidas', label: 'Salidas / Conduces', enforced: true,
      descripcion: 'Despachar material y crear conduces de transporte de sus almacenes.' },
    { key: 'inventario.articulos', label: 'Artículos', enforced: true,
      descripcion: 'Catálogo de artículos: alta, edición, precios y consulta.' },
    { key: 'inventario.conteos', label: 'Conteos', enforced: true,
      descripcion: 'Conteos físicos y ajustes de inventario.' },
  ],
  flota: [
    { key: 'flota.vehiculos', label: 'Vehículos', enforced: true,
      descripcion: 'Ficha de cada vehículo: datos, documentos, estado y galería.' },
    // Conductores: RLS por submódulo; las PANTALLAS de gestión siguen restringidas
    // a roles de flota elevados (no se relajan en esta tanda).
    { key: 'flota.conductores', label: 'Conductores', enforced: true,
      descripcion: 'Conductores, licencias y su vínculo con vehículos.' },
    { key: 'flota.combustible', label: 'Combustible', enforced: true,
      descripcion: 'Registrar echadas y controlar el consumo por vehículo.' },
    { key: 'flota.mantenimientos', label: 'Mantenimientos', enforced: true,
      descripcion: 'Programar y registrar mantenimientos y reparaciones.' },
    { key: 'flota.rutas', label: 'Rutas / Seguimiento', enforced: true,
      descripcion: 'Rutas de transporte y seguimiento GPS en tiempo real.' },
  ],
  // DH11 — gateados end-to-end (ruta con submoduloGuard + RLS vía
  // puede_ver_submodulo/puede_operar_submodulo, ver sql/2026-11-03-dh11-rrhh-submodulos.sql).
  rrhh: [
    { key: 'rrhh.empleados', label: 'Empleados', enforced: true,
      descripcion: 'Expediente del personal: datos y documentos del empleado.' },
    { key: 'rrhh.asistencia', label: 'Asistencia', enforced: true,
      descripcion: 'Marcaje y control de asistencia diaria.' },
    { key: 'rrhh.ausencias', label: 'Ausencias / Vacaciones', enforced: true,
      descripcion: 'Solicitar y aprobar permisos, ausencias y vacaciones.' },
    // EJ6 — bandeja de pólizas del personal de obra (altas/bajas). Quien tiene el módulo RRHH la recibe; el rol Legal se la da explícito.
    { key: 'rrhh.aseguramiento', label: 'Aseguramiento (pólizas)', enforced: true,
      descripcion: 'Bandeja de altas y bajas de póliza del personal de obra: datos de aseguramiento, cédula y contrato firmado, marcar asegurado y pedir lo que falta. No abre todo Personal de obra.' },
    { key: 'rrhh.organigrama', label: 'Organigrama', enforced: true,
      descripcion: 'Estructura de la empresa: jefes, cargos y a quién reporta cada quien.' },
    // DN-28 — sensibles: gateados con sgc.puede_rrhh_sensible (SIN bypass de
    // admin ni de módulo padre) + auditoría de cada lectura, no con el patrón
    // estándar nivel_submodulo. "enforced" sigue aplicando al menú/ruta.
    { key: 'rrhh.contratos', label: 'Contratos y documentos', enforced: true,
      descripcion: 'Contratos de trabajo y documentos del empleado, con vencimientos (sensible: solo RRHH/Gerencia).' },
    { key: 'rrhh.ingreso', label: 'Ingreso de empleados', enforced: true,
      descripcion: 'Checklist de nuevo empleado: qué entregó, sus cuentas y equipo, y los ingresos en curso.' },
    { key: 'rrhh.onboarding', label: 'Reclutamiento (onboarding)', enforced: true,
      descripcion: 'Vacantes, candidatos y el pipeline de ingreso/salida de personal.' },
    { key: 'rrhh.nomina', label: 'Nómina y pagos', enforced: true,
      descripcion: 'Cálculo asistido de nómina (TSS/AFP/SFS/ISR) y exportación — NO mueve dinero. Sensible: solo RRHH/Gerencia.' },
    { key: 'rrhh.evaluaciones', label: 'Evaluaciones', enforced: true,
      descripcion: 'Evaluaciones de desempeño del personal. Sensible: solo RRHH/Gerencia.' },
    { key: 'rrhh.capacitacion', label: 'Capacitación', enforced: true,
      descripcion: 'Cursos, certificaciones y sus vencimientos (ej. seguridad en obra).' },
    { key: 'rrhh.disciplina', label: 'Disciplina', enforced: true,
      descripcion: 'Amonestaciones y medidas disciplinarias. Sensible: solo RRHH.' },
    { key: 'rrhh.beneficios', label: 'Beneficios', enforced: true,
      descripcion: 'Seguros, bonos y préstamos al empleado. Sensible: solo RRHH/Gerencia.' },
    { key: 'rrhh.dotacion', label: 'Dotación', enforced: true,
      descripcion: 'EPP y uniformes entregados al empleado (enlaza con Inventario).' },
    { key: 'rrhh.comunicados', label: 'Comunicados', enforced: true,
      descripcion: 'Anuncios internos y cumpleaños del equipo.' },
    { key: 'rrhh.tablero', label: 'Tablero de RRHH', enforced: true,
      descripcion: 'Rotación, ausentismo y costo de personal.' },
    // ── Administración de la empresa (DN-29) ──
    { key: 'rrhh.gastos', label: 'Gastos y caja chica', enforced: true,
      descripcion: 'Gastos directos y caja chica (misma fuente que Compras › Gastos, sin duplicar).' },
    { key: 'rrhh.tramites', label: 'Trámites y cumplimiento', enforced: true,
      descripcion: 'Permisos, licencias, seguros e impuestos de la empresa, con vencimientos.' },
    { key: 'rrhh.proveedores', label: 'Proveedores (administrativos)', enforced: true,
      descripcion: 'Directorio y contratos de proveedores administrativos (internet, limpieza, seguros) — distinto de Compras › Proveedores.' },
    { key: 'rrhh.activos', label: 'Activos y oficina', enforced: true,
      descripcion: 'Mobiliario, suministros y mantenimiento del local — distinto del inventario tecnológico.' },
    { key: 'rrhh.reportes', label: 'Reportes', enforced: true,
      descripcion: 'Reportes de RRHH y administración.' },
  ],
  // AR1 — gateados end-to-end (menú + ruta + RLS por obra).
  proyectos: [
    { key: 'proyectos.obras', label: 'Obras', enforced: true,
      descripcion: 'Obras y proyectos: ficha, partidas planeadas y avance.' },
    { key: 'proyectos.cronograma', label: 'Cronograma', enforced: true,
      descripcion: 'Cronograma de obra (Gantt) y seguimiento de tareas.' },
    { key: 'proyectos.ranking', label: 'Ranking de encargados', enforced: true,
      descripcion: 'KPI comparativo del desempeño de los encargados de obra.' },
    { key: 'proyectos.personal', label: 'Personal de obra', enforced: true,
      descripcion: 'Registro de personal por obra, carnets con QR y fotos.' },
    // ED — veto de personal. 'operar' = vetar y levantar vetos (se otorga rol por rol: el módulo
    // completo NO lo implica en el servidor); 'ver' = leer la alerta y el motivo.
    { key: 'proyectos.vetos', label: 'Vetos de personal', enforced: true,
      descripcion: 'Vetar personal de obra (bloquea su registro en todas las obras) y levantar vetos. Ver: leer la alerta y el motivo.' },
  ],
  // AG16 — Gestión de Producción de Obra. `obra.no_conformidades` ya se gatea
  // end-to-end (menú + ruta + RLS); el resto se irá gateando por fase.
  obra: [
    // DH11 — los 5 ya se gatean end-to-end (ruta con submoduloGuard real + RLS vía
    // puede_ver_submodulo('obra.xxx') en sql/2026-08-06-ag16-fase*.sql); el chip
    // "Próximamente" era una mentira de UI, no reflejaba el código.
    { key: 'obra.plan_dia', label: 'Plan del día y charla de seguridad', enforced: true,
      descripcion: 'Plan diario de producción y charla de seguridad (toolbox talk).' },
    { key: 'obra.no_conformidades', label: 'No conformidades e incidentes', enforced: true,
      descripcion: 'Registrar no conformidades, incidentes y accidentes en obra.' },
    { key: 'obra.checklists', label: 'Checklists de calidad', enforced: true,
      descripcion: 'Listas de verificación de calidad en obra.' },
    { key: 'obra.subcontratistas', label: 'Subcontratistas y cubicaciones', enforced: true,
      descripcion: 'Subcontratos y cubicaciones de avance de subcontratistas.' },
    { key: 'obra.avance', label: 'Avance, costos y logística', enforced: true,
      descripcion: 'Avance real, curva S, costos y mano de obra de la producción.' },
    { key: 'obra.informes', label: 'Informe semanal', enforced: true,
      descripcion: 'Informe semanal de obra autocompilado.' },
  ],
  // DH3/DH11 — grupo «Sistema»: informativo, visible por defecto a TODO rol
  // (sembrado en 'ver' por sql/2026-11-03-dh3-sistema-submodulos.sql). Gateado
  // end-to-end (ruta propia fuera de /tecnologia + submoduloGuard, ver app.routes.ts).
  sistema: [
    { key: 'sistema.historial_versiones', label: 'Historial de versiones', enforced: true,
      descripcion: 'Qué cambió en cada versión de la web y la app.' },
    { key: 'sistema.guia_herramientas', label: 'Guía de herramientas', enforced: true,
      descripcion: 'Catálogo de herramientas/equipos homologados por puesto.' },
  ],
  // AJ4 — permiso delegable para personalizar el layout de la app (launcher).
  // Gateado server-side en set_module_order (is_admin OR puede_operar_submodulo).
  plataforma: [
    { key: 'plataforma.layout_app', label: 'Personalizar layout de la app', enforced: true,
      descripcion: 'Cambiar el orden y el tamaño de los módulos del launcher de la app.' },
  ],
  // CZ4 — "Tecnología de contenido" sin el módulo `tecnologia` completo (que
  // abre además la plataforma: Odoo-sync, monitoreo, APIs, QA, Issues, Dev
  // notes — ver sql/2026-07-28-bx1b/z26). Pensado para el rol Subadministrador.
  tecnologia: [
    { key: 'tecnologia.inventario', label: 'Inventario tecnológico', enforced: true,
      descripcion: 'Equipos de TI: alta, edición, historial y asignación a empleados.' },
    { key: 'tecnologia.compras', label: 'Compras tecnológicas', enforced: true,
      descripcion: 'Solicitar y aprobar compras de equipos, software o servicios de TI.' },
    { key: 'tecnologia.cotizaciones', label: 'Cotizaciones', enforced: true,
      descripcion: 'Biblioteca de cotizaciones: subir, vincular a compras y a equipos.' },
    // EA1 — directorio de proveedores de tecnología (contactos, trabajos, facturas). Tecnología opera;
    // el rol Compras lo recibe solo en «ver» (sql/2026-11-24-ea1-tec-proveedores.sql).
    { key: 'tecnologia.proveedores', label: 'Proveedores de tecnología', enforced: true,
      descripcion: 'Directorio de proveedores de TI: contactos, trabajos realizados, facturas y cotizaciones. «Ver» consulta; «Operar» crea y edita.' },
    // DA-06 — a propósito FUERA del helper AG12 (puede_ver/operar_submodulo):
    // ese helper da 'operar' a quien tenga el módulo tecnologia completo
    // (compat), y esto NUNCA debe heredarse así — ni el Subadministrador lo
    // recibe por defecto. Server: sgc.puede_ver_claves_equipos() (gate propio).
    { key: 'tecnologia.claves_equipos', label: 'Claves de equipos', enforced: true,
      descripcion: 'Ver/guardar la clave de acceso cifrada de un equipo (ej. laptop en stock con clave compartida). Sensible: nadie lo recibe por defecto, ni con el módulo Tecnología completo — se otorga a propósito.' },
    // DB2 — WhatsApp grupos (memoria/hallazgos): submódulo granular para que
    // Xaviel pueda dar acceso a esta pantalla SIN abrir el resto de Tecnología
    // (Odoo-sync, monitoreo, APIs, QA, Issues, Dev notes). Gateado end-to-end
    // (ruta + RLS) — ver sql/2026-11-05-db2-whatsapp-grupos.sql.
    { key: 'tecnologia.wa_grupos', label: 'WhatsApp — grupos (memoria/hallazgos)', enforced: true,
      descripcion: 'Gestión de los grupos de WhatsApp con memoria IA: modo por grupo, hallazgos extraídos (acuerdos, pedidos, montos) y archivo de mensajes.' },
    // DM-03 — módulo Claude: el área de uso (Inicio/Skills/Crear/Mi conexión) es
    // para todo usuario autenticado, sin módulo; estos 2 submódulos gatean solo
    // lo administrativo (aprobar/publicar skills, ver auditoría/conexiones).
    { key: 'tecnologia.claude_administrar', label: 'Claude — administrar skills', enforced: true,
      descripcion: 'Aprobar, publicar o archivar skills propuestas a un rol o a toda la empresa; editar la sección "Organización de Claude".' },
    { key: 'tecnologia.claude_auditoria', label: 'Claude — auditoría', enforced: true,
      descripcion: 'Ver resultados de la encuesta de uso de Claude y el panel de conexiones personales al SGC.' },
  ],
};

/**
 * AS4 — Presets por cargo. Plantillas de arranque para roles típicos de la empresa.
 * Aplicarlas REEMPLAZA los módulos + permisos del editor (en memoria, no guarda).
 * `modulos` = módulos completos; `permisos` = grants granulares "modulo.submodulo".
 * Son solo puntos de partida: el admin ajusta y guarda con el diff de confirmación.
 */
export interface PresetCargo {
  key: string;
  label: string;
  descripcion: string;
  modulos: string[];
  permisos: PermisosMap;
  comparte_ubicacion?: boolean;
}
export const PRESETS_CARGO: PresetCargo[] = [
  {
    key: 'chofer',
    label: 'Chofer',
    descripcion: 'Logística del chofer: rutas, combustible y conduces recibidos. Comparte ubicación.',
    modulos: ['transporte'],
    permisos: {
      'flota.rutas': 'operar',
      'flota.combustible': 'operar',
      'inventario.salidas': 'ver',
    },
    comparte_ubicacion: true,
  },
  {
    // AY4 — rol unificado "Ingenieros" (campo + oficina). Código `ingeniero_campo`
    // conservado (whitelists lo referencian); nombre/label = "Ingenieros".
    key: 'ingeniero_campo',
    label: 'Ingenieros',
    descripcion: 'Bitácora, solicitud de movimiento, producción de obra, documentos y tareas; ficha/cronograma/personal y requisiciones de sus obras (sin costos).',
    modulos: ['bitacora', 'ingenieria', 'obra', 'documentos', 'tareas'],
    permisos: {
      'proyectos.obras': 'ver',
      'proyectos.cronograma': 'ver',
      'proyectos.personal': 'operar',
      'compras.solicitudes': 'operar',
    },
  },
  {
    key: 'almacenista',
    label: 'Almacenista',
    descripcion: 'Maneja un almacén: entradas, salidas/conduces, artículos y conteos; pide compras.',
    modulos: ['inventario'],
    permisos: {
      'compras.solicitudes': 'operar',
      'compras.ordenes': 'ver',
    },
  },
  {
    key: 'logistica',
    label: 'Logística',
    descripcion: 'Coordina transporte: crea y asigna rutas, mueve inventario y ve órdenes de compra.',
    modulos: ['flota'],
    permisos: {
      'inventario.entradas': 'operar',
      'inventario.salidas': 'operar',
      'inventario.articulos': 'ver',
      'compras.ordenes': 'ver',
    },
  },
  {
    key: 'gerente',
    label: 'Gerente',
    descripcion: 'Vista ejecutiva y de proyectos, con lectura amplia de la operación y supervisión de bitácoras.',
    modulos: ['direccion', 'proyectos'],
    permisos: {
      'bitacora.ver_todas': 'operar',
      'inventario.articulos': 'ver',
      'compras.ordenes': 'ver',
      'flota.vehiculos': 'ver',
    },
  },
];

/** AS4 — una entrada del historial de cambios de permisos (RPC historial_cambios_permisos). */
export interface CambioPermisosLog {
  id: number;
  rol_id: number;
  rol_nombre: string;
  actor_id: string;
  actor_nombre: string;
  cambio: Record<string, unknown>;
  at: string;
}

@Injectable({ providedIn: 'root' })
export class RolesService {
  private supabase = inject(SupabaseService);

  async getAll(): Promise<Rol[]> {
    const { data, error } = await this.supabase.client
      .from('roles')
      .select('*')
      .order('nombre');

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as Rol[];
  }

  /**
   * DL-34 — guardado VERIFICABLE: relee la fila con `.select().single()` (0
   * filas afectadas por RLS → `.single()` falla, ya no queda en silencio) y
   * compara lo guardado contra lo enviado. El editor debe reasignar su estado
   * con el valor devuelto aquí, no asumir que lo que mostraba ya quedó guardado.
   */
  async update(id: number, payload: RolUpdatePayload): Promise<Pick<Rol, 'id' | 'modulos' | 'permisos'>> {
    const { data, error } = await this.supabase.client
      .from('roles')
      .update({
        nombre: payload.nombre,
        modulos: payload.modulos,
        permisos: payload.permisos ?? {},
        descripcion: payload.descripcion ?? null,
        comparte_ubicacion: payload.comparte_ubicacion ?? false,
      })
      .eq('id', id)
      .select('id, modulos, permisos')
      .single();

    if (error || !data) {
      throw new Error('No se guardó: revisa tus permisos de administrador.');
    }

    const mismosModulos =
      JSON.stringify([...(data.modulos ?? [])].sort()) === JSON.stringify([...(payload.modulos ?? [])].sort());
    const mismosPermisos = JSON.stringify(data.permisos ?? {}) === JSON.stringify(payload.permisos ?? {});
    if (!mismosModulos || !mismosPermisos) {
      throw new Error('No se guardó: revisa tus permisos de administrador.');
    }

    return data as Pick<Rol, 'id' | 'modulos' | 'permisos'>;
  }

  async create(payload: RolCreatePayload): Promise<Rol> {
    const codigo = payload.nombre
      .trim()
      .toLowerCase()
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '') // strip accents (combining diacritical marks)
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    const { data, error } = await this.supabase.client
      .from('roles')
      .insert({
        codigo,
        nombre: payload.nombre,
        modulos: payload.modulos,
        permisos: payload.permisos ?? {},
        descripcion: payload.descripcion?.trim() || null,
        comparte_ubicacion: payload.comparte_ubicacion ?? false,
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error('Ya existe un rol con un nombre muy similar. Usa un nombre distinto.');
      }
      throw new Error(error.message);
    }
    return data as unknown as Rol;
  }

  /** Guarded server-side: refuses to delete the admin role or a role currently assigned to users. */
  async delete(id: number): Promise<void> {
    const { error } = await this.supabase.client.rpc('eliminar_rol', { p_rol_id: id });
    if (error) throw new Error(error.message);
  }

  // ── AN4 — auditoría de accesos (todos admin-only server-side) ──────────

  private normalizarAccesos(data: unknown): AccesosEfectivos {
    const d = (data ?? {}) as { modulos?: unknown; submodulos?: unknown };
    return {
      modulos: Array.isArray(d.modulos) ? (d.modulos as string[]) : [],
      submodulos: (d.submodulos && typeof d.submodulos === 'object'
        ? (d.submodulos as PermisosMap)
        : {}),
    };
  }

  /** Accesos efectivos (módulos + submódulos explícitos) de un rol. */
  async accesosEfectivosRol(rolId: number): Promise<AccesosEfectivos> {
    const { data, error } = await this.supabase.client.rpc('accesos_efectivos_rol', {
      p_rol_id: rolId,
    });
    if (error) throw new Error(error.message);
    return this.normalizarAccesos(data);
  }

  /** Accesos efectivos de un usuario (unión de todos sus roles). */
  async accesosEfectivosUsuario(usuarioId: string): Promise<AccesosEfectivos> {
    const { data, error } = await this.supabase.client.rpc('accesos_efectivos_usuario', {
      p_usuario_id: usuarioId,
    });
    if (error) throw new Error(error.message);
    return this.normalizarAccesos(data);
  }

  /** Accesos efectivos de un conjunto arbitrario de roles (para diffs antes/después). */
  async accesosEfectivosDeRoles(rolIds: number[]): Promise<AccesosEfectivos> {
    if (rolIds.length === 0) return { modulos: [], submodulos: {} };
    const { data, error } = await this.supabase.client.rpc('accesos_efectivos_de_roles', {
      p_rol_ids: rolIds,
    });
    if (error) throw new Error(error.message);
    return this.normalizarAccesos(data);
  }

  /** Usuarios con 2+ roles — candidatos a limpieza ("un usuario = un rol"). */
  async usuariosMultiRol(): Promise<UsuarioMultiRol[]> {
    const { data, error } = await this.supabase.client.rpc('usuarios_multi_rol');
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as UsuarioMultiRol[];
  }

  // ── AS4 — auditoría de cambios de permisos ────────────────────────────

  /** Registra en la bitácora el diff de un guardado de permisos (admin-only). */
  async registrarCambioPermisos(rolId: number, cambio: Record<string, unknown>): Promise<void> {
    const { error } = await this.supabase.client.rpc('registrar_cambio_permisos', {
      p_rol_id: rolId,
      p_cambio: cambio,
    });
    if (error) throw new Error(error.message);
  }

  /** Últimas N entradas de la bitácora de cambios de permisos (admin-only). */
  async historialCambiosPermisos(limit = 20): Promise<CambioPermisosLog[]> {
    const { data, error } = await this.supabase.client.rpc('historial_cambios_permisos', {
      p_limit: limit,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as CambioPermisosLog[];
  }
}
