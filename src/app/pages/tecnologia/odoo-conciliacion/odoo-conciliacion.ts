import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { RouterLink } from '@angular/router';
import { CriteriosCanary, CorridaConciliacion, DiscrepanciaOdoo, OdooConciliacionService, ResumenPendientes } from '../../../../shared/services/odoo-conciliacion.service';
import { OdooSyncService } from '../../../../shared/services/odoo-sync.service';
import { ODOO_AGREGADO_LABEL, OdooEventoFila } from '../../../../shared/models/odoo-sync.model';
import { ToastService } from '../../../../shared/services/toast.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { FechaPipe } from '../../../../shared/i18n/fecha.pipe';
import { presentarError } from '../../../../shared/utils/friendly-error.util';

const ETIQUETAS: Record<string, string> = {
  sin_picking_a: 'Falta el traslado A en Odoo',
  picking_a_no_validado: 'Traslado A sin validar',
  picking_a_cancelado: 'A cancelado en Odoo',
  cantidad_distinta: 'Cantidades distintas',
  sin_picking_b: 'Falta el traslado B en Odoo',
  picking_b_no_validado: 'Traslado B sin validar',
  picking_huerfano: 'Traslado sin conduce',
  transito_vencido: 'Material en tránsito vencido',
  fuera_de_canal: 'Movimiento fuera de SGC',
  saldo_distinto: 'Saldo distinto',
};

/** EG8 — qué hacer y quién, por tipo de hallazgo (lenguaje de operación, no de sistema). */
const GUIA: Record<string, { hacer: string; quien: string; ruta?: string }> = {
  sin_picking_a: { hacer: 'Volver a publicar el conduce a Odoo.', quien: 'Tecnología / SGC', ruta: '/tecnologia/odoo-sync' },
  picking_a_no_validado: { hacer: 'Validar el traslado en Odoo.', quien: 'Almacén (Odoo)' },
  picking_a_cancelado: { hacer: 'Volver a publicar el conduce o anularlo en SGC.', quien: 'SGC (Inventario)', ruta: '/inventario/salidas' },
  cantidad_distinta: { hacer: 'Revisar cantidades del conduce contra el traslado de Odoo.', quien: 'Inventario / Chai (Odoo)', ruta: '/inventario/salidas' },
  sin_picking_b: { hacer: 'Confirmar la recepción o publicar el traslado B.', quien: 'SGC (Inventario)', ruta: '/inventario/salidas' },
  picking_b_no_validado: { hacer: 'Validar el traslado de recepción en Odoo.', quien: 'Almacén (Odoo)' },
  picking_huerfano: { hacer: 'Revisar en Odoo: movimiento sin conduce de SGC.', quien: 'Chai (Odoo)' },
  transito_vencido: { hacer: 'Confirmar la entrega del material en tránsito.', quien: 'SGC (Inventario)', ruta: '/inventario/salidas' },
  fuera_de_canal: { hacer: 'Revisar el movimiento hecho solo en Odoo.', quien: 'Chai (Odoo)' },
  saldo_distinto: { hacer: 'Actualizar desde Odoo y revisar el saldo del artículo.', quien: 'Inventario / Chai (Odoo)', ruta: '/inventario/stock-odoo' },
};

const TIPOS_PENDIENTE: Record<string, string> = { recepcion: 'Recepciones', entrega: 'Órdenes de entrega', interno: 'Traslados internos', otro: 'Otros' };

