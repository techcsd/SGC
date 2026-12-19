import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit } from '@angular/core';

import { SalidasService, ConduceHuerfano } from '../../../../shared/services/salidas.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { Icon } from '../../../../shared/ui/icon/icon';

import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { FechaPipe } from '../../../../shared/i18n/fecha.pipe';
/**
 * CW1 — Conduces huérfanos: lista de solo lectura (ensayo en seco) de conduces que
 * se quedaron atascados en "despachado" sin confirmación ni recepción. Nace del
 * diagnóstico de Carlos Encarnacion (chofer privado, conduces que "reaparecían"):
 * en producción no había ninguno a su nombre, pero el mecanismo es general — esta
 * pantalla le da visibilidad de TODOS los choferes, no solo uno.
 * "Anular con motivo" reusa sgc.anular_conduce (misma regla: sin confirmaciones).
 * Solo admin (CW8): anular_conduce ya solo deja pasar a is_admin(), así que la
 * lista no se ofrece a flota-elevado no-admin (el botón siempre fallaría).
 * D2 (CONTEXTO-56): ejecutar sobre producción requiere el OK explícito de Xaviel.
 */
@Component({
  selector: 'app-admin-conduces-huerfanos',
  imports: [Skeleton, FechaPipe, Icon, TranslatePipe],
  templateUrl: './conduces-huerfanos.html',
  styleUrl: './conduces-huerfanos.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class AdminConducesHuerfanos implements OnInit {
  private svc = inject(SalidasService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  filas = signal<ConduceHuerfano[]>([]);
  loading = signal(true);
  anulando = signal<string | null>(null);
  diasMin = signal(3);

  // HF — cierre administrativo masivo (conduces ya realizados que nunca se confirmaron)
  seleccion = signal<ReadonlySet<string>>(new Set());
  cerrando = signal(false);
  cerrables = computed(() => this.filas().filter((f) => f.estado === 'despachado'));
  todosSel = computed(() => this.cerrables().length > 0 && this.cerrables().every((f) => this.seleccion().has(f.id)));

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.loading.set(true);
    try {
      this.filas.set(await this.svc.conducesHuerfanos(this.diasMin()));
      this.seleccion.set(new Set());
    } catch (e: unknown) {
      this.toast.error(e instanceof Error ? e.message : 'No se pudo cargar el reporte.');
    } finally {
      this.loading.set(false);
    }
  }

  async cambiarDias(dias: number) {
    this.diasMin.set(dias);
    await this.cargar();
  }

  async anular(f: ConduceHuerfano) {
    if (this.anulando()) return;
    const motivo = window.prompt(
      `Vas a ANULAR el conduce ${f.codigo} (${f.dias_atascado} días atascado, chofer: ${f.chofer_nombre ?? '—'}).\n\n` +
      `Escribe el motivo (obligatorio):`,
    );
    if (!motivo || !motivo.trim()) return;
    this.anulando.set(f.id);
    try {
      await this.svc.anularConduce(f.id, motivo.trim());
      this.toast.success(this.i18n.t('Conduce anulado'), `${f.codigo} se anuló.`);
      await this.cargar();
    } catch (e: unknown) {
      this.toast.error(e instanceof Error ? e.message : 'No se pudo anular.');
    } finally {
      this.anulando.set(null);
    }
  }

  toggle(id: string) {
    this.seleccion.update((cur) => {
      const n = new Set(cur);
      if (n.has(id)) n.delete(id); else n.add(id);
      return n;
    });
  }

  toggleTodos() {
    this.seleccion.set(this.todosSel() ? new Set() : new Set(this.cerrables().map((f) => f.id)));
  }

  /** HF — da por realizados los conduces seleccionados (no toca stock; motivo obligatorio). */
  async cerrarSeleccion() {
    const ids = [...this.seleccion()];
    if (!ids.length || this.cerrando()) return;
    const motivo = window.prompt(
      `Vas a CERRAR ${ids.length} conduce(s) como ya realizados (no cambia el stock ni pide firmas).

` +
      `Escribe el motivo (obligatorio):`,
      'Entrega realizada en su momento; no se confirmó en el sistema.',
    );
    if (!motivo || !motivo.trim()) return;
    this.cerrando.set(true);
    try {
      const n = await this.svc.cerrarConducesAdministrativo(ids, motivo.trim());
      this.toast.success(this.i18n.t('Conduces cerrados'), `${n} conduce(s) quedaron como entregados.`);
      await this.cargar();
    } catch (e: unknown) {
      this.toast.error(e instanceof Error ? e.message : 'No se pudo cerrar.');
    } finally {
      this.cerrando.set(false);
    }
  }
}
