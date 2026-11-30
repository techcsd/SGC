import { Routes } from '@angular/router';
import { moduleGuard } from '../../core/guards/module.guard';
import { submoduloGuard } from '../../core/guards/submodulo.guard';
import { rolAdminGuard } from '../../core/guards/rol-admin.guard';
import { tecnologiaGuard, desarrolladorGuard } from '../../core/guards/tecnologia.guard';

export const tecnologiaRoutes: Routes = [
  { path: '', redirectTo: 'homologacion', pathMatch: 'full' },
  // DH3/DH19 — «Guía de herramientas» se movió a /herramientas (grupo «Sistema»,
  // fuera del padre /tecnologia que exige el módulo tecnologia). Redirige lo viejo.
  { path: 'guia', redirectTo: '/herramientas', pathMatch: 'full' },
  // Gestión: gateada por el módulo 'tecnologia'.
  {
    path: 'homologacion',
    canActivate: [moduleGuard('tecnologia')],
    loadComponent: () => import('./homologacion/homologacion').then((m) => m.TecHomologacion),
    title: 'Herramientas — Tecnología',
  },
  {
    path: 'matriz',
    canActivate: [moduleGuard('tecnologia')],
    loadComponent: () => import('./matriz/matriz').then((m) => m.TecMatriz),
    title: 'Matriz puesto × herramienta — Tecnología',
  },
  // CZ4 — "Tecnología de contenido": módulo tecnologia completo O el permiso
  // granular suelto (DZ-20 — el Subadministrador tiene el permiso sin el módulo,
  // que le abriría además Odoo-sync/monitoreo/APIs/QA/Issues/Dev notes).
  {
    path: 'inventario',
    canActivate: [submoduloGuard('tecnologia.inventario')],
    loadComponent: () => import('./inventario/inventario').then((m) => m.TecInventario),
    title: 'Inventario tecnológico — Tecnología',
  },
  {
    path: 'compras',
    canActivate: [submoduloGuard('tecnologia.compras')],
    loadComponent: () => import('./compras/compras').then((m) => m.TecCompras),
    title: 'Compras tecnológicas — Tecnología',
  },
  // CQ1 — alta/edición a página completa (reemplaza el drawer de creación).
  {
    path: 'compras/nueva',
    canActivate: [submoduloGuard('tecnologia.compras')],
    loadComponent: () => import('./compras/compras-nueva/compras-nueva').then((m) => m.ComprasNueva),
    title: 'Nueva compra tecnológica — Tecnología',
  },
  {
    path: 'compras/:id/editar',
    canActivate: [submoduloGuard('tecnologia.compras')],
    loadComponent: () => import('./compras/compras-nueva/compras-nueva').then((m) => m.ComprasNueva),
    title: 'Editar compra tecnológica — Tecnología',
  },
  // CZ1/CZ2 — biblioteca de Cotizaciones. Gate: módulo tecnologia O el permiso
  // granular 'tecnologia.cotizaciones' (DZ-05 — así puede entrar el Subadministrador
  // sin darle el módulo entero, que abriría Odoo-sync/monitoreo/APIs).
  {
    path: 'cotizaciones',
    canActivate: [submoduloGuard('tecnologia.cotizaciones')],
    loadComponent: () => import('./cotizaciones/cotizaciones').then((m) => m.TecCotizaciones),
    title: 'Cotizaciones — Tecnología',
  },
  // EA1 — Proveedores de tecnología. Gate: submódulo 'tecnologia.proveedores' (ver). Tecnología opera;
  // Compras y admin solo ven (el modo lo decide la RLS/RPC, no la ruta).
  {
    path: 'proveedores',
    canActivate: [submoduloGuard('tecnologia.proveedores')],
    loadComponent: () => import('./proveedores/proveedores').then((m) => m.TecProveedores),
    title: 'Proveedores — Tecnología',
  },
  {
    path: 'proveedores/:id',
    canActivate: [submoduloGuard('tecnologia.proveedores')],
    loadComponent: () => import('./proveedores/proveedor-ficha/proveedor-ficha').then((m) => m.TecProveedorFicha),
    title: 'Proveedor — Tecnología',
  },

  // ── Y11 — Plataforma / sistema: reservado a admin | rol tecnologia ──────────
  // Reportes de errores (Y6), historial de versiones y versiones de la app.
  // Los dos últimos vivían bajo /admin/*; se agrupan aquí sin mover el código
  // (los componentes siguen en pages/admin/*), y /admin/* redirige aquí.
  {
    path: 'reportes-errores',
    canActivate: [tecnologiaGuard],
    loadComponent: () =>
      import('./reportes-errores/reportes-errores').then((m) => m.TecReportesErrores),
    title: 'Reportes de errores — Tecnología',
  },
  {
    // AY15 — Jira interno (board Kanban de issues). Gate: es_tecnologia (server + guard).
    path: 'issues',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('../admin/jira/jira').then((m) => m.AdminJira),
    title: 'Issues (Jira interno) — Tecnología',
  },
  {
    // AC3 — QA (gestión de pruebas): casos, corridas y checklist por versión.
    path: 'qa',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./qa/qa').then((m) => m.TecQa),
    title: 'QA (pruebas) — Tecnología',
  },
  {
    // BP5/BR — Dev notes (markdown + código, personal + compartido). Gate: solo
    // desarrollador/programador (admin, tecnologia, encargado_tecnologia) — NO gerencia/dirección.
    path: 'dev-notes',
    canActivate: [desarrolladorGuard],
    loadComponent: () => import('./dev-notes/dev-notes').then((m) => m.DevNotes),
    title: 'Dev notes — Tecnología',
  },
  {
    // DH3 — se movió a /historial-versiones (grupo «Sistema»): el padre /tecnologia
    // exige el módulo tecnologia, así que "público" acá era mentira para quien no
    // lo tuviera. Redirige lo viejo (enlaces/bookmarks existentes).
    path: 'historial-versiones',
    redirectTo: '/historial-versiones',
    pathMatch: 'full',
  },
  {
    path: 'app-versiones',
    canActivate: [tecnologiaGuard],
    loadComponent: () =>
      import('../admin/app-versiones/app-versiones').then((m) => m.AdminAppVersiones),
    title: 'Versiones de la App — Tecnología',
  },
  {
    // Y17 — Monitoreo de Infraestructura y Suscripciones (SGC-CSI-MOD-01).
    path: 'monitoreo',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./monitoreo/monitoreo').then((m) => m.TecMonitoreo),
    title: 'Monitoreo de Infraestructura — Tecnología',
  },
  {
    // AQ7 — Estadísticas de uso (web/app, dispositivos, versiones).
    path: 'estadisticas',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./estadisticas/estadisticas').then((m) => m.TecEstadisticas),
    title: 'Estadísticas — Tecnología',
  },
  {
    // AW9 — APIs y consumo: inventario de APIs/servicios + costo estimado/mes.
    path: 'apis-consumo',
    canActivate: [moduleGuard('tecnologia')],
    loadComponent: () => import('./apis-consumo/apis-consumo').then((m) => m.TecApisConsumo),
    title: 'APIs y consumo — Tecnología',
  },
  {
    // BE1 — Resumen semanal de operaciones: preview + reenviar manual + historial.
    path: 'resumen-operaciones',
    canActivate: [tecnologiaGuard],
    loadComponent: () =>
      import('./resumen-operaciones/resumen-operaciones').then((m) => m.TecResumenOperaciones),
    title: 'Resumen de operaciones — Tecnología',
  },
  {
    // BE2 — Consultas no atendidas de Compa: el backlog automático de lo que la
    // gente pregunta y Compa no puede responder. Gate: es_tecnologia.
    path: 'consultas-compa',
    canActivate: [tecnologiaGuard],
    loadComponent: () =>
      import('./consultas-compa/consultas-compa').then((m) => m.TecConsultasCompa),
    title: 'Consultas de Compa — Tecnología',
  },
  {
    // BG2 — Outbox atascado: registros que la app no pudo enviar por errores de
    // sistema (RLS/constraint/5xx) — data real de obra en riesgo. Gate: es_tecnologia.
    path: 'outbox-atascados',
    canActivate: [tecnologiaGuard],
    loadComponent: () =>
      import('./outbox-atascados/outbox-atascados').then((m) => m.TecOutboxAtascados),
    title: 'Outbox atascado — Tecnología',
  },
  {
    // CY16 (#16) — outbox de sincronización con Odoo (distinto del outbox de
    // arriba, que es el de la app móvil). Gate: es_tecnologia.
    path: 'odoo-sync',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./odoo-sync/odoo-sync').then((m) => m.TecOdooSync),
    title: 'Sincronización con Odoo — Tecnología',
  },
  {
    // DS-13 — conciliación SGC ↔ Odoo (hallazgos del conciliador). Solo lectura. Gate: es_tecnologia.
    path: 'odoo-conciliacion',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./odoo-conciliacion/odoo-conciliacion').then((m) => m.TecOdooConciliacion),
    title: 'Conciliación con Odoo — Tecnología',
  },
  {
    // DS-05/DS-06 — homologación de almacenes y cuentas analíticas con Odoo (confirmar = solo admin, lo exige el RPC).
    path: 'odoo-homologacion',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./odoo-homologacion/odoo-homologacion').then((m) => m.TecOdooHomologacion),
    title: 'Homologación con Odoo — Tecnología',
  },
  {
    // EC — fuente de datos por dominio (interruptor A/B de #374). Gate: es_tecnologia; el RPC valida admin/Tecnología.
    path: 'odoo-fuente',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./odoo-fuente/odoo-fuente').then((m) => m.TecOdooFuente),
    title: 'Fuente de datos — Tecnología',
  },
  {
    // BD3 — Galería de componentes / design system (tokens + componentes base en
    // ambos temas). Interna: es_tecnologia. Contrato visual del rollout.
    path: 'design-system',
    canActivate: [tecnologiaGuard],
    loadComponent: () => import('./design-system/design-system').then((m) => m.TecDesignSystem),
    title: 'Sistema de diseño — Tecnología',
  },
  {
    // CT10 — interruptor por familia de reporte/aviso automático (crons).
    path: 'envios-automaticos',
    canActivate: [tecnologiaGuard],
    loadComponent: () =>
      import('./envios-automaticos/envios-automaticos').then((m) => m.TecEnviosAutomaticos),
    title: 'Envíos automáticos — Tecnología',
  },
  {
    // DC7 — "Compa en WhatsApp": gestión del canal WhatsApp Cloud API (whitelist,
    // bitácora de mensajes, estado de secretos del edge whatsapp-webhook) +
    // DB2 — pestañas Grupos/Hallazgos/Archivo (memoria de grupos con IA). Gate:
    // submódulo granular `tecnologia.wa_grupos` (quien tenga el módulo
    // `tecnologia` completo, o sea admin, sigue entrando igual por la regla de
    // compatibilidad de AG12 — ver sql/2026-11-05-db2-whatsapp-grupos.sql).
    path: 'whatsapp',
    canActivate: [submoduloGuard('tecnologia.wa_grupos')],
    loadComponent: () => import('./whatsapp/whatsapp').then((m) => m.TecWhatsapp),
    title: 'Compa en WhatsApp — Tecnología',
  },
  {
    // F5 (ronda DF) — oficina de agentes IA (Vigía/Capataz/Soporte/Auditor/
    // Escriba/Cronista). Gate: tecnologiaGuard, igual que el resto de la
    // consola "Sistema" (no se creó un módulo `agentes` nuevo — ver nota en
    // sql/2026-11-01-df3-agentes-aprobaciones-cronista.sql).
    // DX8 — solo administrador (ROL, no módulo); el servidor también lo exige (sql/2026-11-23-dx8-agentes-solo-admin.sql).
    path: 'agentes',
    canActivate: [tecnologiaGuard, rolAdminGuard],
    loadComponent: () => import('./oficina-agentes/oficina-agentes').then((m) => m.OficinaAgentes),
    title: 'Agentes — Tecnología',
  },
  {
    // EB-F8 — Oficina de Agentes 3D (three.js con import() perezoso; lista de respaldo sin WebGL). Solo administrador, igual que /agentes.
    path: 'oficina-3d',
    canActivate: [tecnologiaGuard, rolAdminGuard],
    loadComponent: () => import('./oficina-3d/oficina-3d').then((m) => m.Oficina3d),
    title: 'Oficina de Agentes 3D — Tecnología',
  },
];
