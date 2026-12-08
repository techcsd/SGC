import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { UserService } from '../../app/core/services/user.service';

/** Pending-count badges shown on the nav (red dot on Inventario/Compras/Bitácora).
 *  Shell reads this on init; every service call that creates/approves/rejects a
 *  solicitud or dispatches/confirms a salida calls refresh() so the badge updates
 *  immediately instead of only on the next full page load. */
@Injectable({ providedIn: 'root' })
export class NotificacionesService {
  private supabase = inject(SupabaseService);
  private userService = inject(UserService);

  private _pendingByModulo = signal<Record<string, number>>({});
  pendingByModulo = this._pendingByModulo.asReadonly();

  // R5 — conteos desglosados por submódulo (badge en cada nav-child).
  // Claves tipo 'flota.checklists', 'inventario.salidas', etc.
  private _pendingBySubmodulo = signal<Record<string, number>>({});
  pendingBySubmodulo = this._pendingBySubmodulo.asReadonly();

  /** EG4 — cuándo corrió el último refresh completo (~20 consultas). */
  private ultimoRefreshAt = 0;
  private refrescandoSiVencido: Promise<void> | null = null;

  /**
   * EG4 — red de seguridad de la navegación: antes CADA cambio de pantalla lanzaba el refresh completo
   * (≈20 consultas, incl. `badges_modulos_app` 200–350 ms). Ahora solo si pasaron `ms` desde el último;
   * las mutaciones y el Realtime siguen llamando a `refresh()` (siempre fresco) para que el badge
   * se actualice al instante.
   */
  refrescarSiVencido(ms = 60_000): Promise<void> {
    if (this.refrescandoSiVencido) return this.refrescandoSiVencido;
    if (Date.now() - this.ultimoRefreshAt < ms) return Promise.resolve();
    this.refrescandoSiVencido = this.refresh().finally(() => { this.refrescandoSiVencido = null; });
    return this.refrescandoSiVencido;
  }

