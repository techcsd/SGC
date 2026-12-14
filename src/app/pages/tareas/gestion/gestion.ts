import { Component, ChangeDetectionStrategy, inject, signal, computed, OnInit, OnDestroy } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { RealtimeChannel } from '@supabase/supabase-js';
import { TareasService, DirectorioUsuario } from '../../../../shared/services/tareas.service';
import { ProyectosService } from '../../../../shared/services/proyectos.service';
import { UserService } from '../../../core/services/user.service';
import { NotificacionesService } from '../../../../shared/services/notificaciones.service';
import { Tarea, TareaEstado, TAREA_ESTADOS, TAREA_PRIORIDADES } from '../../../../shared/models/tarea.model';
import { Proyecto } from '../../../../shared/models/proyecto.model';
import { todayIso, formatFechaDisplay } from '../../../../shared/utils/fecha.util';
import { exportarExcel } from '../../../../shared/utils/exportar-excel.util';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { TareaDetalle } from '../../../../shared/components/tarea-detalle/tarea-detalle';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ExportExcel, ExportColumn, ExportSection } from '../../../../shared/components/export-excel/export-excel';
import { HighlightItemDirective } from '../../../../shared/directives/highlight-item.directive';
import { Paginator } from '../../../../shared/ui/paginator/paginator';

