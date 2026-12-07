import { ChangeDetectionStrategy, Component, computed, inject, input, signal } from '@angular/core';
import { Router } from '@angular/router';
import { TranslatePipe } from '../../i18n/translate.pipe';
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
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class ResumenDiaAgentes {
  private router = inject(Router);

  readonly hallazgos = input<HallazgoResumen[]>([]);
  /** Fecha del informe del día (texto) y su markdown, solo como respaldo si no hay hallazgos legibles. */
  readonly fecha = input<string | null>(null);
  readonly respaldoMd = input<string | null>(null);
  /** Clave de la oficina para recordar «oculto» por persona (flota | inventario | sistema). */
  readonly ambito = input('inventario');
  readonly usuarioId = input<string | null>(null);

  private ocultoManual = signal<boolean | null>(null);
  oculto = computed(() => this.ocultoManual() ?? this.leerOculto());
  grupos = computed<GrupoResumen[]>(() => agruparResumenDia(this.hallazgos()));
  expandidos = signal<Set<string>>(new Set());
  lineasRespaldo = computed(() => (this.respaldoMd() ?? '').split('\n').map((l) => l.replace(/^#+\s*/, '').trim()).filter(Boolean).slice(1));

  private clave = () => `oficina_resumen_oculto:${this.usuarioId() ?? 'anon'}:${this.ambito()}`;

  private leerOculto(): boolean {
    try { return localStorage.getItem(this.clave()) === '1'; } catch { return false; }
  }

  alternar() {
    const nuevo = !this.oculto();
    this.ocultoManual.set(nuevo);
    try { localStorage.setItem(this.clave(), nuevo ? '1' : '0'); } catch { /* sin storage: solo esta sesión */ }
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