  async refresh(): Promise<void> {
    this.ultimoRefreshAt = Date.now();
    const isAdmin = this.userService.hasRole('admin');
    const checks: Promise<void>[] = [];
    // EH13 — una sola llamada trae ~13 contadores; lo que venga null (sin permiso o RPC ausente) se pide aparte como antes.
    const c = await this.cargarContadores();
    const tiene = (k: string) => c !== null && c[k] != null;
    const n = (k: string) => (c?.[k] as number) ?? 0;

    if (this.userService.hasModulo('inventario') || isAdmin) {
      // DE3/DE-07 (Ronda DE) — el badge padre de Inventario viene de la MISMA
      // fuente que usa la app (sgc.badges_modulos_app()): conduces por recibir
      // míos + requisiciones que me toca despachar. Ya NO es un conteo plano
      // de "despachado" sin filtrar (esa era la causa real de DE3).
      if (tiene('badges_inventario')) this._pendingByModulo.update((m) => ({ ...m, inventario: n('badges_inventario') })); else checks.push(this.loadBadgeInventario());
      // AU4 — material no catalogado pendiente de crear/vincular.
      if (tiene('material_no_catalogado')) this._pendingBySubmodulo.update((m) => ({ ...m, 'inventario.material_no_catalogado': n('material_no_catalogado') })); else checks.push(this.loadMaterialNoCatalogado());
      // AY13 — conduces por implementar (≥1 item libre sin vincular).
      if (tiene('conduces_por_implementar')) this._pendingBySubmodulo.update((m) => ({ ...m, 'inventario.conduces_por_implementar': n('conduces_por_implementar') })); else checks.push(this.loadConducesPorImplementar());
    }
    if (this.userService.hasModulo('compras') || isAdmin) {
      if (tiene('solicitudes_compra')) this.aplicarCuenta('compras', n('solicitudes_compra'), 'compras.ordenes'); else checks.push(this.loadCount('solicitudes_compra', 'pendiente', 'compras'));
      // CY24 Fase B — "Productos por dar de alta en Odoo" pendientes → badge en Compras.
      if (tiene('productos_por_dar_de_alta')) this._pendingBySubmodulo.update((m) => ({ ...m, 'compras.productos_pendientes': n('productos_por_dar_de_alta') })); else checks.push(this.loadProductosPorDarDeAlta());
    }
    if (this.userService.hasModulo('bitacora') || isAdmin) {
      // RLS already scopes this to the caller's own project(s) for an
      // engineer, or every despachado delivery for admin/inventario.
      if (tiene('salidas_despachadas')) this.aplicarCuenta('bitacora', n('salidas_despachadas')); else checks.push(this.loadCount('salidas_inventario', 'despachado', 'bitacora'));
    }
    if (this.userService.hasModulo('legal') || isAdmin) {
      if (tiene('aprobaciones_legales')) this.aplicarCuenta('legal', n('aprobaciones_legales'), 'legal.aprobaciones'); else checks.push(this.loadCount('aprobaciones_legales', 'pendiente', 'legal'));
    }
    if (this.userService.hasModulo('flota') || isAdmin) {
      // Flota v2: avisos operativos pendientes (bloqueos, hallazgos, pre-citas,
      // mantenimiento vencido, consumo anormal, vencimientos) -> badge en Flota.
      checks.push(this.loadAvisosFlota());
    }
    if (this.userService.hasModulo('direccion') || isAdmin) {
      // A4: alertas antifraude abiertas -> badge en Dirección.
      if (tiene('alertas_cuadre')) this._pendingByModulo.update((m) => ({ ...m, direccion: n('alertas_cuadre') })); else checks.push(this.loadAlertasCuadre());
    }
    if (this.userService.hasModulo('rrhh') || isAdmin) {
      if (tiene('solicitudes_ausencia')) this.aplicarCuenta('rrhh', n('solicitudes_ausencia'), 'rrhh.ausencias'); else checks.push(this.loadCount('solicitudes_ausencia', 'pendiente', 'rrhh'));
    }
    // Badge de Proyectos = alertas de clima vigentes (audiencia proyectos|bitacora)
    // + avisos de cronograma pendientes (solo proyectos|admin, Y15).
    if (this.userService.hasModulo('proyectos') || this.userService.hasModulo('bitacora') || isAdmin) {
      checks.push(this.loadProyectosBadge(this.userService.hasModulo('proyectos') || isAdmin));
    }
    // Tareas badge is per-user (tasks assigned to me that are still open),
    // not module-gated — every user can be assigned tasks.
    const userId = this.userService.profile()?.id;
    if (userId) {
      if (tiene('tareas')) this._pendingByModulo.update((m) => ({ ...m, tareas: n('tareas') })); else checks.push(this.loadTareasPendientes(userId));
      if (tiene('mensajes')) this._pendingByModulo.update((m) => ({ ...m, mensajes: n('mensajes') })); else checks.push(this.loadMensajesNoLeidos());
      // AY11 — solicitudes de movimiento pendientes (propias o, si referente, todas).
      checks.push(this.loadSolicitudesMovimiento());
      // AU1 — bandeja "Conduces por firmar" del despachante (per-user, sin gate de
      // módulo: cualquier usuario puede ser elegido despachante).
      if (tiene('conduces_por_firmar')) this._pendingByModulo.update((m) => ({ ...m, 'conduces.por_firmar': n('conduces_por_firmar') })); else checks.push(this.loadConducesPorFirmar());
    }
    // AS7 — bandeja global de requisiciones: pendientes visibles por RLS (privilegiados
    // ven todas las obras; los roles de proyecto también, sin tener módulo inventario).
    if (this.userService.puedeVerTodasRequisiciones()) {
      checks.push(this.loadRequisicionesPendientes());
    }
    // Z29 — reportes de soporte sin atender (RLS: admin ve todos; usuario, los suyos).
    if (tiene('soporte')) this._pendingByModulo.update((m) => ({ ...m, soporte: n('soporte') })); else checks.push(this.loadReportesSoporte());
    // DC7 — mensajes de WhatsApp con error/fallido en las últimas 24h → badge en
    // Tecnología › Compa en WhatsApp. Mismo gate que esa pantalla (tecnologiaGuard).
    if (this.userService.esTecnologia()) {
      checks.push(this.loadWhatsappErrores());
      checks.push(this.loadAgentesAprobacionesPendientes());
    }

    await Promise.all(checks);
  }

  /** EH13 — trae los contadores del menú en UNA llamada (RLS del usuario). null si la RPC no existe o falla. */
  private async cargarContadores(): Promise<Record<string, number | null> | null> {
    try {
      const { data, error } = await this.supabase.client.rpc('shell_contadores');
      if (error || !data || typeof data !== 'object') return null;
      return data as Record<string, number | null>;
    } catch {
      return null;
    }
  }

  private aplicarCuenta(modulo: string, total: number, submodulo?: string): void {
    this._pendingByModulo.update((m) => ({ ...m, [modulo]: total }));
    if (submodulo) this._pendingBySubmodulo.update((m) => ({ ...m, [submodulo]: total }));
  }

