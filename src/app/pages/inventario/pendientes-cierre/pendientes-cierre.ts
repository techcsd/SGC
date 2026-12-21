import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { SalidasService } from '../../../../shared/services/salidas.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';

interface ConducePorCerrar {
  id: string; codigo: string; created_at: string; dias_abierto: number; estado: string;
  despachante: string | null; destino_texto: string | null; tiene_confirmaciones: boolean;
}
interface SolicitudAtascada {
  id: string; folio: string | null; obra: string | null; solicitante: string | null;
  urgencia: string | null; edad_horas: number; escalada: boolean;
}

/** DS-33/DS-34 (#56, #58) — lo que lleva demasiado tiempo abierto: solicitudes de material sin aprobar y conduces
 *  despachados sin cierre. Solo lectura, más antiguos primero; los RPC filtran por rol (admin o módulo inventario). */
@Component({
  selector: 'app-pendientes-cierre',
  imports: [RouterLink, Skeleton, TranslatePipe],
  templateUrl: './pendientes-cierre.html',
  styleUrl: './pendientes-cierre.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PendientesCierre implements OnInit {
  private supabase = inject(SupabaseService);
  private toast = inject(ToastService);
  private salidas = inject(SalidasService);

  loading = signal(true);
  conduces = signal<ConducePorCerrar[]>([]);
  solicitudes = signal<SolicitudAtascada[]>([]);
  diasMin = signal(0);

  // EL3.4 — cierre «realizados en su momento»
  readonly MAX_CIERRE = 100;
  seleccion = signal<Set<string>>(new Set());
  cerrables = computed(() => this.conduces().filter((c) => c.estado === 'despachado'));
  todosSel = computed(() => this.cerrables().length > 0 && this.seleccion().size === this.cerrables().length);
  panelAbierto = signal(false);
  cerrando = signal(false);
  fechaReal = signal('');
  motivo = signal('');
  hoy = new Date().toLocaleDateString('en-CA');
  motivoValido = computed(() => this.motivo().trim().length >= 10);

  async ngOnInit() {
    await this.cargar();
  }

  async cambiarDias(d: number) {
    this.diasMin.set(d);
    await this.cargar();
  }

  private async cargar() {
    this.loading.set(true);
    try {
      const [c, s] = await Promise.all([
        this.supabase.client.rpc('conduces_por_cerrar', { p_dias_min: this.diasMin() }),
        this.supabase.client.rpc('solicitudes_material_pendientes_reporte'),
      ]);
      if (c.error) throw new Error(c.error.message);
      if (s.error) throw new Error(s.error.message);
      this.conduces.set((c.data ?? []) as ConducePorCerrar[]);
      this.solicitudes.set((s.data ?? []) as SolicitudAtascada[]);
    } catch (e: unknown) {
      this.toast.error(e instanceof Error ? e.message : 'No se pudo cargar el reporte.');
    } finally {
      this.loading.set(false);
    }
  }

  toggle(id: string) {
    const n = new Set(this.seleccion());
    if (n.has(id)) n.delete(id); else n.add(id);
    this.seleccion.set(n);
  }

  toggleTodos() {
    this.seleccion.set(this.todosSel() ? new Set() : new Set(this.cerrables().slice(0, this.MAX_CIERRE).map((c) => c.id)));
  }

  async cerrarEnSuMomento() {
    const ids = [...this.seleccion()];
    if (!ids.length || !this.motivoValido()) return;
    this.cerrando.set(true);
    try {
      const n = await this.salidas.cerrarConducesEnSuMomento(ids, this.motivo().trim(), this.fechaReal() || null);
      this.toast.success(`${n} ${n === 1 ? 'conduce cerrado' : 'conduces cerrados'}.`);
      this.seleccion.set(new Set());
      this.panelAbierto.set(false);
      this.motivo.set('');
      this.fechaReal.set('');
      await this.cargar();
    } catch (e: unknown) {
      this.toast.error(e instanceof Error ? e.message : 'No se pudieron cerrar los conduces.');
    } finally {
      this.cerrando.set(false);
    }
  }

  edadLegible(horas: number): string {
    return horas >= 48 ? `${Math.floor(horas / 24)} d` : `${horas} h`;
  }
}
