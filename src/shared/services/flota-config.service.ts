import { Injectable, inject, signal } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/**
 * Umbrales configurables de Flota (tabla clave/valor `sgc.flota_config`).
 * Se carga una sola vez (lazy, cacheado). Si la tabla está vacía o no responde
 * se conservan los DEFAULTS, de modo que el comportamiento sea idéntico al
 * hardcodeo previo.
 */
@Injectable({ providedIn: 'root' })
export class FlotaConfigService {
  private supabase = inject(SupabaseService);

  // Defaults seguros (== a los literales que reemplazan).
  umbralConsumoPct = signal(20); // % bajo el promedio que dispara alerta de consumo
  umbralPrecitaKm = signal(500); // km restantes para sugerir pre-cita de mantenimiento
  umbralPrecitaHoras = signal(25); // horas restantes para sugerir pre-cita (horómetro)
  umbralLicenciaDias = signal(90); // C6 — 3 meses antes del vencimiento de licencia (configurable en flota_config.umbral_licencia_dias)
  rendimientoMinimoKmGal = signal(10); // U10 — piso absoluto de coherencia de consumo (km/gal)
  umbralPorVencerDias = signal(30); // X1 — ventana "por vencer" (amarillo) de licencia/matrícula/seguro
  // AD7 — calibración de rendimiento.
  distMinKm = signal(50); // km mínimos entre echadas para medir rendimiento
  distMinHoras = signal(3); // horas mínimas (equipos por horas)
  rendimientoMaximoKmGal = signal(35); // techo absoluto (arriba = error/echada saltada)
  umbralAnormalPct = signal(40); // desviación ± del baseline que marca "anormal"
  minRegistrosBaseline = signal(3); // echadas plausibles mínimas para confiar el promedio propio
  // AW3 — topes de capacidad de tanque por clase (galones, aproximados con holgura).
  capMotocicleta = signal(6);
  capAutomovil = signal(25);
  capSuv = signal(45);
  capPickup = signal(45);
  capCamion = signal(120);
  capPesado = signal(250);
  capDefault = signal(80);
  capNoVehiculo = signal(500); // echada a depósito/planta/bidones (no vehículo)
  margenBloqueo = signal(1.15); // bloqueo duro: galones > cap × este factor
  margenAlerta = signal(0.85);  // confirmación: galones > cap × este factor
  precioGalMin = signal(100);   // banda de precio RD$/galón
  precioGalMax = signal(600);
  // BK5 — tolerancias del matching de la conciliación de combustible.
  conciliacionDiasTol = signal(2);    // días de diferencia aceptados factura↔registro
  conciliacionGalTol = signal(0.5);   // galones de diferencia aceptados
  conciliacionMontoTol = signal(50);  // RD$ de diferencia aceptados

  private loaded = false;

  constructor() {
    // Best-effort: nunca romper la UI por un fallo de config.
    void this.load();
  }

  /** Lee todas las filas una sola vez y setea los signals (ignora NaN). */
  /** CE13 — fuerza un recargado de los umbrales (tras guardar/restaurar). */
  async recargar(): Promise<void> {
    this.loaded = false;
    await this.load();
  }

