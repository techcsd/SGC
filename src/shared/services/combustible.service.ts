import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { SignedUrlCache } from './signed-url-cache.service';
import {
  RegistroCombustible,
  RegistroCombustibleFormData,
  CombustibleDerivados,
  PrecioCombustibleVigente,
  EchadaSospechosa,
} from '../models/combustible.model';
import { cleanUuid } from '../utils/uuid.util';
import { comprimirImagen } from '../utils/comprimir-imagen.util';
import { ValidacionKm } from './mantenimientos.service';

const BUCKET = 'vehiculos';

/** CW4 — fila del RPC reporte_rendimiento_vehiculos. */
export interface RendimientoVehiculoRow {
  vehiculo_id: string;
  placa: string | null;
  alias: string | null;
  medida_uso: 'km' | 'horas';
  echadas_total: number;
  echadas_usadas: number;
  echadas_excluidas_dup: number;
  total_km: number;
  total_galones: number;
  rendimiento: number | null;
  unidad: string;
  confianza: 'sin_datos' | 'baja' | 'media' | 'alta';
  baseline: number | null;
  estado_actual: string | null;
}

/** AF17 — fila del log de echadas (RPC log_combustible). */
export interface LogCombustibleRow {
  id: string;
  fecha: string;
  vehiculo_id: string | null;
  placa: string | null;
  kilometraje: number | null;
  km_anterior: number | null;
  km_recorridos: number | null;
  galones: number | null;
  monto: number | null;
  producto: string | null;
  subtipo: string | null;
  estado: string | null;
  km_alerta: boolean;
  /** CK3 — origen de la foto del recibo ('camara' | 'galeria'). */
  foto_origen?: 'camara' | 'galeria' | string;
  /** BR1 — echada aceptada sin coincidir con la asignación del vehículo (AF18). */
  sin_asignacion: boolean;
  alerta_consumo: boolean;
  registrado_por: string | null;
  registrado_nombre: string | null;
  conductor_nombre: string | null;
  es_prueba: boolean;
  created_at: string;
  /** BT1 — echada creada al importar la factura de TotalEnergies (chip IMPORTADA). */
  importada?: boolean;
  /** BT1 — la factura no traía kilometraje; queda por completar. */
  km_pendiente?: boolean;
  /** BV1 — registrada con fecha pasada bajo un permiso retroactivo. */
  retroactiva?: boolean;
  /** BY1 — normal | en_espera | aprobada | rechazada. */
  revision?: string;
}

/** BY1 — echada en espera de aprobación (pestaña "Por aprobar"). */
export interface EchadaPorAprobar {
  id: string;
  fecha: string;
  created_at: string;
  vehiculo_id: string | null;
  placa: string | null;
  vehiculo_label: string | null;
  km_anterior: number | null;
  kilometraje: number | null;
  km_recorridos: number | null;
  galones: number | null;
  monto: number | null;
  producto: string | null;
  estacion: string | null;
  registrado_por: string | null;
  registrado_nombre: string | null;
  conductor_nombre: string | null;
  km_alerta: boolean;
  alerta_consumo: boolean;
  sin_asignacion: boolean;
  retroactiva: boolean;
  motivo: string | null;
  foto_recibo_path: string | null;
  foto_tablero_path: string | null;
  foto_bomba_path: string | null;
  reenvio_de: string | null;
}

/** BQ5 — fila del historial de ediciones de una echada (auditoría). */
export interface RegistroCombustibleHistorial {
  id: string;
  registro_id: string;
  antes: Record<string, unknown> | null;
  despues: Record<string, unknown> | null;
  motivo: string | null;
  editado_por: string | null;
  editado_como_rol: string | null;
  created_at: string;
  /** Nombre embebido del editor (si PostgREST resuelve la FK a usuarios). */
  editor?: { nombre: string | null } | null;
}

/** BV1 — permiso de registro retroactivo de echadas para un usuario. */
export interface PermisoRetro {
  id: string;
  usuario_id: string;
  usuario: string;
  dias_max: number;
  vence: string;
  motivo: string | null;
  otorgado_por_nombre: string | null;
  activo: boolean;
  vigente: boolean;
  created_at: string;
}

