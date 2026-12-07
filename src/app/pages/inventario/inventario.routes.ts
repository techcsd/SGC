import { Routes } from '@angular/router';
import { submoduloGuard } from '../../core/guards/submodulo.guard';
import { moduleGuard } from '../../core/guards/module.guard';
import { inventarioElevadoGuard } from '../../core/guards/inventario-elevado.guard';
import { puedeCrearConduceGuard } from '../../core/guards/puede-crear-conduce.guard';

// AN2 — cada ruta hija se gatea por su submódulo granular (Ver = entrar).
// El parent (`app.routes`) ya deja pasar por módulo completo O por cualquier
// submódulo; aquí se afina para que un rol granular vea SOLO lo suyo. Tener el
// módulo `inventario` implica 'operar' en todos (compat), así que ningún rol
// completo pierde acceso.
export const inventarioRoutes: Routes = [
  {
    path: '',
    redirectTo: 'articulos',
    pathMatch: 'full',
  },
  {
    path: 'articulos',
    canActivate: [submoduloGuard('inventario.articulos')],
    loadComponent: () => import('./articulos/articulos').then((m) => m.Articulos),
    title: 'Artículos — Inventario',
  },
  {
    // CC4 (#87) — Importar artículos desde Odoo (gate módulo Inventario, como el RPC).
    path: 'articulos/importar',
    canActivate: [moduleGuard('inventario')],
    loadComponent: () =>
      import('./importar-articulos/importar-articulos').then((m) => m.InventarioImportarArticulos),
    title: 'Importar artículos — Inventario',
  },
  {
    // PoC Odoo — existencias en vivo desde Odoo (solo lectura). Gate: módulo `inventario`
    // (el gateway `odoo-api` lo vuelve a exigir en el servidor).
    path: 'stock-odoo',
    canActivate: [moduleGuard('inventario')],
    loadComponent: () => import('./stock-odoo/stock-odoo').then((m) => m.StockOdoo),
    title: 'Stock en Odoo — Inventario',
  },
  {
    path: 'activos',
    canActivate: [submoduloGuard('inventario.articulos')],
    loadComponent: () => import('./activos/activos').then((m) => m.Activos),
    title: 'Activos Fijos — Inventario',
  },
  {
    path: 'entradas',
    canActivate: [submoduloGuard('inventario.entradas')],
    loadComponent: () => import('./entradas/entradas').then((m) => m.Entradas),
    title: 'Entradas — Inventario',
  },
  {
    path: 'salidas',
    // BJ3 — submódulo inventario.salidas O puede_crear_conduce() (incluye chofer):
    // la visibilidad se deriva de la MISMA regla del servidor que autoriza crear.
    canActivate: [puedeCrearConduceGuard],
    loadComponent: () => import('./salidas/salidas').then((m) => m.Salidas),
    title: 'Salidas — Inventario',
  },
  {
    path: 'conduces',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./conduces/conduces').then((m) => m.Conduces),
    title: 'Conduces — Inventario',
  },
  {
    // DS-33/DS-34 - solicitudes de material y conduces que llevan demasiado tiempo abiertos (solo lectura).
    path: 'pendientes-cierre',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./pendientes-cierre/pendientes-cierre').then((m) => m.PendientesCierre),
    title: 'Pendientes de cierre — Inventario',
  },
  {
    path: 'confirmaciones',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./confirmaciones/confirmaciones').then((m) => m.Confirmaciones),
    title: 'Confirmaciones de entrega — Inventario',
  },
  {
    // AS7 — bandeja global de requisiciones (todas las obras). SIN gate de
    // submódulo: la RLS de `solicitudes_material` es el filtro real (privilegiados
    // ven todas; ingeniero solo las suyas). El parent ya deja pasar a los roles de
    // proyecto vía `puedeVerTodasRequisiciones`.
    path: 'requisiciones',
    loadComponent: () => import('./requisiciones/requisiciones').then((m) => m.Requisiciones),
    title: 'Requisiciones — Inventario',
  },
  {
    // BG4 — retiro de material dañado: solicitud → aprobación → conduce de retiro →
    // cuarentena (no despachable) → disposición. SIN gate de submódulo: la RLS de
    // retiros_material + los RPCs (puede_gestionar_retiro/puede_disponer_retiro) son
    // el filtro real (responsable de obra ve/crea los suyos; almacén gestiona).
    path: 'retiros',
    loadComponent: () => import('./retiros/retiros').then((m) => m.InventarioRetiros),
    title: 'Retiro de material dañado — Inventario',
  },
  // AU8 — 'por-firmar' se movió a ruta top-level (/por-firmar, gateada por
  // noChoferGuard) porque es un inbox personal que no debe heredar el guard del
  // módulo Inventario. Ver app.routes.ts. /inventario/por-firmar redirige allí.
  {
    // DS-17/DS-28/DS-29 — faltantes en tránsito, corte por almacén y autorización prueba → real (gate real server-side).
    path: 'ajustes-odoo',
    loadComponent: () => import('./odoo-ajustes/odoo-ajustes').then((m) => m.OdooAjustes),
    title: 'Faltantes y corte con Odoo — Inventario',
  },
  {
    // EG7 — «Revisar en Odoo» (admin/Tecnología; el gate real es server-side: la RPC y la edge exigen admin o Tecnología).
    path: 'revision-odoo',
    loadComponent: () => import('./revision-odoo/revision-odoo').then((m) => m.RevisionOdoo),
    title: 'Revisar en Odoo — Inventario',
  },
  {
    // EG7 (opción B) — Grupos de almacenes (total y por almacén). Lectura: módulo inventario (RLS); edición: admin (RPC).
    path: 'grupos-almacen',
    loadComponent: () => import('./grupos-almacen/grupos-almacen').then((m) => m.GruposAlmacen),
    title: 'Grupos de almacenes — Inventario',
  },
  {
    // AU4 — bandeja de material no catalogado (admin/inventario; gate real server-side).
    path: 'material-no-catalogado',
    loadComponent: () =>
      import('./material-no-catalogado/material-no-catalogado').then((m) => m.MaterialNoCatalogado),
    title: 'Material no catalogado — Inventario',
  },
  {
    // AY13 — "Conduces por implementar": conduces con ≥1 item libre sin vincular.
    path: 'conduces-por-implementar',
    loadComponent: () =>
      import('./conduces-por-implementar/conduces-por-implementar').then((m) => m.ConducesPorImplementar),
    title: 'Conduces por implementar — Inventario',
  },
  {
    // BA/Transporte v3 — historial de conduces externos (proveedor de transporte).
    path: 'conduces-externos',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./conduces-externos/conduces-externos').then((m) => m.ConducesExternos),
    title: 'Conduces externos — Inventario',
  },
  {
    // CC5 — ficha (detalle completo) del conduce externo: CE-000123, renglones,
    // firmas, fotos, historial + PDF/compartir. Mismo gate que el listado.
    path: 'conduces-externos/:id',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./conduce-externo-ficha/conduce-externo-ficha').then((m) => m.ConduceExternoFicha),
    title: 'Conduce externo',
  },
  {
    // BA/Transporte v3 — alta/emisión de conduce externo (gate real server-side: puede_crear_conduce).
    path: 'conduce-externo/nuevo',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./conduce-externo-form/conduce-externo-form').then((m) => m.ConduceExternoForm),
    title: 'Nuevo conduce externo — Inventario',
  },
  {
    // BA/Transporte v3 — catálogo + bandeja de ratificación (Raykler; gate server-side es_logistica).
    path: 'proveedores-transporte',
    loadComponent: () => import('./proveedores-transporte/proveedores-transporte').then((m) => m.ProveedoresTransporte),
    title: 'Proveedores de transporte — Inventario',
  },
  {
    // BA/Transporte v3 — bandeja "Lugares por registrar" (Raykler; gate server-side es_logistica).
    path: 'lugares-por-registrar',
    loadComponent: () => import('./lugares-por-registrar/lugares-por-registrar').then((m) => m.LugaresPorRegistrar),
    title: 'Lugares por registrar — Inventario',
  },
  {
    path: 'movimientos',
    canActivate: [submoduloGuard('inventario.articulos')],
    loadComponent: () => import('./movimientos/movimientos').then((m) => m.Movimientos),
    title: 'Movimientos — Inventario',
  },
  {
    path: 'salidas/:id/conduce',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./conduce/conduce').then((m) => m.Conduce),
    title: 'Conduce',
  },
  {
    path: 'bodegas',
    canActivate: [submoduloGuard('inventario.articulos')],
    loadComponent: () => import('./bodegas/bodegas').then((m) => m.Bodegas),
    title: 'Almacenes — Inventario',
  },
  {
    // AP2 — inventario de un almacén específico (accesible desde el listado de
    // almacenes y desde la vista del proyecto). Gate propio: quien pueda ver
    // inventario del almacén (RPC valida por rol/responsable). Ruta libre de
    // submódulo para no cerrarla a responsables de obra sin módulo Inventario.
    path: 'almacen/:id',
    loadComponent: () => import('./almacen-inventario/almacen-inventario').then((m) => m.AlmacenInventario),
    title: 'Inventario del almacén',
  },
  {
    // AP2/AP5 — inventario del almacén de una obra (desde la vista del proyecto).
    path: 'almacen/obra/:proyectoId',
    loadComponent: () => import('./almacen-inventario/almacen-inventario').then((m) => m.AlmacenInventario),
    title: 'Inventario del almacén',
  },
  {
    path: 'categorias',
    canActivate: [submoduloGuard('inventario.articulos')],
    loadComponent: () => import('./categorias/categorias').then((m) => m.InventarioCategorias),
    title: 'Categorías — Inventario',
  },
  {
    path: 'conteos',
    canActivate: [submoduloGuard('inventario.conteos')],
    loadComponent: () => import('./conteos/conteos').then((m) => m.Conteos),
    title: 'Conteos y ajustes — Inventario',
  },
  {
    // AS10 — herramienta admin de apertura de inventario (piso inicial). El gate
    // real es server-side (set_apertura / set_apertura_lote son admin-only); el
    // componente también valida admin y redirige.
    path: 'apertura',
    loadComponent: () => import('./apertura/apertura').then((m) => m.AperturaInventario),
    title: 'Apertura de inventario — Inventario',
  },
  {
    // AT12 — "Ajuste real": fija el stock al listado real sin movimiento ni escalón.
    // Gate server-side (ajuste_real_stock/_lote son admin-only); el componente valida admin.
    path: 'ajuste-real',
    loadComponent: () => import('./ajuste-real/ajuste-real').then((m) => m.AjusteReal),
    title: 'Ajuste real — Inventario',
  },
  {
    path: 'reposicion',
    canActivate: [submoduloGuard('inventario.articulos')],
    loadComponent: () => import('./reposicion/reposicion').then((m) => m.Reposicion),
    title: 'Reposición — Inventario',
  },
  {
    // ED F9 — oficina de agentes de Inventario (mismo componente que la de Tecnología, parametrizado por ámbito).
    path: 'oficina',
    canActivate: [inventarioElevadoGuard],
    data: { ambito: 'inventario' },
    loadComponent: () => import('../tecnologia/oficina-3d/oficina-3d').then((m) => m.Oficina3d),
    title: 'Oficina de agentes — Inventario',
  },
  {
    path: 'reportes',
    canActivate: [submoduloGuard('inventario.salidas')],
    loadComponent: () => import('./reportes/reportes').then((m) => m.Reportes),
    title: 'Reportes — Inventario',
  },
];
