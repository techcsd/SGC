import { Routes } from '@angular/router';
import { flotaElevadoGuard } from '../../core/guards/flota-elevado.guard';
import { submoduloGuard } from '../../core/guards/submodulo.guard';

// AN2 — el parent (`app.routes`) deja pasar por módulo `flota` completo O por
// cualquier submódulo granular; cada hija afina con `submoduloGuard`. Las rutas
// sensibles (conductores, seguimiento, echadas, conciliación, panel, reportes,
// accidentes, responsabilidad) conservan `flotaElevadoGuard` — no se relajan.

export const flotaRoutes: Routes = [
  {
    path: '',
    redirectTo: 'vehiculos',
    pathMatch: 'full',
  },
  {
    path: 'vehiculos',
    canActivate: [submoduloGuard('flota.vehiculos')],
    loadComponent: () => import('./vehiculos/vehiculos').then((m) => m.FlotaVehiculos),
    title: 'Vehículos — Flota',
  },
  {
    // DB3 — lector de documentos de flota en lote (seguro/matrícula/marbete DGII).
    // Ver = flota; APLICAR lo gatea el RPC (admin / jefe_flota / logistica).
    // Antes de `vehiculos/:id` para que no lo capture la ruta con parámetro.
    path: 'vehiculos/cargar-documentos',
    canActivate: [submoduloGuard('flota.vehiculos')],
    loadComponent: () =>
      import('./vehiculos/cargar-documentos/cargar-documentos').then((m) => m.FlotaCargarDocumentos),
    title: 'Cargar documentos — Flota',
  },
  {
    // CC4 (#87) — Importar vehículos desde Odoo (gate flota-elevado, como el RPC).
    // Antes de `vehiculos/:id` para que no lo capture la ruta con parámetro.
    path: 'vehiculos/importar',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./importar-vehiculos/importar-vehiculos').then((m) => m.FlotaImportarVehiculos),
    title: 'Importar vehículos — Flota',
  },
  {
    path: 'vehiculos/:id',
    canActivate: [submoduloGuard('flota.vehiculos')],
    loadComponent: () =>
      import('./vehiculos/detalle/vehiculo-detalle').then((m) => m.VehiculoDetalle),
    title: 'Perfil de vehículo — Flota',
  },
  {
    path: 'reporte-semanal',
    canActivate: [submoduloGuard('flota.vehiculos')],
    loadComponent: () =>
      import('./reporte-semanal/reporte-semanal').then((m) => m.ReporteSemanal),
    title: 'Inspección vehículo — Flota',
  },
  {
    path: 'mantenimientos',
    canActivate: [submoduloGuard('flota.mantenimientos')],
    loadComponent: () => import('./mantenimientos/mantenimientos').then((m) => m.Mantenimientos),
    title: 'Mantenimientos — Flota',
  },
  {
    path: 'conductores',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./conductores/conductores').then((m) => m.Conductores),
    title: 'Conductores — Flota',
  },
  {
    // Importar choferes desde Excel (plantilla SGC + fotos por .zip). Antes de
    // `conductores/:id` para que no lo capture la ruta con parámetro.
    path: 'conductores/importar',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./conductores/importar/importar-conductores').then((m) => m.FlotaImportarConductores),
    title: 'Importar choferes — Flota',
  },
  {
    path: 'conductores-estado',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./conductores-estado/conductores-estado').then((m) => m.ConductoresEstado),
    title: 'Estado de conductores — Flota',
  },
  {
    path: 'conductores/:id',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./conductores/detalle/conductor-detalle').then((m) => m.ConductorDetalle),
    title: 'Perfil de conductor — Flota',
  },
  {
    // CJ12 — gestión de choferes privados (autorizar vehículos en lote, historial).
    path: 'choferes-privados',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./choferes-privados/choferes-privados').then((m) => m.ChoferesPrivados),
    title: 'Choferes privados — Flota',
  },
  {
    // CK1/CK2 — ficha del chofer privado (usos con fotos, echadas, inspecciones, vigencias).
    path: 'choferes-privados/:id',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./choferes-privados/detalle/chofer-privado-detalle').then((m) => m.ChoferPrivadoDetalle),
    title: 'Ficha de chofer privado — Flota',
  },
  {
    path: 'accidentes',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./accidentes/accidentes').then((m) => m.Accidentes),
    title: 'Accidentes — Flota',
  },
  {
    path: 'combustible',
    canActivate: [submoduloGuard('flota.combustible')],
    loadComponent: () => import('./combustible/combustible').then((m) => m.Combustible),
    title: 'Combustible — Flota',
  },
  {
    path: 'combustible-log',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./combustible-log/combustible-log').then((m) => m.CombustibleLog),
    title: 'Registro de echadas — Flota',
  },
  {
    path: 'combustible-dashboard',
    canActivate: [submoduloGuard('flota.combustible')],
    loadComponent: () =>
      import('./combustible-dashboard/combustible-dashboard').then((m) => m.CombustibleDashboard),
    title: 'Dashboards de combustible — Flota',
  },
  {
    path: 'conciliacion-combustible',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./conciliacion-combustible/conciliacion-combustible').then((m) => m.ConciliacionCombustible),
    title: 'Conciliación de combustible — Flota',
  },
  {
    // CW4 — reporte de rendimiento por vehículo (gate server-side en el RPC también).
    path: 'rendimiento-vehiculos',
    canActivate: [submoduloGuard('flota.combustible')],
    loadComponent: () =>
      import('./rendimiento-vehiculos/rendimiento-vehiculos').then((m) => m.RendimientoVehiculos),
    title: 'Rendimiento por vehículo — Flota',
  },
  {
    path: 'rutas',
    canActivate: [submoduloGuard('flota.rutas')],
    loadComponent: () => import('./rutas/rutas').then((m) => m.Rutas),
    title: 'Rutas — Flota',
  },
  {
    path: 'seguimiento',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./seguimiento/seguimiento').then((m) => m.Seguimiento),
    title: 'Seguimiento — Flota',
  },
  {
    // AP6 — Rutas activas: estado por chofer + ruta activa + histórico. Roles elevados.
    path: 'rutas-activas',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./rutas-activas/rutas-activas').then((m) => m.RutasActivas),
    title: 'Rutas activas — Flota',
  },
  {
    // AT1 — Recorrido diario (Timeline) por chofer/fecha. Roles elevados.
    path: 'recorrido-diario',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./recorrido-diario/recorrido-diario').then((m) => m.RecorridoDiarioPage),
    title: 'Recorrido diario — Flota',
  },
  {
    path: 'checklists',
    canActivate: [submoduloGuard('flota.vehiculos')],
    loadComponent: () => import('./checklists/checklists').then((m) => m.Checklists),
    title: 'Checklists — Flota',
  },
  {
    path: 'panel-dia',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./panel-dia/panel-dia').then((m) => m.PanelDia),
    title: 'Panel del día — Flota',
  },
  {
    path: 'avisos',
    canActivate: [submoduloGuard('flota.vehiculos')],
    loadComponent: () => import('./avisos/avisos').then((m) => m.Avisos),
    title: 'Avisos — Flota',
  },
  {
    path: 'responsabilidad',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./responsabilidad/responsabilidad').then((m) => m.Responsabilidad),
    title: 'Vehículos en uso — Flota',
  },
  {
    path: 'reportes',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./reportes/reportes').then((m) => m.FlotaReportes),
    title: 'Reportes — Flota',
  },
  {
    // DI4 — cupo opcional por tarjeta de combustible + solicitudes manuales de los choferes.
    path: 'cupos-combustible',
    canActivate: [flotaElevadoGuard],
    loadComponent: () =>
      import('./cupos-combustible/cupos-combustible').then((m) => m.CuposCombustible),
    title: 'Cupos de tarjetas — Flota',
  },
  {
    // DE4 (Ronda DE, DE-12e) — transferencias de conduce "ofrecida" con antigüedad + Cancelar.
    path: 'transferencias',
    canActivate: [flotaElevadoGuard],
    loadComponent: () => import('./transferencias/transferencias').then((m) => m.FlotaTransferencias),
    title: 'Transferencias pendientes — Flota',
  },
  {
    // ED F9 — oficina de agentes de Flota (three.js con import() perezoso; lista de respaldo). Mismo componente que la
    // de Tecnología, parametrizado por ámbito. El servidor (RLS por ámbito) también lo exige.
    path: 'oficina',
    canActivate: [flotaElevadoGuard],
    data: { ambito: 'flota' },
    loadComponent: () => import('../tecnologia/oficina-3d/oficina-3d').then((m) => m.Oficina3d),
    title: 'Oficina de agentes — Flota',
  },
];