/** DS-13 / #204 — Conciliación SGC ↔ Odoo: hallazgos, SLO de publicación, errores del outbox y corridas. */
@Component({
  selector: 'app-tec-odoo-conciliacion',
  imports: [Skeleton, TranslatePipe, FechaPipe, RouterLink],
  templateUrl: './odoo-conciliacion.html',
  styleUrl: './odoo-conciliacion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class TecOdooConciliacion implements OnInit {
  private svc = inject(OdooConciliacionService);
  private sync = inject(OdooSyncService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  discrepancias = signal<DiscrepanciaOdoo[]>([]);
  corridas = signal<CorridaConciliacion[]>([]);
  retrasoOutbox = signal(0);
  inciertos = signal(0);
  hayInstancia = signal(true);
  criterios = signal<CriteriosCanary | null>(null);
  pendientes = signal<ResumenPendientes | null>(null);
  erroresOutbox = signal<OdooEventoFila[]>([]);
  loading = signal(true);
  corriendo = signal(false);
  error = signal('');

  abiertas = computed(() => this.discrepancias().filter((d) => !d.resuelta_en));
  derivaMas24h = computed(() => this.abiertas().filter((d) => Date.now() - new Date(d.primera_vez).getTime() > 86_400_000).length);
  erroresOutboxCount = computed(() => this.criterios()?.outbox_errores ?? this.erroresOutbox().length);
  sloFuera = computed(() => {
    const c = this.criterios();
    return !!c && !(c.cumple_slo ?? c.cumple_p99);
  });

  cumpleSlo(c: CriteriosCanary): boolean {
    return c.cumple_slo ?? c.cumple_p99;
  }

  inciertosCriterio(c: CriteriosCanary): number {
    return c.inciertos_abiertos ?? this.inciertos();
  }

  async ngOnInit() {
    await this.cargar();
  }

  etiqueta(tipo: string): string {
    return this.i18n.t(ETIQUETAS[tipo] ?? tipo);
  }

  guia(tipo: string): { hacer: string; quien: string; ruta?: string } | null {
    const g = GUIA[tipo];
    return g ? { hacer: this.i18n.t(g.hacer), quien: this.i18n.t(g.quien), ruta: g.ruta } : null;
  }

  etiquetaTipo(tipo: string): string {
    return this.i18n.t(TIPOS_PENDIENTE[tipo] ?? 'Otros');
  }

  etiquetaAgregado(tipo: OdooEventoFila['agregado_tipo']): string {
    return this.i18n.t(ODOO_AGREGADO_LABEL[tipo] ?? tipo);
  }

  async cargar() {
    this.loading.set(true);
    this.error.set('');
    try {
      const e = await this.svc.estado();
      this.hayInstancia.set(e.instancia);
      this.discrepancias.set(e.discrepancias ?? []);
      this.corridas.set(e.corridas ?? []);
      this.retrasoOutbox.set(e.retraso_outbox_min ?? 0);
      this.inciertos.set(e.inciertos_abiertos ?? 0);
      this.criterios.set(await this.svc.criteriosCanary().catch(() => null));
      this.pendientes.set(await this.svc.pendientes().catch(() => null));
      const [err, bloq] = await Promise.all([
        this.sync.listar('salida_inventario', 'error').catch(() => [] as OdooEventoFila[]),
        this.sync.listar('salida_inventario', 'bloqueado').catch(() => [] as OdooEventoFila[]),
      ]);
      this.erroresOutbox.set(
        [...err, ...bloq].sort((a, b) => +new Date(b.actualizado_en) - +new Date(a.actualizado_en)),
      );
    } catch (e) {
      this.error.set(presentarError(e, { pantalla: 'la conciliación con Odoo' }).mensajeUsuario);
    } finally {
      this.loading.set(false);
    }
  }

  /** EC3 — hallazgo que se está justificando y su motivo (≥ 15 caracteres, lo exige también el servidor). */
  justificando = signal<string | null>(null);
  motivoJustificacion = signal('');
  guardandoJustificacion = signal(false);
  motivoValido = computed(() => this.motivoJustificacion().trim().length >= 15);

  abrirJustificar(d: DiscrepanciaOdoo) {
    this.motivoJustificacion.set('');
    this.justificando.set(d.id);
  }

  cancelarJustificar() {
    this.justificando.set(null);
  }

  async guardarJustificacion(d: DiscrepanciaOdoo) {
    if (!this.motivoValido() || this.guardandoJustificacion()) return;
    this.guardandoJustificacion.set(true);
    try {
      await this.svc.justificar(d.id, this.motivoJustificacion().trim());
      this.toast.success(this.i18n.t('Hallazgo justificado'));
      this.justificando.set(null);
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo justificar'), presentarError(e, { pantalla: 'la conciliación con Odoo', accion: 'justificar el hallazgo' }).mensajeUsuario);
    } finally {
      this.guardandoJustificacion.set(false);
    }
  }

  async conciliarAhora() {
    this.corriendo.set(true);
    try {
      await this.svc.conciliarAhora();
      this.toast.success(this.i18n.t('Conciliación terminada'));
      await this.cargar();
    } catch (e) {
      this.toast.error(this.i18n.t('No se pudo conciliar'), presentarError(e, { pantalla: 'la conciliación con Odoo', accion: 'conciliar' }).mensajeUsuario);
    } finally {
      this.corriendo.set(false);
    }
  }
}
