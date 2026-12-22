import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';

/** EM10 — Alquiler de maquinaria. Las escrituras van por RPC (el servidor valida y calcula). */
export interface AlquilerCliente { id: string; nombre: string; rnc: string | null; telefono: string | null }

export interface AlquilerContrato {
  id: string;
  codigo: string;
  vehiculo_id: string;
  cliente_id: string;
  obra_cliente: string | null;
  desde: string;
  hasta: string | null;
  opera: 'csd' | 'cliente' | 'ambos';
  tarifa_hora: number;
  minimo_horas: number | null;
  minimo_periodo: 'dia' | 'mes' | null;
  combustible_a_cargo: 'cliente' | 'csd';
  horometro_entrega: number;
  horometro_devolucion: number | null;
  estado: 'activo' | 'cerrado' | 'anulado';
  cliente?: { nombre: string } | null;
  vehiculo?: { placa: string | null; tipo: string; marca?: string | null; modelo?: string | null } | null;
}

export interface AlquilerReporte {
  id: string;
  contrato_id: string;
  fecha: string;
  hora_inicio: string;
  hora_fin: string;
  almuerzo_min: number;
  horometro_inicio: number;
  horometro_fin: number;
  horas_horometro: number;
  que_hizo: string;
  talonario_numero: string | null;
  talonario_foto_path: string | null;
  galones: number | null;
  estado: 'por_revisar' | 'aprobado' | 'devuelto';
  nota_revision: string | null;
  confirmado_por_supervisor: string | null;
  reportado?: { nombre: string } | null;
}

export interface AlquilerEstadoCuenta {
  contrato: string;
  desde: string;
  hasta: string;
  dias: { fecha: string; horas: number; talonario: string | null; que_hizo: string }[];
  horas: number;
  minimo_horas: number | null;
  minimo_periodo: 'dia' | 'mes' | null;
  horas_facturables: number;
  tarifa_hora: number;
  total: number;
  galones: number;
  galones_por_hora: number | null;
  pendientes_de_aprobar: number;
}

/** Hotfix — horas de uso calculadas desde las fotos del horómetro (por día, semana y mes). */
export interface AlquilerUso {
  contrato_id: string;
  codigo: string;
  estado_hoy: 'trabajando' | 'en_pausa' | 'termino' | 'sin_reporte';
  ultima_lectura: { momento: string; motivo: string; horometro: number } | null;
  horas_hoy: number;
  horas_semana: number;
  horas_mes: number;
  promedio_30d: number;
  galones_mes: number;
  dias_por_revisar: number;
  semanas: { desde: string; horas: number; dias: number }[];
  meses: { desde: string; horas: number; dias: number }[];
}

export interface AlquilerLectura {
  id: string; fecha: string; momento: string;
  motivo: 'inicio_dia' | 'pausa_comida' | 'pausa' | 'reanudar' | 'fin_jornada' | 'combustible';
  horometro: number; horometro_ia: number | null; confianza_ia: number | null; foto_path: string | null; por: string | null;
}

export interface NuevoContrato {
  vehiculo_id: string;
  cliente_id: string;
  obra_cliente: string;
  desde: string;
  hasta: string | null;
  opera: 'csd' | 'cliente' | 'ambos';
  tarifa_hora: number;
  minimo_horas: number | null;
  minimo_periodo: 'dia' | 'mes' | null;
  combustible_a_cargo: 'cliente' | 'csd';
  horometro_entrega: number;
  notas: string | null;
}

@Injectable({ providedIn: 'root' })
export class AlquilerService {
  private supabase = inject(SupabaseService);

