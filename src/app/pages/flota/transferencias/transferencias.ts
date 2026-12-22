import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { SupabaseService } from '../../../core/services/supabase.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { Icon } from '../../../../shared/ui/icon/icon';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { humanizeError } from '../../../../shared/utils/friendly-error.util';

interface TransferenciaPendiente {
  id: string;
  salida_id: string;
  ofrecida_en: string;
  antiguedad_horas: number;
  de_nombre: string | null;
  a_nombre: string | null;
  a_tiene_usuario: boolean;
  notas: string | null;
  conduce_obra: string | null;
  conduce_bodega: string | null;
}

/**
 * DE4 (Ronda DE, PROMPT-128 F5, DE-12e) — Flota/admin: transferencias de
 * conduce "ofrecida" con antigüedad, para poder cancelar las que se atascaron.
 * Antes de esta pantalla, quien ofrecía no tenía NINGUNA forma de saber si su
 * oferta quedó pendiente, aceptada o nunca se creó (causa real de DE4).
 */
@Component({
  selector: 'app-flota-transferencias',
  templateUrl: './transferencias.html',
  styleUrl: './transferencias.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
  imports: [RouterLink, Icon, TranslatePipe, ErrorState],
})
export class FlotaTransferencias implements OnInit {
  private supabase = inject(SupabaseService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  filas = signal<TransferenciaPendiente[]>([]);
  loading = signal(true);
  // ED11 — el error CRUDO (para app-error-state, BS2): el vacío solo se pinta si NO hubo error.
  error = signal<unknown>(null);
  cancelando = signal<string | null>(null);
  recordando = signal<string | null>(null);

  /** EM15b — «Recordarle» al chofer que aún no aceptó. */
  async recordar(f: TransferenciaPendiente) {
    this.recordando.set(f.id);
    try {
      const { error } = await this.supabase.client.rpc('recordar_transferencia_conduce', { p_id: f.id });
      if (error) throw new Error(error.message);
      this.toast.success(this.i18n.t('Recordatorio enviado'), f.a_nombre ?? '');
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo recordar'), e instanceof Error ? humanizeError(e).mensaje : '');
    } finally {
      this.recordando.set(null);
    }
  }

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const { data, error } = await this.supabase.client.rpc('transferencias_pendientes_flota');
      if (error) throw new Error(error.message);
      this.filas.set((data ?? []) as TransferenciaPendiente[]);
    } catch (e) {
      this.error.set(e ?? new Error('No se pudieron cargar las transferencias.'));
    } finally {
      this.loading.set(false);
    }
  }

  antiguedadLabel(horas: number): string {
    if (horas < 1) return `${Math.round(horas * 60)} min`;
    if (horas < 24) return `${Math.round(horas)} h`;
    return `${Math.round(horas / 24)} d`;
  }

  async cancelar(f: TransferenciaPendiente) {
    const nombre = f.a_nombre ?? this.i18n.t('este chofer');
    if (!confirm(this.i18n.t('¿Cancelar la transferencia hacia {nombre}?', { nombre }))) return;
    this.cancelando.set(f.id);
    try {
      const { error } = await this.supabase.client.rpc('cancelar_transferencia_conduce', { p_id: f.id });
      if (error) throw new Error(error.message);
      this.filas.update((fs) => fs.filter((x) => x.id !== f.id));
      this.toast.success(this.i18n.t('Transferencia cancelada'), '');
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo cancelar'), e instanceof Error ? humanizeError(e).mensaje : '');
    } finally {
      this.cancelando.set(null);
    }
  }
}
