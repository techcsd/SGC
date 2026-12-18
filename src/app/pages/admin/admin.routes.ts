import { Routes, Router } from '@angular/router';
import { inject } from '@angular/core';
import { rolAdminGuard } from '../../core/guards/rol-admin.guard';

export const adminRoutes: Routes = [
  {
    // CZ3/DZ-08 — Vault: guard de ROL estricto, no el moduleGuard('admin') que
    // gatea el resto de /admin/* (ver docs/SUBMODULOS-SENSIBLES.md).
    path: 'vault',
    canActivate: [rolAdminGuard],
    loadComponent: () => import('./vault/vault').then((m) => m.AdminVault),
    title: 'Vault — Administración',
  },
  {
    // EK1 — plantillas de agente por rol: guard de ROL admin (la RLS de escritura es is_admin(); el módulo `admin`
    // del padre no basta).
    path: 'agentes-rol',
    canActivate: [rolAdminGuard],
    loadComponent: () => import('./agentes-rol/agentes-rol').then((m) => m.AdminAgentesRol),
    title: 'Agentes por rol — Administración',
  },
  {
    path: '',
    redirectTo: 'usuarios',
    pathMatch: 'full',
  },
  {
    path: 'usuarios',
    loadComponent: () => import('./usuarios/usuarios').then((m) => m.AdminUsuarios),
    title: 'Usuarios — Administración',
  },
  {
    path: 'roles',
    loadComponent: () => import('./roles/roles').then((m) => m.AdminRoles),
    title: 'Roles — Administración',
  },
  {
    // AY7 — usuarios de prueba con roles, sin correo real (solo admin).
    path: 'usuarios-test',
    loadComponent: () => import('./usuarios-test/usuarios-test').then((m) => m.AdminUsuariosTest),
    title: 'Usuarios de prueba — Administración',
  },
  {
    // DX7 (AT11) — escaneos de QR (quién/cuándo); la RLS de la tabla ya limita a admin/tecnología.
    path: 'escaneos-qr',
    loadComponent: () => import('./escaneos-qr/escaneos-qr').then((m) => m.AdminEscaneosQr),
    title: 'Escaneos de QR — Administración',
  },
  {
    path: 'reportes',
    loadComponent: () => import('./reportes/reportes').then((m) => m.AdminReportes),
    title: 'Comentarios y Reportes — Administración',
  },
  {
    path: 'unidades',
    loadComponent: () => import('./unidades/unidades').then((m) => m.AdminUnidades),
    title: 'Unidades — Administración',
  },
  {
    path: 'importar',
    loadComponent: () => import('./importar/importar').then((m) => m.AdminImportar),
    title: 'Importar datos — Administración',
  },
  {
    path: 'bitacora-catalogos',
    loadComponent: () =>
      import('./bitacora-catalogos/bitacora-catalogos').then((m) => m.AdminBitacoraCatalogos),
    title: 'Catálogos de bitácora — Administración',
  },
  {
    path: 'parametros',
    loadComponent: () => import('./parametros/parametros').then((m) => m.AdminParametros),
    title: 'Parámetros — Administración',
  },
  // Y11 — movidas al módulo Tecnología. Redirect para no romper enlaces viejos.
  { path: 'app-versiones', redirectTo: '/tecnologia/app-versiones', pathMatch: 'full' },
  {
    // DH3 — ahora vive en /historial-versiones (grupo «Sistema», fuera de /tecnologia).
    path: 'historial-versiones',
    redirectTo: '/historial-versiones',
    pathMatch: 'full',
  },
  {
    path: 'otros-valores',
    loadComponent: () => import('./otros-valores/otros-valores').then((m) => m.AdminOtrosValores),
    title: 'Valores "Otro" — Administración',
  },
  {
    path: 'auditoria',
    loadComponent: () => import('./auditoria/auditoria').then((m) => m.AdminAuditoria),
    title: 'Auditoría — Administración',
  },
  {
    // BK1 — el switchboard viejo (admin/notificaciones) se retiró; sus 7 eventos
    // se absorbieron en la Matriz (notif_tipo + canales). Redirige para no romper
    // enlaces guardados.
    path: 'notificaciones',
    redirectTo: 'matriz-notificaciones',
    pathMatch: 'full',
  },
  {
    // AT23/BK1 — matriz de notificaciones: quién recibe cada evento (por rol y
    // por usuario) + canales por tipo, editable.
    path: 'matriz-notificaciones',
    loadComponent: () => import('./matriz-notificaciones/matriz-notificaciones').then((m) => m.AdminMatrizNotificaciones),
    title: 'Matriz de notificaciones — Administración',
  },
  {
    path: 'empresa',
    loadComponent: () => import('./empresa/empresa').then((m) => m.AdminEmpresa),
    title: 'Empresa — Administración',
  },
  {
    path: 'orden-modulos',
    loadComponent: () => import('./orden-modulos/orden-modulos').then((m) => m.AdminOrdenModulos),
    title: 'Orden de módulos — Administración',
  },
  {
    // AY5 — reporte de almacenes duplicados + fusión (admin; server-side gate).
    path: 'almacenes-duplicados',
    loadComponent: () => import('./almacenes-duplicados/almacenes-duplicados').then((m) => m.AdminAlmacenesDuplicados),
    title: 'Almacenes duplicados — Administración',
  },
  {
    // BI6/AU18 — detección + fusión de personas duplicadas (admin/tecnología; gate server-side).
    path: 'usuarios-duplicados',
    loadComponent: () => import('./usuarios-duplicados/usuarios-duplicados').then((m) => m.AdminUsuariosDuplicados),
    title: 'Usuarios duplicados — Administración',
  },
  {
    // CP2 — "Conversaciones de Compa": revisión de admin (contradicción/promesa
    // sin acción/error de herramienta), compartir, casos de prueba.
    path: 'compa-conversaciones',
    loadComponent: () =>
      import('./compa-conversaciones/compa-conversaciones').then((m) => m.AdminCompaConversaciones),
    title: 'Conversaciones de Compa — Administración',
  },
  {
    // CI4 — bandeja de solicitudes de eliminación de cuenta (admin procesa/anonimiza).
    path: 'solicitudes-eliminacion',
    loadComponent: () => import('./solicitudes-eliminacion/solicitudes-eliminacion').then((m) => m.AdminSolicitudesEliminacion),
    title: 'Solicitudes de eliminación — Administración',
  },
  {
    // DM2 — pasa a ser la pestaña "Conexiones" de Auditoría en el módulo Claude
    // (/claude). El componente original (AdminClaude) sigue vivo, embebido allí.
    path: 'claude',
    redirectTo: () => inject(Router).parseUrl('/claude?tab=auditoria'),
  },
  {
    // CL5 — catálogo de animaciones/movimiento (solo consulta; admin + tecnología).
    path: 'animaciones',
    loadComponent: () => import('./animaciones/animaciones').then((m) => m.AdminAnimaciones),
    title: 'Animaciones — Administración',
  },
  {
    // CW1 — conduces atascados en "despachado" sin confirmación (solo lectura + anular con motivo; gate server-side).
    path: 'conduces-huerfanos',
    loadComponent: () => import('./conduces-huerfanos/conduces-huerfanos').then((m) => m.AdminConducesHuerfanos),
    title: 'Conduces huérfanos — Administración',
  },
  {
    // F6c (ronda DF) — línea de vida por sistema (BD, crons, cola de envíos,
    // STT, lectores de IA, GPS); gate server-side en sgc.pulso_sistema().
    path: 'pulso-sistema',
    loadComponent: () => import('./pulso-sistema/pulso-sistema').then((m) => m.AdminPulsoSistema),
    title: 'Pulso del sistema — Administración',
  },
  {
    // DS-38 (#62/#83) - tablero de adopcion por rol; los RPC validan admin/direccion.
    path: 'adopcion',
    loadComponent: () => import('./adopcion/adopcion').then((m) => m.AdminAdopcion),
    title: 'Adopción por rol — Administración',
  },
];
