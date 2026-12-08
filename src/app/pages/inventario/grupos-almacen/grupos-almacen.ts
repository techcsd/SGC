import { ChangeDetectionStrategy, Component, OnInit, computed, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import { SupabaseService } from '../../../core/services/supabase.service';
import { UserService } from '../../../core/services/user.service';
import { ToastService } from '../../../../shared/services/toast.service';
import { I18nService } from '../../../../shared/i18n/i18n.service';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';
import { FormDrawer } from '../../../../shared/components/form-drawer/form-drawer';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { presentarError } from '../../../../shared/utils/friendly-error.util';

interface Grupo { id: string; nombre: string; descripcion: string | null; miembros: string[] }
interface BodegaOpcion { id: string; nombre: string; codigo_odoo: string | null }
interface StockGrupo {
  bodegas: { id: string; nombre: string; codigo: string | null }[];
  filas: { articulo_id: string; codigo: string | null; nombre: string; total: number; por_bodega: Record<string, number> }[];
}

/**
 * EG7 (opción B) — Grupos de almacenes: varios almacenes de Odoo que operan juntos (p. ej. «Almacén Central» = WH + ALMA + RM)
 * se ven como UNO (stock total) o cada uno por separado (desglose). Solo SGC: no cambia Odoo ni el stock de cada almacén.
 * Cualquiera con Inventario lo ve; solo admin crea/edita.
 */
@Component({
  selector: 'app-inventario-grupos-almacen',
  imports: [DecimalPipe, FormDrawer, Skeleton, ErrorState, TranslatePipe],
  templateUrl: './grupos-almacen.html',
  styleUrl: './grupos-almacen.scss',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class GruposAlmacen implements OnInit {
  private supabase = inject(SupabaseService);
  private user = inject(UserService);
  private toast = inject(ToastService);
  protected i18n = inject(I18nService);

  esAdmin = computed(() => this.user.hasRole('admin'));
  loading = signal(true);
  error = signal<unknown>(null);
  grupos = signal<Grupo[]>([]);
  bodegas = signal<BodegaOpcion[]>([]);

  // Stock del grupo abierto
  abierto = signal<string | null>(null);
  cargandoStock = signal(false);
  stock = signal<StockGrupo | null>(null);
  busqueda = signal('');
  vista = signal<'total' | 'desglose'>('total');
  filasVisibles = computed(() => {
    const q = this.busqueda().trim().toLowerCase();
    return (this.stock()?.filas ?? []).filter((f) => !q || f.nombre.toLowerCase().includes(q) || (f.codigo ?? '').toLowerCase().includes(q));
  });

  // Alta / edición (admin)
  drawer = signal(false);
  editandoId = signal<string | null>(null);
  nombre = signal('');
  descripcion = signal('');
  seleccion = signal<Set<string>>(new Set());
  guardando = signal(false);

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.loading.set(true);
    this.error.set(null);
    try {
      const [g, m, b] = await Promise.all([
        this.supabase.client.from('bodega_grupos').select('id, nombre, descripcion').eq('activo', true).order('nombre'),
        this.supabase.client.from('bodega_grupo_miembros').select('grupo_id, bodega_id'),
        this.supabase.client.from('bodegas').select('id, nombre, codigo_odoo').eq('activo', true).eq('es_prueba', false).order('nombre'),
      ]);
      if (g.error) throw g.error;
      if (m.error) throw m.error;
      if (b.error) throw b.error;
      this.bodegas.set((b.data ?? []) as BodegaOpcion[]);
      const miembros = (m.data ?? []) as { grupo_id: string; bodega_id: string }[];
      this.grupos.set(((g.data ?? []) as Omit<Grupo, 'miembros'>[]).map((x) => ({ ...x, miembros: miembros.filter((y) => y.grupo_id === x.id).map((y) => y.bodega_id) })));
    } catch (e: unknown) {
      this.error.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  nombreBodega(id: string): string {
    return this.bodegas().find((b) => b.id === id)?.nombre ?? '—';
  }

  async verStock(g: Grupo) {
    if (this.abierto() === g.id) { this.abierto.set(null); return; }
    this.abierto.set(g.id);
    this.stock.set(null);
    this.busqueda.set('');
    this.cargandoStock.set(true);
    try {
      const { data, error } = await this.supabase.client.rpc('bodega_grupo_stock', { p_grupo: g.id });
      if (error) throw error;
      this.stock.set(data as StockGrupo);
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo cargar'), presentarError(e, { pantalla: 'el stock del grupo' }).mensajeUsuario);
    } finally {
      this.cargandoStock.set(false);
    }
  }

  cantidad(f: StockGrupo['filas'][number], bodegaId: string): number {
    return f.por_bodega[bodegaId] ?? 0;
  }

  // ── Alta / edición ──
  abrirNuevo() {
    this.editandoId.set(null); this.nombre.set(''); this.descripcion.set(''); this.seleccion.set(new Set());
    this.drawer.set(true);
  }
  abrirEditar(g: Grupo) {
    this.editandoId.set(g.id); this.nombre.set(g.nombre); this.descripcion.set(g.descripcion ?? ''); this.seleccion.set(new Set(g.miembros));
    this.drawer.set(true);
  }
  alternar(id: string, marcado: boolean) {
    this.seleccion.update((s) => { const n = new Set(s); if (marcado) n.add(id); else n.delete(id); return n; });
  }
  /** Un almacén que ya está en otro grupo no se puede elegir aquí (cada almacén va en un solo grupo). */
  enOtroGrupo(bodegaId: string): string | null {
    const g = this.grupos().find((x) => x.id !== this.editandoId() && x.miembros.includes(bodegaId));
    return g?.nombre ?? null;
  }
  async guardar() {
    if (!this.nombre().trim() || this.guardando()) return;
    this.guardando.set(true);
    try {
      const { error } = await this.supabase.client.rpc('bodega_grupo_guardar', {
        p_id: this.editandoId(), p_nombre: this.nombre(), p_descripcion: this.descripcion() || null, p_bodegas: [...this.seleccion()],
      });
      if (error) throw error;
      this.toast.success(this.i18n.t('Grupo guardado'));
      this.drawer.set(false);
      this.abierto.set(null);
      await this.cargar();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo guardar'), presentarError(e, { pantalla: 'el grupo de almacenes', accion: 'guardar el grupo' }).mensajeUsuario);
    } finally {
      this.guardando.set(false);
    }
  }
  async archivar(g: Grupo) {
    try {
      const { error } = await this.supabase.client.rpc('bodega_grupo_archivar', { p_id: g.id });
      if (error) throw error;
      this.toast.success(this.i18n.t('Grupo quitado'));
      this.abierto.set(null);
      await this.cargar();
    } catch (e: unknown) {
      this.toast.error(this.i18n.t('No se pudo quitar el grupo'), presentarError(e, { pantalla: 'el grupo de almacenes' }).mensajeUsuario);
    }
  }
}