  private async loadCount(table: string, estado: string, modulo: string): Promise<void> {
    const { count } = await this.supabase.client
      .from(table)
      .select('id', { count: 'exact', head: true })
      .eq('estado', estado);
    this._pendingByModulo.update((m) => ({ ...m, [modulo]: count ?? 0 }));
    // P2 — las requisiciones pendientes viven bajo UNA sola clave (inventario.requisiciones,
    // ver loadRequisicionesPendientes). Se eliminó el badge duplicado en inventario.salidas:
    // Salidas ya no aprueba requisiciones (su hogar es la bandeja Requisiciones).
    // X12 — las aprobaciones legales pendientes se atienden en el submódulo Aprobaciones.
    if (table === 'aprobaciones_legales') {
      this._pendingBySubmodulo.update((m) => ({ ...m, 'legal.aprobaciones': count ?? 0 }));
    }
    // RRHH: las solicitudes de ausencia pendientes se atienden en Ausencias.
    if (table === 'solicitudes_ausencia') {
      this._pendingBySubmodulo.update((m) => ({ ...m, 'rrhh.ausencias': count ?? 0 }));
    }
    // Compras: las órdenes/solicitudes de compra pendientes se atienden en Órdenes de compra.
    if (table === 'solicitudes_compra') {
      this._pendingBySubmodulo.update((m) => ({ ...m, 'compras.ordenes': count ?? 0 }));
    }
  }

  private async loadTareasPendientes(usuarioId: string): Promise<void> {
    const { count } = await this.supabase.client
      .from('tareas')
      .select('id', { count: 'exact', head: true })
      .eq('asignado_a', usuarioId)
      .in('estado', ['pendiente', 'en_progreso']);
    this._pendingByModulo.update((m) => ({ ...m, tareas: count ?? 0 }));
  }

  private async loadAvisosFlota(): Promise<void> {
    // R5 — desglosa los avisos pendientes por tipo hacia cada submódulo, para que
    // el badge de Flota (padre) coincida con la suma de sus hijos.
    const { data } = await this.supabase.client
      .from('avisos_flota')
      .select('tipo')
      .eq('estado', 'pendiente');
    const filas = (data ?? []) as { tipo: string }[];
    // tipo → submódulo donde se atiende ese aviso.
    const mapa: Record<string, string> = {
      bloqueo_critico: 'flota.checklists',
      hallazgos: 'flota.checklists',
      mantenimiento_vencido: 'flota.mantenimientos',
      pre_cita: 'flota.mantenimientos',
      consumo_anormal: 'flota.combustible',
      // T1 — cada tipo de aviso a su submódulo real (antes caían al default flota.avisos).
      reporte_semanal: 'flota.reporte-semanal',
      conciliacion: 'flota.conciliacion',
      licencia: 'flota.avisos',
      matricula: 'flota.avisos',
      seguro: 'flota.avisos',
    };
    const sub: Record<string, number> = {
      'flota.checklists': 0,
      'flota.mantenimientos': 0,
      'flota.combustible': 0,
      'flota.reporte-semanal': 0,
      'flota.conciliacion': 0,
      'flota.avisos': 0,
    };
    for (const f of filas) {
      const key = mapa[f.tipo] ?? 'flota.avisos';
      sub[key] = (sub[key] ?? 0) + 1;
    }
    this._pendingByModulo.update((m) => ({ ...m, flota: filas.length }));
    this._pendingBySubmodulo.update((m) => ({ ...m, ...sub }));
  }

  private async loadAlertasCuadre(): Promise<void> {
    const { count } = await this.supabase.client
      .from('alertas_cuadre')
      .select('id', { count: 'exact', head: true })
      .neq('estado', 'resuelta');
    this._pendingByModulo.update((m) => ({ ...m, direccion: count ?? 0 }));
  }

  private async loadProyectosBadge(includeCronograma: boolean): Promise<void> {
    const [weatherRes, cronogramaRes] = await Promise.all([
      this.supabase.client
        .from('weather_alerts')
        .select('id', { count: 'exact', head: true })
        .eq('vigente', true),
      includeCronograma
        ? this.supabase.client
            .from('avisos_proyecto')
            .select('id', { count: 'exact', head: true })
            .eq('estado', 'pendiente')
            .in('tipo', ['cronograma_por_iniciar', 'cronograma_por_vencer', 'cronograma_atrasada'])
        : Promise.resolve({ count: 0 } as { count: number | null }),
    ]);
    const total = (weatherRes.count ?? 0) + (cronogramaRes.count ?? 0);
    this._pendingByModulo.update((m) => ({ ...m, proyectos: total }));
  }