// CF4 — campos que la edge `leer-recibo` extrae de la(s) foto(s).
export interface LecturaRecibo {
  monto: number | null;
  galones: number | null;
  precio_galon: number | null;
  producto: string | null;
  numero_recibo: string | null;
  fecha: string | null;
  hora: string | null;
  estacion: string | null;
  ncf: string | null;
  bomba: string | null;
  tarjeta_ult4: string | null;
  km: number | null;
  horas: number | null;
}

@Injectable({ providedIn: 'root' })
export class CombustibleService {
  private supabase = inject(SupabaseService);
  private cache = inject(SignedUrlCache);

  /**
   * CF4 — lee una o más fotos (recibo/tablero/bomba) con visión y devuelve los campos
   * leídos + confianza por campo. El usuario confirma antes de enviar (nunca se envía solo).
   */
  async leerRecibo(imagenes: { tipo: 'recibo' | 'tablero' | 'bomba'; data: string; mime: string }[]): Promise<{
    ok: boolean;
    error?: string;
    lectura?: LecturaRecibo;
    confianza?: Record<string, number>;
    modelo?: string;
  }> {
    const { data, error } = await this.supabase.client.functions.invoke('leer-recibo', { body: { imagenes } });
    if (error) {
      // La edge devuelve un cuerpo JSON incluso en 4xx/5xx; intenta leerlo.
      const ctx = (error as { context?: { body?: unknown } }).context;
      if (ctx?.body) {
        try {
          const parsed = typeof ctx.body === 'string' ? JSON.parse(ctx.body) : ctx.body;
          if (parsed?.error) return { ok: false, error: parsed.error };
        } catch { /* ignore */ }
      }
      return { ok: false, error: 'No se pudo leer el recibo.' };
    }
    return data as { ok: boolean; lectura?: LecturaRecibo; confianza?: Record<string, number>; modelo?: string };
  }

  /** W2 (DS-37/#60) — salud de la importación de estación y calidad de km. {} si no hay acceso. */
  async saludCombustible(): Promise<SaludCombustible | null> {
    const { data, error } = await this.supabase.client.rpc('flota_salud_combustible');
    if (error) throw new Error(error.message);
    const d = data as Partial<SaludCombustible> | null;
    return d && typeof d.registros_total === 'number' ? (d as SaludCombustible) : null;
  }

