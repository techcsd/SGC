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

  /** ¿Puede gestionar contratos? Lo decide el servidor (misma regla que las RPC): aquí no se replica la lista de roles. */
  async esGestor(): Promise<boolean> {
    const { data, error } = await this.supabase.client.rpc('alquiler_gestor');
    if (error) throw new Error(error.message);
    return data === true;
  }

  /** Personal activo de la empresa que se puede poner como operador de un contrato. */
  async personal(): Promise<{ id: string; nombre: string }[]> {
    const { data, error } = await this.supabase.client.rpc('directorio_usuarios');
    if (error) throw new Error(error.message);
    return (data ?? []) as { id: string; nombre: string }[];
  }

  async asignarOperador(contratoId: string, usuarioId: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('alquiler_persona_asignar', {
      p_contrato: contratoId, p_usuario: usuarioId, p_papel: 'operador', p_externo: false,
    });
    if (error) throw new Error(error.message);
  }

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

  /** El supervisor del contrato confirma que el día es correcto. */
  async confirmar(id: string): Promise<void> {
    const { error } = await this.supabase.client.rpc('alquiler_reporte_confirmar', { p_id: id });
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

  // ── Registro desde la web (mismo flujo que la app: foto → IA lee → la persona confirma → el servidor calcula) ──

  /** Reduce la foto (lado mayor 1600 px, JPEG 0.82): las del celular pesan varios MB y la IA no necesita más. */
  async comprimirFoto(file: File): Promise<Blob> {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const c = document.createElement('canvas');
    c.width = Math.round(bmp.width * k);
    c.height = Math.round(bmp.height * k);
    c.getContext('2d')?.drawImage(bmp, 0, 0, c.width, c.height);
    bmp.close();
    return await new Promise<Blob>((ok, no) => c.toBlob((b) => (b ? ok(b) : no(new Error('No se pudo leer la foto'))), 'image/jpeg', 0.82));
  }

  /** Foto del horómetro → edge `alquiler-leer-horometro`. null si falla: la persona escribe el número a mano. */
  async leerHorometro(foto: Blob, contratoId: string): Promise<{ horometro: number | null; confianza: number } | null> {
    try {
      const data = await new Promise<string>((ok, no) => {
        const r = new FileReader();
        r.onload = () => ok(String(r.result).split(',')[1] ?? '');
        r.onerror = () => no(r.error);
        r.readAsDataURL(foto);
      });
      const { data: r, error } = await this.supabase.client.functions.invoke('alquiler-leer-horometro', {
        body: { imagen: { data, mime: 'image/jpeg' }, contrato_id: contratoId },
      });
      if (error || !r || r.ok === false) return null;
      const h = r.horometro === null || r.horometro === undefined ? null : Number(r.horometro);
      return { horometro: h !== null && Number.isFinite(h) ? h : null, confianza: Number(r.confianza ?? 0) };
    } catch {
      return null;
    }
  }

  private async subir(contratoId: string, fecha: string, tipo: 'lectura' | 'horometro' | 'conduce' | 'talonario', foto: Blob): Promise<string> {
    const path = `${contratoId}/${fecha}/${tipo}-${crypto.randomUUID()}.jpg`;
    const { error } = await this.supabase.client.storage.from('alquiler').upload(path, foto, { contentType: 'image/jpeg' });
    if (error) throw new Error(error.message);
    return path;
  }

  /** Lectura del horómetro por foto + motivo. El servidor calcula las horas del día y actualiza la máquina en Flota. */
  async registrarLectura(i: { contratoId: string; fecha: string; motivo: AlquilerLectura['motivo']; horometro: number; foto: Blob; ia: { horometro: number | null; confianza: number } | null; momento?: string | null }): Promise<{ horas_dia: number }> {
    const path = await this.subir(i.contratoId, i.fecha, 'lectura', i.foto);
    const { data, error } = await this.supabase.client.rpc('alquiler_lectura_registrar', {
      p_client_uuid: crypto.randomUUID(), p_contrato: i.contratoId, p_motivo: i.motivo, p_horometro: i.horometro, p_foto_path: path,
      p_horometro_ia: i.ia?.horometro ?? null, p_confianza_ia: i.ia?.confianza ?? null, p_momento: i.momento ?? null,
    });
    if (error) throw new Error(error.message);
    return data as { horas_dia: number };
  }

  /** Combustible: galones + (opcional) foto del horómetro y foto del conduce. Con horómetro también cuenta como lectura. */
  async registrarCombustible(i: {
    contratoId: string; fecha: string; galones: number; pagadoPor: 'cliente' | 'csd'; nota: string;
    horometro: number | null; fotoHorometro: Blob | null; fotoConduce: Blob | null; ia: { horometro: number | null; confianza: number } | null;
  }): Promise<void> {
    const fh = i.fotoHorometro ? await this.subir(i.contratoId, i.fecha, 'horometro', i.fotoHorometro) : null;
    const fc = i.fotoConduce ? await this.subir(i.contratoId, i.fecha, 'conduce', i.fotoConduce) : null;
    const { error } = await this.supabase.client.rpc('alquiler_combustible_registrar', {
      p_contrato: i.contratoId, p_fecha: i.fecha, p_galones: i.galones, p_pagado_por: i.pagadoPor, p_foto_path: fc, p_nota: i.nota.trim() || null,
      p_foto_horometro_path: fh, p_horometro: i.horometro, p_client_uuid: crypto.randomUUID(),
      p_horometro_ia: i.ia?.horometro ?? null, p_confianza_ia: i.ia?.confianza ?? null,
    });
    if (error) throw new Error(error.message);
  }

  /** Reporte del día a mano (talonario). Corregir el día = guardar otra vez la misma fecha. */
  async guardarReporte(r: {
    contratoId: string; fecha: string; horaInicio: string; horaFin: string; almuerzoMin: number; horometroInicio: number; horometroFin: number;
    queHizo: string; talonarioNumero: string; galones: number | null; motivoExceso: string; foto: Blob | null;
  }): Promise<void> {
    const path = r.foto ? await this.subir(r.contratoId, r.fecha, 'talonario', r.foto) : null;
    const { error } = await this.supabase.client.rpc('alquiler_reporte_guardar', {
      p_client_uuid: crypto.randomUUID(), p_contrato: r.contratoId, p_fecha: r.fecha, p_hora_inicio: r.horaInicio, p_hora_fin: r.horaFin,
      p_almuerzo_min: r.almuerzoMin, p_horometro_inicio: r.horometroInicio, p_horometro_fin: r.horometroFin, p_que_hizo: r.queHizo.trim(),
      p_talonario_numero: r.talonarioNumero.trim() || null, p_talonario_foto_path: path, p_galones: r.galones, p_motivo_exceso: r.motivoExceso.trim() || null,
    });
    if (error) throw new Error(error.message);
  }
}
