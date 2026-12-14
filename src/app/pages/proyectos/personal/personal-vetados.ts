import { ChangeDetectionStrategy, Component, OnDestroy, OnInit, computed, inject, signal } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';
import { ProyectosService, ObraRef } from '../../../../shared/services/proyectos.service';
import { VetoPersonalService } from '../../../../shared/services/veto-personal.service';
import { DatosPruebaViewService } from '../../../../shared/services/datos-prueba-view.service';
import { UserService } from '../../../core/services/user.service';
import { VetoListado, vetoCategoriaLabel } from '../../../../shared/models/veto-personal.model';
import { VetoAccionDrawer } from '../../../../shared/components/veto/veto-accion-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { formatFechaHumana } from '../../../../shared/utils/fecha.util';

type EstadoFiltro = 'vigente' | 'levantado' | 'todos';

/** Normaliza para buscar sin acentos ni mayúsculas. */
export function normVeto(s: string | null | undefined): string {
  return (s ?? '').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().trim();
}

/**
 * EI2 — Proyectos › Personal › Vetados. Filtros en una fila (buscador que filtra mientras escribes, estado con conteos,
 * obra, «Ver prueba» para admin), lista en filas con motivo como insignia, «Registrado en» y «Levantar veto»;
 * estado vacío honesto que cuenta los vetos de prueba ocultos; Excel activo con filas.
 */
@Component({
  selector: 'app-personal-vetados',
  imports: [FormsModule, RouterLink, VetoAccionDrawer, Skeleton, ErrorState, TranslatePipe],
  templateUrl: './personal-vetados.html',
  styleUrl: './personal-vetados.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class PersonalVetados implements OnInit, OnDestroy {
  private service = inject(VetoPersonalService);
  private proyectos = inject(ProyectosService);
  private userService = inject(UserService);
  private datosPrueba = inject(DatosPruebaViewService);
  protected i18n = inject(I18nService);

  readonly categoriaLabel = vetoCategoriaLabel;
  readonly fecha = formatFechaHumana;

  /** Todos los vetos (vigentes y levantados) de la obra elegida; estado y texto se filtran en memoria. */
  private todos = signal<VetoListado[]>([]);
  obras = signal<ObraRef[]>([]);
  estado = signal<EstadoFiltro>('vigente');
  obraId = signal('');
  /** Lo que se escribe (inmediato) y lo que filtra (con 250 ms de espera). */
  busquedaInput = signal('');
  busqueda = signal('');
  loading = signal(true);
  error = signal<unknown>(null);
  puedeVetar = computed(() => this.userService.puedeVetar());
  levantarCtx = signal<VetoListado | null>(null);
  private temporizador: ReturnType<typeof setTimeout> | null = null;

  puedeVerPrueba = computed(() => this.datosPrueba.puedeVerPrueba());
  verPrueba = computed(() => this.datosPrueba.verPrueba());

  /** Base visible: respeta «Ver prueba» (misma regla que la lista de Personal de obra). */
  private base = computed(() => this.datosPrueba.visibles(this.todos()));
  ocultosPrueba = computed(() => (this.datosPrueba.verPrueba() ? 0 : this.todos().filter((v) => v.es_prueba).length));

  private coincideTexto(v: VetoListado): boolean {
    const q = normVeto(this.busqueda());
    if (!q) return true;
    const hay = normVeto(`${v.nombre} ${v.documento ?? ''}`);
    const docSolo = (v.documento ?? '').replace(/\W/g, '');
    return q.split(/\s+/).every((t) => hay.includes(t)) || (!!docSolo && docSolo.includes(q.replace(/\W/g, '')) && q.replace(/\W/g, '').length >= 3);
  }

  /** Conteos de los segmentos (sobre la base visible y el texto buscado). */
  conteos = computed(() => {
    const lista = this.base().filter((v) => this.coincideTexto(v));
    return {
      vigente: lista.filter((v) => v.estado === 'vigente').length,
      levantado: lista.filter((v) => v.estado === 'levantado').length,
      todos: lista.length,
    };
  });

  vetos = computed(() =>
    this.base().filter((v) => (this.estado() === 'todos' || v.estado === this.estado()) && this.coincideTexto(v)),
  );

  /** Vetos de prueba que coinciden con la búsqueda/estado pero están ocultos (para el estado vacío honesto). */
  ocultosPruebaCoinciden = computed(() =>
    this.datosPrueba.verPrueba()
      ? 0
      : this.todos().filter((v) => v.es_prueba && (this.estado() === 'todos' || v.estado === this.estado()) && this.coincideTexto(v)).length,
  );

  async ngOnInit() {
    try { this.obras.set(await this.proyectos.getDirectorio('personal')); } catch { /* el filtro de obra queda vacío */ }
    await this.cargar();
  }

  ngOnDestroy() {
    if (this.temporizador) clearTimeout(this.temporizador);
  }

  async cargar() {
    this.loading.set(true);
    this.error.set(null);
    try {
      this.todos.set(await this.service.listar('todos', this.obraId() || null, null));
    } catch (e) {
      this.error.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  /** Filtra mientras escribes (250 ms de espera para no recalcular en cada tecla). */
  onBuscar(valor: string) {
    this.busquedaInput.set(valor);
    if (this.temporizador) clearTimeout(this.temporizador);
    this.temporizador = setTimeout(() => this.busqueda.set(valor), 250);
  }

  limpiarBusqueda() {
    if (this.temporizador) clearTimeout(this.temporizador);
    this.busquedaInput.set('');
    this.busqueda.set('');
  }

  setObra(id: string) {
    this.obraId.set(id);
    void this.cargar();
  }

  alternarPrueba() { this.datosPrueba.toggle(); }

  mostrarPrueba() { this.datosPrueba.set(true); }

  iniciales(nombre: string): string {
    const p = nombre.trim().split(/\s+/);
    return `${p[0]?.[0] ?? ''}${p.length > 1 ? p[p.length - 1][0] : ''}`.toUpperCase() || '?';
  }

  async levantado() {
    this.levantarCtx.set(null);
    await this.cargar();
  }

  async exportarExcel() {
    const { exportarExcel } = await import('../../../../shared/utils/exportar-excel.util');
    await exportarExcel('personal-vetado', this.vetos().map((v) => ({
      Nombre: v.nombre,
      Documento: v.documento ?? '',
      Categoría: this.i18n.t(vetoCategoriaLabel(v.categoria)),
      Motivo: v.motivo,
      Estado: v.estado === 'vigente' ? 'Vigente' : 'Levantado',
      'Vetado por': v.vetado_por_nombre ?? '',
      'Vetado el': v.vetado_at,
      'Obras donde está registrado': v.obras_activas.map((o) => o.proyecto_nombre).join(', '),
    })), 'Vetados');
  }
}