  async load(): Promise<void> {
    if (this.loaded) return;
    this.loaded = true;
    try {
      const { data, error } = await this.supabase.client
        .from('flota_config')
        .select('clave, valor');
      if (error) throw new Error(error.message);
      for (const row of data ?? []) {
        const n = Number((row as { valor: string }).valor);
        if (!Number.isFinite(n)) continue;
        switch ((row as { clave: string }).clave) {
          case 'umbral_consumo_pct':
            this.umbralConsumoPct.set(n);
            break;
          case 'umbral_precita_km':
            this.umbralPrecitaKm.set(n);
            break;
          case 'umbral_precita_horas':
            this.umbralPrecitaHoras.set(n);
            break;
          case 'umbral_licencia_dias':
            this.umbralLicenciaDias.set(n);
            break;
          case 'rendimiento_minimo_km_gal':
            this.rendimientoMinimoKmGal.set(n);
            break;
          case 'umbral_por_vencer_licencia':
            // Los 3 documentos comparten el mismo umbral en la UI; toma cualquiera.
            this.umbralPorVencerDias.set(n);
            break;
          case 'dist_min_km':
            this.distMinKm.set(n);
            break;
          case 'dist_min_horas':
            this.distMinHoras.set(n);
            break;
          case 'rendimiento_maximo_km_gal':
            this.rendimientoMaximoKmGal.set(n);
            break;
          case 'umbral_anormal_pct':
            this.umbralAnormalPct.set(n);
            break;
          case 'min_registros_baseline':
            this.minRegistrosBaseline.set(n);
            break;
          // AW3 — topes de tanque + banda de precio.
          case 'tanque_cap_motocicleta': this.capMotocicleta.set(n); break;
          case 'tanque_cap_automovil':   this.capAutomovil.set(n); break;
          case 'tanque_cap_suv':         this.capSuv.set(n); break;
          case 'tanque_cap_pickup':      this.capPickup.set(n); break;
          case 'tanque_cap_camion':      this.capCamion.set(n); break;
          case 'tanque_cap_pesado':      this.capPesado.set(n); break;
          case 'tanque_cap_default':     this.capDefault.set(n); break;
          case 'tanque_cap_no_vehiculo': this.capNoVehiculo.set(n); break;
          case 'tanque_margen_bloqueo':  this.margenBloqueo.set(n); break;
          case 'tanque_margen_alerta':   this.margenAlerta.set(n); break;
          case 'precio_gal_min':         this.precioGalMin.set(n); break;
          case 'precio_gal_max':         this.precioGalMax.set(n); break;
          // BK5 — tolerancias de conciliación.
          case 'conciliacion_dias_tolerancia':  this.conciliacionDiasTol.set(n); break;
          case 'conciliacion_gal_tolerancia':   this.conciliacionGalTol.set(n); break;
          case 'conciliacion_monto_tolerancia': this.conciliacionMontoTol.set(n); break;
        }
      }
    } catch {
      // Silencioso: se mantienen los defaults.
    }
  }

  /** X1 — set del umbral "por vencer" (admin/elevado) vía RPC; re-evalúa avisos. */
  async setUmbralPorVencer(dias: number): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_umbral_por_vencer', { p_dias: dias });
    if (error) throw new Error(error.message);
    this.umbralPorVencerDias.set(dias);
  }

  /** AD7 — set genérico de un umbral de flota (admin/flota) vía RPC set_flota_config. */
  async setConfig(clave: string, valor: number): Promise<void> {
    const { error } = await this.supabase.client.rpc('set_flota_config', {
      p_clave: clave,
      p_valor: valor,
    });
    if (error) throw new Error(error.message);
  }

  /** CE13 — guarda varios umbrales de una sola vez (una versión + un aviso a Tecnología). */
  async guardarConfig(cambios: Record<string, number>): Promise<number> {
    const { data, error } = await this.supabase.client.rpc('guardar_flota_config', { p_cambios: cambios });
    if (error) throw new Error(error.message);
    return (data as number) ?? 0;
  }

  /** CE13 — historial de versiones de umbrales (admin/flota elevado). */
  async historialUmbrales(limit = 30): Promise<FlotaConfigVersion[]> {
    const { data, error } = await this.supabase.client.rpc('flota_config_historial_listar', { p_limit: limit });
    if (error) throw new Error(error.message);
    return (data as FlotaConfigVersion[]) ?? [];
  }

  /** CE13 — restaura una versión anterior de umbrales. */
  async restaurarUmbrales(lote: string): Promise<number> {
    const { data, error } = await this.supabase.client.rpc('restaurar_flota_config', { p_lote: lote });
    if (error) throw new Error(error.message);
    return (data as number) ?? 0;
  }

  /** AD7 — recalcula el estado del histórico con las reglas/umbrales vigentes (admin). */
  async recalcularEstados(): Promise<number> {
    const { data, error } = await this.supabase.client.rpc('recalcular_estados_combustible');
    if (error) throw new Error(error.message);
    return (data as number) ?? 0;
  }
}

/** CE13 — una versión del historial de umbrales de combustible. */
export interface FlotaConfigVersion {
  lote: string;
  cambiado_at: string;
  cambiado_por_nombre: string | null;
  motivo: string | null;
  cambios: { clave: string; antes: number | null; despues: number | null }[];
}