  /** Z29 — reportes de soporte no resueltos → badge en "Soporte". */
  private async loadReportesSoporte(): Promise<void> {
    const { count } = await this.supabase.client
      .from('reportes_usuario')
      .select('id', { count: 'exact', head: true })
      .neq('estado', 'resuelto');
    this._pendingByModulo.update((m) => ({ ...m, soporte: count ?? 0 }));
  }

  private async loadMensajesNoLeidos(): Promise<void> {
    const { data } = await this.supabase.client.rpc('contar_mensajes_no_leidos');
    this._pendingByModulo.update((m) => ({ ...m, mensajes: (data as number) ?? 0 }));
  }

  /** AU1 — conduces pendientes de la firma del despachante (usuario actual). */
  private async loadConducesPorFirmar(): Promise<void> {
    const { data } = await this.supabase.client.rpc('mis_conduces_por_firmar_count');
    this._pendingByModulo.update((m) => ({ ...m, 'conduces.por_firmar': (data as number) ?? 0 }));
  }

  /** AU4 — material no catalogado pendiente de crear/vincular → badge en Inventario. */
  private async loadMaterialNoCatalogado(): Promise<void> {
    const { data } = await this.supabase.client.rpc('material_no_catalogado_pendientes_count');
    this._pendingBySubmodulo.update((m) => ({ ...m, 'inventario.material_no_catalogado': (data as number) ?? 0 }));
  }

  /** AY13 — conduces por implementar (≥1 item libre sin vincular) → badge en Inventario. */
  private async loadConducesPorImplementar(): Promise<void> {
    const { data } = await this.supabase.client.rpc('conduces_por_implementar_count');
    this._pendingBySubmodulo.update((m) => ({ ...m, 'inventario.conduces_por_implementar': (data as number) ?? 0 }));
  }

  /** CY24 Fase B — productos de una OC sin equivalente en Odoo → badge en Compras. */
  private async loadProductosPorDarDeAlta(): Promise<void> {
    const { data } = await this.supabase.client.rpc('productos_por_dar_de_alta_count');
    this._pendingBySubmodulo.update((m) => ({ ...m, 'compras.productos_pendientes': (data as number) ?? 0 }));
  }

  /** DE3/DE-07 (Ronda DE) — fuente única del badge de Inventario (ver F4,
   *  docs/de-f0-verificacion.md). 0 filas = sin pendientes = sin badge. */
  private async loadBadgeInventario(): Promise<void> {
    const { data } = await this.supabase.client.rpc('badges_modulos_app');
    const fila = ((data ?? []) as { modulo: string; total: number }[]).find((f) => f.modulo === 'inventario');
    this._pendingByModulo.update((m) => ({ ...m, inventario: fila?.total ?? 0 }));
  }

  /** AS7 — requisiciones pendientes visibles (RLS) → badge en la bandeja global. */
  private async loadRequisicionesPendientes(): Promise<void> {
    const { count } = await this.supabase.client
      .from('solicitudes_material')
      .select('id', { count: 'exact', head: true })
      .eq('estado', 'pendiente');
    this._pendingBySubmodulo.update((m) => ({ ...m, 'inventario.requisiciones': count ?? 0 }));
  }

  /** DC7 — mensajes de WhatsApp con estado error/fallido en las últimas 24h →
   *  badge en Tecnología › Compa en WhatsApp. */
  private async loadWhatsappErrores(): Promise<void> {
    const desde = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
    const { count } = await this.supabase.client
      .from('whatsapp_mensajes')
      .select('id', { count: 'exact', head: true })
      .in('estado', ['error', 'fallido'])
      .gte('creado_en', desde);
    this._pendingBySubmodulo.update((m) => ({ ...m, 'tecnologia.whatsapp': count ?? 0 }));
  }

  /** F5 (ronda DF) — propuestas del Escriba (Nivel 3) esperando tu OK →
   *  badge en Tecnología › Agentes. */
  private async loadAgentesAprobacionesPendientes(): Promise<void> {
    const { count } = await this.supabase.client
      .from('agente_aprobaciones')
      .select('id', { count: 'exact', head: true })
      .eq('estado', 'pendiente');
    this._pendingBySubmodulo.update((m) => ({ ...m, 'tecnologia.agentes': count ?? 0 }));
  }

  /** AY11 — solicitudes de movimiento pendientes → badge en el nav. */
  private async loadSolicitudesMovimiento(): Promise<void> {
    const { data } = await this.supabase.client.rpc('solicitudes_movimiento_pendientes_count');
    this._pendingByModulo.update((m) => ({ ...m, 'solicitudes_movimiento': (data as number) ?? 0 }));
  }

  clear(): void {
    this._pendingByModulo.set({});
    this._pendingBySubmodulo.set({});
  }
}
