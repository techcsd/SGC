import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { comprimirImagen } from '../utils/comprimir-imagen.util';
import { DotacionFila } from '../utils/dotacion.util';

export interface DotacionEmpleado {
  id: string;
  nombre: string;
  apellido: string;
  cedula: string | null;
  cargo: string | null;
  activo: boolean;
}

export interface DotacionActa {
  id: string;
  empleado_id: string;
  fecha: string;
  recibido_por_nombre: string | null;
  notas: string | null;
  archivo_firmado: string | null;
  entregado?: { nombre: string } | null;
}

export interface DotacionRenglonNuevo {
  item_nombre: string;
  categoria: string | null;
  cantidad: number;
  talla: string | null;
}

const COLS = 'id, empleado_id, item_nombre, categoria, cantidad, talla, estado, asignado_en, devuelto_en, notas, acta_id, empleado:empleados(nombre, apellido, cedula, cargo, activo)';

/** EF5 — Dotación: entregas de la empresa a los empleados (sobre sgc.empleado_asignaciones, AF33). */
@Injectable({ providedIn: 'root' })
export class DotacionService {
  private supabase = inject(SupabaseService);

  /** Todo lo entregado (todas las personas). Se pagina de 1000 en 1000 para no perder filas. */
  async listarTodo(): Promise<DotacionFila[]> {
    const out: DotacionFila[] = [];
    for (let desde = 0; ; desde += 1000) {
      const { data, error } = await this.supabase.client
        .schema('sgc')
        .from('empleado_asignaciones')
        .select(COLS)
        .order('asignado_en', { ascending: false })
        .range(desde, desde + 999);
      if (error) throw new Error(error.message);
      const lote = (data ?? []) as unknown as DotacionFila[];
      out.push(...lote);
      if (lote.length < 1000) break;
    }
    return out;
  }

  async listarEmpleados(): Promise<DotacionEmpleado[]> {
    const { data, error } = await this.supabase.client
      .schema('sgc')
      .from('empleados')
      .select('id, nombre, apellido, cedula, cargo, activo')
      .order('nombre');
    if (error) throw new Error(error.message);
    return (data ?? []) as DotacionEmpleado[];
  }

  async actasDe(empleadoId: string): Promise<DotacionActa[]> {
    const { data, error } = await this.supabase.client
      .schema('sgc')
      .from('dotacion_actas')
      .select('id, empleado_id, fecha, recibido_por_nombre, notas, archivo_firmado, entregado:usuarios!dotacion_actas_entregado_por_fkey(nombre)')
      .eq('empleado_id', empleadoId)
      .order('fecha', { ascending: false });
    if (error) throw new Error(error.message);
    return (data ?? []) as unknown as DotacionActa[];
  }

  /** Registra la entrega completa (acta + renglones) en una sola transacción del servidor. */
  async registrarEntrega(empleadoId: string, items: DotacionRenglonNuevo[], fecha: string, recibidoPor: string | null, notas: string | null): Promise<string> {
    const { data, error } = await this.supabase.client.rpc('dotacion_registrar_entrega', {
      p_empleado_id: empleadoId,
      p_items: items.map((i) => ({ item_nombre: i.item_nombre, categoria: i.categoria, cantidad: i.cantidad, talla: i.talla })),
      p_notas: notas,
      p_recibido_por: recibidoPor,
      p_fecha: fecha,
    });
    if (error) throw new Error(error.message);
    return data as string;
  }

  /** Sube el escaneo del acta firmada (bucket sgc-rrhh) y lo enlaza al acta. */
  async adjuntarActaFirmada(actaId: string, empleadoId: string, file: File): Promise<string> {
    const f = file.type.startsWith('image/') ? await comprimirImagen(file, 'documento') : file;
    const safe = (f.name || 'acta').replace(/[^a-zA-Z0-9_.-]+/g, '-').slice(0, 40);
    const path = `asignaciones/${empleadoId}/acta-${crypto.randomUUID()}-${safe}`;
    const { error } = await this.supabase.client.storage.from('sgc-rrhh').upload(path, f);
    if (error) throw new Error(error.message);
    const { error: e2 } = await this.supabase.client.rpc('dotacion_acta_adjuntar', { p_acta_id: actaId, p_path: path });
    if (e2) throw new Error(e2.message);
    return path;
  }

  async urlActaFirmada(path: string): Promise<string> {
    const { data, error } = await this.supabase.client.storage.from('sgc-rrhh').createSignedUrl(path, 300);
    if (error || !data) throw new Error(error?.message ?? 'No se pudo abrir el archivo.');
    return data.signedUrl;
  }
}
