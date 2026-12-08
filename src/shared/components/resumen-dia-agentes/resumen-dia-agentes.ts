import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '../../i18n/translate.pipe';
import { OficinaPrefsService } from '../../services/oficina-prefs.service';
import { GrupoResumen, HallazgoResumen, ItemResumen, agruparResumenDia } from '../../utils/resumen-dia.util';

/**
 * EG9 — «Resumen del día» legible: tarjetas por grupo (Requisiciones atascadas, Conduces por cerrar, Discrepancias con
 * Odoo, Bajo mínimo), repetidos agrupados («Ver los 21»), tiempos en días, severidad con badges y botón «Ir».
 * Se pinta desde los hallazgos abiertos (no desde el texto del informe, que queda de respaldo). Con botón
 * «Ocultar resumen» que se recuerda por persona y oficina.
 */
@Component({
  selector: 'app-resumen-dia-agentes',
  imports: [TranslatePipe],
  templateUrl: './resumen-dia-agentes.html',
  styleUrl: './resumen-dia-agentes.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResumenDiaAgentes {
  private router = inject(Router);

  readonly hallazgos = input<HallazgoResumen[]>([]);
  /** Fecha del informe del día (texto) y su markdown, solo como respaldo si no hay hallazgos legibles. */
  readonly fecha = input<string | null>(null);
  readonly respaldoMd = input<string | null>(null);
  /** Clave de la oficina para recordar «oculto» por persona (flota | inventario | sistema). */
  /** EH8 — contadores «Nuevos hoy» y «Resueltos hoy» (los calcula la oficina; null = no se muestran). */
  readonly nuevosHoy = input<number | null>(null);
  readonly resueltosHoy = input<number | null>(null);
  readonly ambito = input('inventario');
  readonly usuarioId = input<string | null>(null);

  private prefs = inject(OficinaPrefsService);

  /** Se recuerda por persona (servidor) y oficina; el espejo local evita el parpadeo. */
  oculto = computed(() => this.prefs.leer(`resumen_oculto_${this.ambito()}`) === 'true');
  grupos = computed<GrupoResumen[]>(() => agruparResumenDia(this.hallazgos()));
  /** EH8 — contadores de arriba (en hallazgos, no en tarjetas agrupadas). */
  totalUrgentes = computed(() => this.grupos().reduce((n, g) => n + g.urgentes, 0));
  totalParaRevisar = computed(() => this.grupos().reduce((n, g) => n + g.total - g.urgentes, 0));
  expandidos = signal<Set<string>>(new Set());
  lineasRespaldo = computed(() => (this.respaldoMd() ?? '').split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).filter(Boolean).slice(1));

  constructor() {
    void this.prefs.cargar();
  }

  alternar() {
    void this.prefs.guardar(`resumen_oculto_${this.ambito()}`, this.oculto() ? 'false' : 'true');
  }

  claveItem(g: GrupoResumen, i: ItemResumen, idx: number): string {
    return `${g.clave}:${idx}:${i.titulo}`;
  }
  estaExpandido(k: string): boolean {
    return this.expandidos().has(k);
  }
  alternarExpandido(k: string) {
    this.expandidos.update((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k); else n.add(k);
      return n;
    });
  }
  ir(ruta: string | null) {
    if (ruta) void this.router.navigateByUrl(ruta);
  }
}