import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { I18nService } from '../../../../shared/i18n/i18n.service';
@Component({
  selector: 'app-tareas-gestion',
  imports: [ReactiveFormsModule, FormDrawer, TareaDetalle, Skeleton, HighlightItemDirective, Paginator, ExportExcel, TranslatePipe],
  templateUrl: './gestion.html',
  styleUrl: './gestion.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class Gestion implements OnInit, OnDestroy {
  private tareasService = inject(TareasService);
  protected i18n = inject(I18nService);
  private proyectosService = inject(ProyectosService);
  private userService = inject(UserService);
  private notificaciones = inject(NotificacionesService);
  private channel: RealtimeChannel | null = null;

  readonly ESTADOS = TAREA_ESTADOS;
  readonly PRIORIDADES = TAREA_PRIORIDADES;
  formatFecha = formatFechaDisplay;

  tareas = signal<Tarea[]>([]);

  // ── Export a Excel (con seccionado por estado / prioridad / responsable / proyecto) ──
  readonly exportCols: ExportColumn[] = [
    { key: 'titulo', label: 'Título', value: (r) => (r as Tarea).titulo },
    { key: 'estado', label: 'Estado', value: (r) => this.estadoLabel((r as Tarea).estado) },
    { key: 'prioridad', label: 'Prioridad', value: (r) => this.prioridadLabel((r as Tarea).prioridad) },
    { key: 'responsable', label: 'Responsable', value: (r) => (r as Tarea).asignado?.nombre ?? '' },
    { key: 'asignador', label: 'Asignada por', value: (r) => (r as Tarea).asignador?.nombre ?? '' },
    { key: 'proyecto', label: 'Proyecto', value: (r) => (r as Tarea).proyecto?.nombre ?? '' },
    { key: 'limite', label: 'Fecha límite', value: (r) => (r as Tarea).fecha_limite ?? '' },
    { key: 'vencida', label: 'Vencida', value: (r) => (this.isVencida(r as Tarea) ? 'Sí' : 'No') },
    { key: 'completada', label: 'Completada', value: (r) => (r as Tarea).fecha_completada ?? '', default: false },
    { key: 'descripcion', label: 'Descripción', value: (r) => (r as Tarea).descripcion ?? '', default: false },
  ];
  readonly exportSecciones: ExportSection[] = [
    { key: 'estado', label: 'Estado', values: (r) => [this.estadoLabel((r as Tarea).estado)] },
    { key: 'prioridad', label: 'Prioridad', values: (r) => [this.prioridadLabel((r as Tarea).prioridad)] },
    { key: 'responsable', label: 'Responsable', values: (r) => { const n = (r as Tarea).asignado?.nombre; return n ? [n] : []; } },
    { key: 'proyecto', label: 'Proyecto', values: (r) => { const n = (r as Tarea).proyecto?.nombre; return n ? [n] : []; } },
    { key: 'vencida', label: 'Vencimiento', values: (r) => [this.isVencida(r as Tarea) ? 'Vencida' : 'Al día'] },
  ];
  usuarios = signal<DirectorioUsuario[]>([]);

  /** BH6 — etiqueta desambiguada del asignable: nombre — rol · correo (prueba). */
  optLabel(u: DirectorioUsuario): string {
    let s = u.nombre;
    if (u.roles_label) s += ` — ${u.roles_label}`;
    // Solo se muestra el correo cuando hay homónimos (ruido mínimo el resto del tiempo).
    if (u.es_duplicado && u.email) s += ` · ${u.email}`;
    if (u.es_prueba) s += ' (prueba)';
    return s;
  }
  proyectos = signal<Proyecto[]>([]);
  loading = signal(true);
  saving = signal(false);
  error = signal('');
  saveError = signal('');

  searchQuery = signal('');
  selectedEstado = signal<string>('activas');
  selectedAsignado = signal<string>('all');

  drawerOpen = signal(false);
  detailOpen = signal(false);
  detailTarea = signal<Tarea | null>(null);

  form = new FormGroup({
    titulo: new FormControl('', [Validators.required, Validators.maxLength(200)]),
    descripcion: new FormControl<string | null>(null),
    prioridad: new FormControl<string>('media', [Validators.required]),
    asignado_a: new FormControl<string | null>(null, [Validators.required]),
    proyecto_id: new FormControl<string | null>(null),
    fecha_limite: new FormControl<string | null>(null),
  });

  filtered = computed(() => {
    const q = this.searchQuery().toLowerCase().trim();
    const estado = this.selectedEstado();
    const asignado = this.selectedAsignado();

    return this.tareas().filter((t) => {
      if (q && !t.titulo.toLowerCase().includes(q) && !(t.asignado?.nombre ?? '').toLowerCase().includes(q)) {
        return false;
      }
      if (estado === 'activas') {
        if (t.estado !== 'pendiente' && t.estado !== 'en_progreso') return false;
      } else if (estado !== 'all' && t.estado !== estado) {
        return false;
      }
      if (asignado !== 'all' && t.asignado_a !== asignado) return false;
      return true;
    });
  });

  page = signal(1);
  readonly PAGE_SIZE = 20;
  paginated = computed(() => {
    const start = (this.page() - 1) * this.PAGE_SIZE;
    return this.filtered().slice(start, start + this.PAGE_SIZE);
  });

  private destroyed = false;

  async ngOnInit() {
    await this.loadAll();
    if (this.destroyed) return;
    this.channel = this.tareasService.subscribeTareas(() => void this.reloadTareas());
  }

  ngOnDestroy() {
    this.destroyed = true;
    if (this.channel) void this.tareasService.unsubscribe(this.channel);
  }

  private async reloadTareas() {
    try {
      this.tareas.set(await this.tareasService.getAll());
      const paginas = Math.max(1, Math.ceil(this.filtered().length / this.PAGE_SIZE));
      if (this.page() > paginas) this.page.set(paginas);
    } catch {
      // ignore transient realtime-triggered reload errors
    }
  }

  private async loadAll() {
    this.loading.set(true);
    this.error.set('');
    try {
      const [tareas, usuarios, proyectos] = await Promise.all([
        this.tareasService.getAll(),
        this.tareasService.getDirectorio(),
        this.proyectosService.getAll(),
      ]);
      this.tareas.set(tareas);
      this.usuarios.set(usuarios);
      this.proyectos.set(proyectos);
    } catch (e: unknown) {
      this.error.set(e instanceof Error ? e.message : 'Error al cargar las tareas.');
    } finally {
      this.loading.set(false);
    }
  }

  onSearch(value: string) {
    this.searchQuery.set(value);
    this.page.set(1);
  }
  onEstadoChange(value: string) {
    this.selectedEstado.set(value);
    this.page.set(1);
  }
  onAsignadoChange(value: string) {
    this.selectedAsignado.set(value);
    this.page.set(1);
  }
  clearFilters() {
    this.searchQuery.set('');
    this.selectedEstado.set('activas');
    this.selectedAsignado.set('all');
    this.page.set(1);
  }

  openCreate() {
    this.saveError.set('');
    this.form.reset({ prioridad: 'media' });
    this.drawerOpen.set(true);
  }

  closeDrawer() {
    this.drawerOpen.set(false);
  }

  async onSave() {
    this.form.markAllAsTouched();
    if (this.form.invalid || this.saving()) return;

    const userId = this.userService.profile()?.id;
    if (!userId) {
      this.saveError.set('No se pudo identificar el usuario.');
      return;
    }

    this.saving.set(true);
    this.saveError.set('');

    const raw = this.form.value;
    try {
      const created = await this.tareasService.create({
        titulo: raw.titulo!,
        descripcion: raw.descripcion || null,
        prioridad: raw.prioridad!,
        asignadoA: raw.asignado_a!,
        asignadoPor: userId,
        proyectoId: raw.proyecto_id || null,
        fechaLimite: raw.fecha_limite || null,
      });
      this.tareas.update((list) => [created, ...list]);
      this.drawerOpen.set(false);
      this.notificaciones.refresh();
    } catch (e: unknown) {
      this.saveError.set(e instanceof Error ? e.message : 'Error al crear la tarea.');
    } finally {
      this.saving.set(false);
    }
  }

  openDetail(t: Tarea) {
    this.detailTarea.set(t);
    this.detailOpen.set(true);
  }

  closeDetail() {
    this.detailOpen.set(false);
  }

  onUpdated(updated: Tarea) {
    this.tareas.update((list) => list.map((t) => (t.id === updated.id ? updated : t)));
    this.detailTarea.set(updated);
    this.notificaciones.refresh();
  }

  onDeleted(id: string) {
    this.tareas.update((list) => list.filter((t) => t.id !== id));
    this.detailOpen.set(false);
    this.notificaciones.refresh();
  }

  estadoBadgeClass(estado: TareaEstado): string {
    switch (estado) {
      case 'pendiente': return 'sgc-badge sgc-badge--neutral';
      case 'en_progreso': return 'sgc-badge sgc-badge--info';
      case 'completada': return 'sgc-badge sgc-badge--success';
      case 'cancelada': return 'sgc-badge sgc-badge--danger';
    }
  }

  estadoLabel(estado: TareaEstado): string {
    return this.ESTADOS.find((e) => e.value === estado)?.label ?? estado;
  }

  prioridadBadgeClass(prioridad: string): string {
    switch (prioridad) {
      case 'urgente': return 'sgc-badge sgc-badge--danger';
      case 'alta': return 'sgc-badge sgc-badge--warning';
      case 'baja': return 'sgc-badge sgc-badge--neutral';
      default: return 'sgc-badge sgc-badge--info';
    }
  }

  prioridadLabel(prioridad: string): string {
    return this.PRIORIDADES.find((p) => p.value === prioridad)?.label ?? prioridad;
  }

  isVencida(t: Tarea): boolean {
    if (!t.fecha_limite || t.estado === 'completada' || t.estado === 'cancelada') return false;
    return t.fecha_limite < todayIso();
  }

  // ── Exportar Excel (tareas filtradas) ────────────────────
  async exportarExcelTareas() {
    const rows = this.filtered().map((t) => ({
      Título: t.titulo,
      Estado: this.estadoLabel(t.estado),
      Prioridad: this.prioridadLabel(t.prioridad),
      Responsable: t.asignado?.nombre ?? '',
      Proyecto: t.proyecto?.nombre ?? '',
      'Fecha límite': t.fecha_limite ?? '',
    }));
    await exportarExcel('tareas', rows, 'Tareas');
  }

  get f() {
    return this.form.controls;
  }
}
