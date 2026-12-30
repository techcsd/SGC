import { Injectable, inject } from '@angular/core';
import { SupabaseService } from '../../app/core/services/supabase.service';
import { DriveSugerencias, IngresoDetalle, IngresoItemEstado, IngresoResumen } from '../models/rrhh-ingreso.model';

/** EO2 — RRHH › Ingreso. Todas las escrituras pasan por RPC (el permiso se decide en el servidor). */
@Injectable({ providedIn: 'root' })
export class RrhhIngresoService {
  private supabase = inject(SupabaseService);

  /** `empleadoId` nulo = el ingreso de quien está en sesión. */
  detalle(empleadoId: string | null): Promise<IngresoDetalle> {
    return this.rpc<IngresoDetalle>('rrhh_ingreso_detalle', { p_empleado: empleadoId });
  }

  marcar(itemId: string, estado: IngresoItemEstado, documentoId: string | null = null): Promise<IngresoDetalle> {
    return this.rpc<IngresoDetalle>('rrhh_ingreso_marcar', { p_item: itemId, p_estado: estado, p_documento_id: documentoId, p_nota: null });
  }

  listar(incluirCompletados: boolean): Promise<IngresoResumen[]> {
    return this.rpc<IngresoResumen[]>('rrhh_ingresos_listar', { p_incluir_completados: incluirCompletados });
  }

  iniciar(empleadoId: string): Promise<IngresoDetalle> {
    return this.rpc<IngresoDetalle>('rrhh_ingreso_iniciar', { p_empleado: empleadoId });
  }

  pedirDrive(empleadoId: string, carpetas: string[]): Promise<string> {
    return this.rpc<string>('rrhh_ingreso_pedir_drive', { p_empleado: empleadoId, p_carpetas: carpetas });
  }

  /** Solo sugiere (no comparte nada). Cualquier fallo se muestra como «Drive no conectado». */
  async sugerenciasDrive(empleadoId: string): Promise<DriveSugerencias> {
    const { data, error } = await this.supabase.client.functions.invoke('rrhh-drive-sugerencias', { body: { empleado_id: empleadoId } });
    if (error || !data) return { disponible: false, carpetas: [] };
    return data as DriveSugerencias;
  }

  private async rpc<T>(nombre: string, args: Record<string, unknown>): Promise<T> {
    const { data, error } = await this.supabase.client.rpc(nombre, args);
    if (error) throw new Error(error.message);
    return data as T;
  }
}