  /** CW4 — rendimiento por vehículo en un período (RPC reporte_rendimiento_vehiculos). */
  async reporteRendimiento(desde: string, hasta: string, vehiculoId: string | null = null): Promise<RendimientoVehiculoRow[]> {
    const { data, error } = await this.supabase.client.rpc('reporte_rendimiento_vehiculos', {
      p_desde: desde,
      p_hasta: hasta,
      p_vehiculo_id: vehiculoId,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as RendimientoVehiculoRow[];
  }

  async getAll(): Promise<RegistroCombustible[]> {
    const { data, error } = await this.supabase.client
      .from('registros_combustible')
      .select('*, vehiculo:vehiculos(placa,marca), conductor:conductores(nombre)')
      .order('fecha', { ascending: false })
      .order('kilometraje', { ascending: false });

    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as RegistroCombustible[];
  }

  /**
   * BZ1 — detalle completo de una echada por UN SOLO camino: el RPC `echada_detalle`
   * (SECURITY DEFINER, gate es_flota_elevado/admin/dueño). Antes leía la tabla directo
   * con embeds bajo RLS, y para quien listaba por `log_combustible` (definer) pero no
   * pasaba la RLS de la tabla, `maybeSingle()` devolvía null → "No se pudo cargar el
   * detalle". El RPC devuelve la fila + los mismos embeds (vehiculo/conductor/registrador)
   * + revisor + display + historial (nota #77).
   */
  async getById(id: string): Promise<RegistroCombustible | null> {
    const { data, error } = await this.supabase.client.rpc('echada_detalle', { p_id: id });
    if (error) throw new Error(error.message);
    return (data as unknown as RegistroCombustible) ?? null;
  }

  /**
   * AF17 — Log de echadas para admin / roles elevados: quién registró, delta de
   * km vs echada anterior, saltos fuera de umbral. Vía RPC (server filtra por rol).
   */
  async getLog(filtros?: {
    desde?: string | null;
    hasta?: string | null;
    vehiculoId?: string | null;
    usuarioId?: string | null;
  }): Promise<LogCombustibleRow[]> {
    const { data, error } = await this.supabase.client.rpc('log_combustible', {
      p_desde: filtros?.desde ?? null,
      p_hasta: filtros?.hasta ?? null,
      p_vehiculo_id: filtros?.vehiculoId ?? null,
      p_usuario_id: filtros?.usuarioId ?? null,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as LogCombustibleRow[];
  }

  /**
   * CZ1 — valida el km de la echada contra TODAS las lecturas con fecha del
   * vehículo (echadas, inspecciones, entregas, mantenimientos), igual que
   * mantenimientos (CH1). Reemplaza la comparación contra el odómetro VIVO
   * (sin fecha), que rechazaba cualquier echada retroactiva con km menor al
   * actual aunque fuera correcta para su fecha.
   */
  async validarKm(
    vehiculoId: string,
    km: number,
    fecha: string,
    forzar = false,
    motivo: string | null = null,
  ): Promise<ValidacionKm | null> {
    const { data, error } = await this.supabase.client.rpc('validar_km_vehiculo', {
      p_vehiculo: vehiculoId,
      p_km: km,
      p_fecha: fecha,
      p_forzar: forzar,
      p_motivo: motivo,
    });
    if (error) throw new Error(error.message);
    return (data ?? null) as ValidacionKm | null;
  }

  /**
   * Registra una echada v2 vía RPC (idempotente por client_uuid). Sube las 2
   * fotos obligatorias al bucket `vehiculos` (combustible/{uuid}/…) y devuelve
   * los derivados calculados en servidor + el registro ya persistido.
   */
  async registrar(
    payload: RegistroCombustibleFormData,
    recibo: File,
    tablero: File,
    opts?: { confirmado?: boolean; clientUuid?: string; kmForzar?: boolean; kmMotivo?: string },
  ): Promise<
    | { needsConfirm: true; message: string; clientUuid: string }
    | { needsConfirm?: false; registro: RegistroCombustible; derivados: CombustibleDerivados; clientUuid: string }
  > {
    // AW3 — el mismo client_uuid se reusa al confirmar (idempotente + reusa fotos).
    const clientUuid = opts?.clientUuid ?? crypto.randomUUID();

    // 1) Fotos primero: si fallan, no dejamos un registro sin evidencia.
    //    upsert por path del client_uuid → re-subir al confirmar es idempotente.
    const [reciboPath, tableroPath] = await Promise.all([
      this.uploadFoto(clientUuid, 'recibo', recibo),
      this.uploadFoto(clientUuid, 'tablero', tablero),
    ]);

    // 2) RPC: calcula precio/galón, km recorridos, rendimiento, costo/km y alerta.
    const { data, error } = await this.supabase.client.rpc('registrar_combustible_app', {
      p_client_uuid: clientUuid,
      p_vehiculo_id: cleanUuid(payload.vehiculo_id),
      p_conductor_id: cleanUuid(payload.conductor_id), // C2 — "null" de <select> → null
      p_fecha: payload.fecha,
      p_kilometraje: payload.kilometraje,
      p_galones: payload.galones,
      p_monto: payload.monto,
      p_estacion: payload.estacion,
      p_foto_recibo_path: reciboPath,
      p_foto_tablero_path: tableroPath,
      p_notas: payload.notas,
      // Z23.4 — producto/tarjeta/titular para conciliar con el reporte del proveedor.
      p_producto: payload.producto,
      p_tarjeta: payload.tarjeta,
      p_titular: payload.titular,
      p_titular_es_persona: payload.titular_es_persona,
      // AC11 — origen (estación | depósito en obra) + proyecto asociado. El
      // depósito de obra NO entra a conciliación de estación.
      p_origen: payload.origen ?? 'estacion',
      p_proyecto_id: cleanUuid(payload.proyecto_id),
      // AW3 — confirmación de valores inusuales (2º request tras el OK del usuario).
      p_confirmado: opts?.confirmado ?? false,
      // CW5 — ya lo acepta el RPC (CO15); el formulario de creación no lo mandaba.
      p_numero_recibo: payload.numero_recibo,
      // DH2 — excepción con motivo para un choque de km entre fechas distintas.
      p_km_forzar: opts?.kmForzar ?? false,
      p_km_motivo: opts?.kmMotivo ?? null,
    });
    if (error) throw new Error(error.message);
    const derivados = data as unknown as CombustibleDerivados;

    // AW3 — el servidor pide confirmar un valor inusual: aún no insertó nada.
    if (derivados?.needs_confirm) {
      return {
        needsConfirm: true,
        message: derivados.confirm_message ?? '¿Confirmas la cantidad de galones?',
        clientUuid,
      };
    }

    // AA20 — subtipo (regular|premium) vía helper (no rompe la firma del RPC
    // compartido con la app). No bloquea el guardado si falla.
    if (payload.subtipo) {
      try {
        await this.supabase.client.rpc('set_echada_subtipo', {
          p_id: derivados.id,
          p_subtipo: payload.subtipo,
        });
      } catch { /* el subtipo es opcional; no romper el flujo */ }
    }

    // 3) El row completo (con joins) para la lista.
    const { data: row, error: rowErr } = await this.supabase.client
      .from('registros_combustible')
      .select('*, vehiculo:vehiculos(placa,marca), conductor:conductores(nombre)')
      .eq('id', derivados.id)
      .single();
    if (rowErr) throw new Error(rowErr.message);

    return { registro: row as unknown as RegistroCombustible, derivados, clientUuid };
  }

  /** AW3 — echadas sospechosas para el panel de saneamiento (solo admin). */
  async echadasSospechosas(): Promise<EchadaSospechosa[]> {
    const { data, error } = await this.supabase.client.rpc('echadas_sospechosas');
    if (error) throw new Error(error.message);
    return (data ?? []) as EchadaSospechosa[];
  }

  /**
   * AW3 — sanea una echada (corregir | invalidar | revalidar), con traza. El
   * servidor conserva el valor original y recalcula promedios/estados (admin).
   */
  async sanearEchada(
    id: string,
    accion: 'corregir' | 'invalidar' | 'revalidar',
    campos?: { galones?: number | null; monto?: number | null; kilometraje?: number | null; motivo?: string | null },
  ): Promise<void> {
    const { error } = await this.supabase.client.rpc('sanear_echada', {
      p_id: id,
      p_accion: accion,
      p_galones: campos?.galones ?? null,
      p_monto: campos?.monto ?? null,
      p_kilometraje: campos?.kilometraje ?? null,
      p_motivo: campos?.motivo ?? null,
    });
    if (error) throw new Error(error.message);
  }

  /**
   * BQ5 — edición de una echada por flota-elevado (gate en el RPC). Envía SOLO
   * los campos cambiados en `p_cambios` (whitelist server: vehiculo_id, estacion,
   * fecha, galones, monto, kilometraje, producto). El servidor recalcula
   * precio/km_recorridos/rendimiento de esta echada y la siguiente, y deja traza.
   */
  async editarEchada(
    id: string,
    cambios: Record<string, unknown>,
    motivo: string,
  ): Promise<RegistroCombustible> {
    const { data, error } = await this.supabase.client.rpc('editar_echada', {
      p_id: id,
      p_cambios: cambios,
      p_motivo: motivo,
    });
    if (error) throw new Error(error.message);
    return data as unknown as RegistroCombustible;
  }

  /**
   * CC6 — fija/actualiza el Nº de recibo del ticket (para cruzar por recibo en la
   * conciliación). Es una anotación (no afecta cálculos derivados) → update directo
   * (permitido en este servicio por el lint BZ1; RLS deja escribir a flota-elevado/dueño).
   */
  async setNumeroRecibo(id: string, numeroRecibo: string | null): Promise<void> {
    const { error } = await this.supabase.client
      .from('registros_combustible')
      .update({ numero_recibo: (numeroRecibo ?? '').trim() || null })
      .eq('id', id);
    if (error) throw new Error(error.message);
  }

  /** BQ5 — historial de ediciones de una echada (más reciente primero). */
  async historialEchada(id: string): Promise<RegistroCombustibleHistorial[]> {
    const { data, error } = await this.supabase.client
      .from('registros_combustible_historial')
      .select('id, registro_id, antes, despues, motivo, editado_por, editado_como_rol, created_at, editor:usuarios(nombre)')
      .eq('registro_id', id)
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as RegistroCombustibleHistorial[];
  }

  // ── BY1 — zona de espera / aprobación de echadas ────────────────────────────
  async echadasPorAprobar(vehiculoId?: string | null, usuarioId?: string | null): Promise<EchadaPorAprobar[]> {
    const { data, error } = await this.supabase.client.rpc('echadas_por_aprobar', {
      p_vehiculo_id: vehiculoId ?? null, p_usuario_id: usuarioId ?? null,
    });
    if (error) throw new Error(error.message);
    return (data ?? []) as EchadaPorAprobar[];
  }

  async aprobarEchada(id: string, nota?: string | null, correccion?: Record<string, unknown> | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('aprobar_echada', {
      p_id: id, p_nota: nota ?? null, p_correccion: correccion ?? null,
    });
    if (error) throw new Error(error.message);
  }

  async rechazarEchada(id: string, motivo: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('rechazar_echada', { p_id: id, p_motivo: motivo });
    if (error) throw new Error(error.message);
  }

  async reenviarEchada(original: string, datos: Record<string, unknown>): Promise<unknown> {
    const { data, error } = await this.supabase.client.rpc('reenviar_echada', { p_original: original, p_datos: datos });
    if (error) throw new Error(error.message);
    return data;
  }

  /** AA20 — precios oficiales vigentes (RD$/galón) por producto canónico. */
  async getPreciosVigentes(): Promise<PrecioCombustibleVigente[]> {
    const { data, error } = await this.supabase.client.rpc('precios_combustible_vigentes');
    if (error) return [];
    return (data ?? []) as PrecioCombustibleVigente[];
  }

  /**
   * Override MANUAL del precio vigente (admin/flota). Útil cuando el MICM publica
   * con rezago. Fija el precio con fecha de hoy → pasa a ser el vigente.
   */
  async setPrecio(producto: string, precio: number): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_precio_combustible', {
      p_producto: producto,
      p_precio: precio,
    });
    if (error) throw new Error(error.message);
  }

  // ── BV1 — permisos de registro retroactivo de echadas (flota-elevado/admin) ──
  async listarPermisosRetro(): Promise<PermisoRetro[]> {
    const { data, error } = await this.supabase.client.rpc('permisos_combustible_retro_listar', { p_solo_activos: true });
    if (error) throw new Error(error.message);
    return (data ?? []) as PermisoRetro[];
  }
  async otorgarPermisoRetro(usuarioId: string, diasMax: number, vence: string, motivo: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('otorgar_permiso_combustible_retro', {
      p_usuario_id: usuarioId,
      p_dias_max: diasMax,
      p_vence: vence,
      p_motivo: motivo,
    });
    if (error) throw new Error(error.message);
  }
  async revocarPermisoRetro(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('revocar_permiso_combustible_retro', { p_id: id });
    if (error) throw new Error(error.message);
  }

  /** Sube una foto (recibo|tablero) y devuelve su storage path. */
  private async uploadFoto(clientUuid: string, slot: string, file: File): Promise<string> {
    file = await comprimirImagen(file, 'evidencia');
    const path = `combustible/${clientUuid}/${slot}.jpg`;
    const { error } = await this.supabase.client.storage
      .from(BUCKET)
      .upload(path, file, { upsert: true, contentType: file.type || 'image/jpeg' });
    if (error) throw new Error(`No se pudo subir la foto (${slot}): ${error.message}`);
    return path;
  }

  /** Email (no bloqueante) a Flota cuando se detecta consumo anormal. */
  async notificarConsumoAnormal(r: RegistroCombustible): Promise<void> {
    try {
      await this.supabase.client.functions.invoke('notificar-flota', {
        body: {
          tipo: 'consumo_anormal',
          titulo: 'Consumo anormal de combustible',
          detalleHtml: `<p>Rendimiento registrado: <strong>${r.rendimiento_km_gal} km/gal</strong>. Posible fuga, problema mecánico o combustible desviado.</p>`,
          vehiculo: r.vehiculo?.placa,
          conductor: r.conductor?.nombre,
        },
      });
    } catch {
      /* el email nunca bloquea el flujo */
    }
  }

  /** Resuelve un storage path a una URL firmada temporal (null si falla). */
  async getFotoUrl(path: string | null): Promise<string | null> {
    if (!path) return null;
    return this.cache.signed(BUCKET, path);
  }
}

/** W2 (DS-37) — resultado de flota_salud_combustible(). */
export interface SaludCombustible {
  registros_total: number;
  km_pendiente_pct: number;
  importadas_total: number;
  ultima_importada: string | null;
  dias_sin_importar: number | null;
  importacion_caida: boolean;
  registros_ultimos_30d: number;
  /** ED10 — opcionales: una BD aún sin la migración no los trae. */
  importacion_esperada?: boolean;
  ultima_registrada?: string | null;
  dias_sin_registrar?: number | null;
  registro_caido?: boolean;
}