  async contratos(): Promise<AlquilerContrato[]> {
    const { data, error } = await this.supabase.client
      .from('alquiler_contratos')
      .select('*, cliente:clientes(nombre), vehiculo:vehiculos(placa, tipo, marca, modelo)')
      .order('created_at', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as AlquilerContrato[];
  }

  async reportes(contratoId: string): Promise<AlquilerReporte[]> {
    const { data, error } = await this.supabase.client
      .from('alquiler_reportes_diarios')
      .select('*, reportado:usuarios!alquiler_reportes_diarios_reportado_por_fkey(nombre)')
      .eq('contrato_id', contratoId)
      .order('fecha', { ascending: false })
      .limit(120);
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as AlquilerReporte[];
  }

  async uso(contratoId: string): Promise<AlquilerUso | null> {
    const { data, error } = await this.supabase.client.rpc('alquiler_horas_resumen', { p_contrato: contratoId, p_dias: 90 });
    if (error) throw new Error(error.message);
    return ((data as AlquilerUso[] | null) ?? [])[0] ?? null;
  }

  async lecturas(contratoId: string): Promise<AlquilerLectura[]> {
    const { data, error } = await this.supabase.client.rpc('alquiler_lecturas_de', { p_contrato: contratoId, p_dias: 7 });
    if (error) throw new Error(error.message);
    return (data as AlquilerLectura[] | null) ?? [];
  }

  async clientes(): Promise<AlquilerCliente[]> {
    const { data, error } = await this.supabase.client.from('clientes').select('id, nombre, rnc, telefono').eq('activo', true).order('nombre');
    if (error) throw new Error(error.message);
    return (data ?? []) as AlquilerCliente[];
  }

  async guardarCliente(nombre: string, rnc: string | null, telefono: string | null): Promise<string> {
    const { data, error } = await this.supabase.client.rpc('alquiler_cliente_guardar', {
      p_id: null, p_nombre: nombre, p_rnc: rnc, p_telefono: telefono,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  /** Máquinas que se pueden alquilar: activas, sin contrato. */
  async maquinasDisponibles(): Promise<{ id: string; placa: string | null; tipo: string; marca: string | null; modelo: string | null }[]> {
    const { data, error } = await this.supabase.client
      .from('vehiculos').select('id, placa, tipo, marca, modelo').eq('activo', true).eq('estado', 'activo').order('placa');
    if (error) throw new Error(error.message);
    return (data ?? []) as never;
  }

  async crearContrato(c: NuevoContrato): Promise<string> {
    const { data, error } = await this.supabase.client.rpc('alquiler_contrato_crear', {
      p_vehiculo_id: c.vehiculo_id, p_cliente_id: c.cliente_id, p_obra_cliente: c.obra_cliente, p_desde: c.desde, p_hasta: c.hasta,
      p_opera: c.opera, p_tarifa_hora: c.tarifa_hora, p_minimo_horas: c.minimo_horas, p_minimo_periodo: c.minimo_periodo,
      p_combustible_a_cargo: c.combustible_a_cargo, p_horometro_entrega: c.horometro_entrega, p_notas: c.notas,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  async cerrarContrato(id: string, horometro: number, fecha: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('alquiler_contrato_cerrar', {
      p_id: id, p_horometro_devolucion: horometro, p_fecha: fecha,
    });
    if (error) throw new Error(error.message);
  }

  async revisar(id: string, estado: 'aprobado' | 'devuelto', nota: string | null): Promise<void> {
    const { error } = await this.supabase.client.rpc('alquiler_reporte_revisar', { p_id: id, p_estado: estado, p_nota: nota });
    if (error) throw new Error(error.message);
  }

  async estadoCuenta(contratoId: string, desde: string, hasta: string): Promise<AlquilerEstadoCuenta> {
    const { data, error } = await this.supabase.client.rpc('alquiler_estado_cuenta', { p_contrato: contratoId, p_desde: desde, p_hasta: hasta });
    if (error) throw new Error(error.message);
    return data as AlquilerEstadoCuenta;
  }

  async personas(contratoId: string): Promise<{ usuario_id: string; papel: string; externo: boolean; activo: boolean; usuario: { nombre: string; email: string } | null }[]> {
    const { data, error } = await this.supabase.client
      .from('alquiler_contrato_personas')
      .select('usuario_id, papel, externo, activo, usuario:usuarios(nombre, email)')
      .eq('contrato_id', contratoId);
    if (error) throw new Error(error.message);
    return (data ?? []) as never;
  }

  /** Crea la persona externa (edge con service role) y la asigna al contrato. Devuelve el usuario con el que entra. */
  async crearExterno(p: { contratoId: string; nombre: string; telefono: string; correo: string; password: string; papel: 'operador' | 'supervisor' }): Promise<string> {
    const { data, error } = await this.supabase.client.functions.invoke('alquiler-crear-externo', { body: p });
    if (error) {
      let msg = error.message;
      try { const j = await (error as { context?: Response }).context?.json(); if (j?.error) msg = j.error; } catch { /* mensaje genérico */ }
      throw new Error(msg);
    }
    return (data as { usuario: string }).usuario;
  }

  /** URL firmada (10 min) de la foto del talonario. */
  async fotoTalonario(path: string): Promise<string | null> {
    const { data } = await this.supabase.client.storage.from('alquiler').createSignedUrl(path, 600);
    return data?.signedUrl ?? null;
  }
}
