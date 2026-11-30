import { Routes } from '@angular/router';
import { moduleGuard } from '../../core/guards/module.guard';
import { moduloOSubmoduloGuard } from '../../core/guards/modulo-o-submodulo.guard';
import { fuenteMatch } from '../../core/guards/fuente-datos.guard';
import { proveedoresGuard } from '../../core/guards/proveedores.guard';
import { submoduloGuard } from '../../core/guards/submodulo.guard';

export const comprasRoutes: Routes = [
  { path: '', redirectTo: 'proveedores', pathMatch: 'full' },
  {
    // Interruptor A/B (sgc.odoo_fuente_dominio): con fuente = odoo, /proveedores abre la variante Odoo directo.
    path: 'proveedores',
    canMatch: [fuenteMatch('proveedores', 'odoo')],
    canActivate: [proveedoresGuard],
    loadComponent: () => import('./proveedores-odoo/proveedores-odoo').then((m) => m.ProveedoresOdoo),
    title: 'Proveedores — Compras',
  },
  {
    // AF32 — abierto a compras Y al jefe de flota (para registrar ferreterías).
    path: 'proveedores',
    canActivate: [proveedoresGuard],
    loadComponent: () => import('./proveedores/proveedores').then((m) => m.Proveedores),
    title: 'Proveedores — Compras',
  },
  {
    // CC4 (#87) — Importar proveedores desde Odoo (mismo gate que Proveedores).
    path: 'proveedores/importar',
    canActivate: [proveedoresGuard],
    loadComponent: () =>
      import('./importar-proveedores/importar-proveedores').then((m) => m.ComprasImportarProveedores),
    title: 'Importar proveedores — Compras',
  },
  {
    // CY24 — variante Odoo directo de «proveedores»: nombre, RNC y estado se leen/escriben en Odoo.
    path: 'proveedores-odoo',
    canActivate: [proveedoresGuard],
    loadComponent: () => import('./proveedores-odoo/proveedores-odoo').then((m) => m.ProveedoresOdoo),
    title: 'Proveedores (Odoo) — Compras',
  },
  {
    // Interruptor A/B: con fuente = odoo, /ordenes abre la variante que publica en Odoo.
    path: 'ordenes',
    canMatch: [fuenteMatch('ordenes_compra', 'odoo')],
    canActivate: [submoduloGuard('compras.ordenes')],
    loadComponent: () => import('./ordenes-odoo/ordenes-odoo').then((m) => m.OrdenesOdoo),
    title: 'Órdenes de Compra — Compras',
  },
  {
    path: 'ordenes',
    canActivate: [submoduloGuard('compras.ordenes')], // AN2 — módulo o submódulo granular
    loadComponent: () => import('./ordenes/ordenes').then((m) => m.Ordenes),
    title: 'Órdenes de Compra — Compras',
  },
  {
    // CY24 (#24) — camino Odoo: copia paralela de «ordenes» que publica/confirma/cancela en Odoo.
    path: 'ordenes-odoo',
    canActivate: [submoduloGuard('compras.ordenes')],
    loadComponent: () => import('./ordenes-odoo/ordenes-odoo').then((m) => m.OrdenesOdoo),
    title: 'Órdenes de Compra (Odoo) — Compras',
  },
  {
    // Interruptor A/B: con fuente = odoo, /solicitar abre la variante con productos de Odoo.
    path: 'solicitar',
    canMatch: [fuenteMatch('solicitar_compra', 'odoo')],
    canActivate: [submoduloGuard('compras.solicitudes')],
    loadComponent: () => import('./solicitar-odoo/solicitar-odoo').then((m) => m.SolicitarOdoo),
    title: 'Solicitar Compra — Compras',
  },
  {
    // BH8 — MISMA pantalla que /bitacora/solicitudes-compra, ahora accesible desde
    // Compras (donde vive Raykler) con el gate granular compras.solicitudes. AU1:
    // una sola pantalla, dos entradas — no un segundo formulario.
    path: 'solicitar',
    canActivate: [submoduloGuard('compras.solicitudes')],
    loadComponent: () =>
      import('../bitacora/solicitudes-compra/solicitudes-compra').then((m) => m.SolicitudesCompra),
    title: 'Solicitar Compra — Compras',
  },
  {
    // CY24 — variante Odoo directo de «solicitar»: el producto de cada renglón se elige de Odoo.
    path: 'solicitar-odoo',
    canActivate: [submoduloGuard('compras.solicitudes')],
    loadComponent: () => import('./solicitar-odoo/solicitar-odoo').then((m) => m.SolicitarOdoo),
    title: 'Solicitar Compra (Odoo) — Compras',
  },
  {
    path: 'reportes',
    canActivate: [moduleGuard('compras')],
    loadComponent: () => import('./reportes/reportes').then((m) => m.ComprasReportes),
    title: 'Reportes — Compras',
  },
  {
    // DF-gastos — gastos directos del proyecto (AS14 ya tenía el backend, sin pantalla).
    // DN-29 — RRHH › Administración reusa esta MISMA pantalla (sin duplicar):
    // entra con el módulo compras completo O con rrhh.gastos.
    path: 'gastos',
    canActivate: [moduloOSubmoduloGuard('compras', (u) => u.puedeVerSubmodulo('rrhh.gastos'))],
    loadComponent: () => import('./gastos/gastos').then((m) => m.Gastos),
    title: 'Gastos — Compras',
  },
  {
    // CY24 Fase B (#24) — bandeja de productos sin equivalente en Odoo.
    path: 'productos-por-dar-de-alta',
    canActivate: [moduleGuard('compras')],
    loadComponent: () =>
      import('./productos-por-dar-de-alta/productos-por-dar-de-alta').then((m) => m.ProductosPorDarDeAlta),
    title: 'Productos por dar de alta — Compras',
  },
  {
    // DS-24 — solicitudes pendientes vencidas: cierre masivo con motivo + métrica «entradas con OC».
    path: 'solicitudes-vencidas',
    canActivate: [moduleGuard('compras')],
    loadComponent: () => import('./solicitudes-vencidas/solicitudes-vencidas').then((m) => m.SolicitudesVencidas),
    title: 'Solicitudes vencidas — Compras',
  },
  {
    // DS-25 — curación de proveedores: duplicados, movimiento real, ratificación en lote.
    path: 'proveedores-curacion',
    canActivate: [moduleGuard('compras')],
    loadComponent: () => import('./proveedores-curacion/proveedores-curacion').then((m) => m.ProveedoresCuracion),
    title: 'Curación de proveedores — Compras',
  },
];
