import { ChangeDetectionStrategy, Component, OnInit, inject, signal } from '@angular/core';
import { DecimalPipe } from '@angular/common';
import * as XLSX from 'xlsx';
import { SupabaseService } from '../../../core/services/supabase.service';
import { Skeleton } from '../../../../shared/components/skeleton/skeleton';
import { ErrorState } from '../../../../shared/ui/error-state/error-state';
import { TranslatePipe } from '../../../../shared/i18n/translate.pipe';

interface DuplicadoGrupo {
  nombre: string;
  cantidad: number;
  articulos: { codigo: string | null; nombre: string; odoo_product_id: number; stock_total: number; es_copia: boolean }[];
}
interface DatosRevisionOdoo {
  negativos: { producto: string; ubicacion: string; cantidad: number }[];
  almacenes_sin_vincular: { id: number; codigo: string; nombre: string }[];
  cuarentenas_activas: { id: number; ubicacion: string }[];
  /** Artículos de SGC enlazados a un producto archivado en Odoo (opcional: una edge anterior no lo manda). */
  vinculos_archivados?: { codigo: string | null; nombre: string; odoo_product_id: number; odoo_nombre: string }[];
}

/**
 * EG7 — «Revisar en Odoo» (Herramientas de Odoo, admin/Tecnología): lo que Chai debe depurar en Odoo —
 * artículos duplicados, saldos negativos, almacenes de Odoo sin bodega en SGC y cuarentenas aún activas.
 * Solo lectura; se descarga a Excel para dárselo a Chai.
 */
@Component({
  selector: 'app-inventario-revision-odoo',
  imports: [DecimalPipe, Skeleton, ErrorState, TranslatePipe],
  templateUrl: './revision-odoo.html',
  changeDetection: ChangeDetectionStrategy.OnPush,
})
export class RevisionOdoo implements OnInit {
  private supabase = inject(SupabaseService);

  loading = signal(true);
  error = signal<unknown>(null);
  duplicados = signal<DuplicadoGrupo[]>([]);
  revision = signal<DatosRevisionOdoo | null>(null);
  odooError = signal(false);

  async ngOnInit() {
    await this.cargar();
  }

  async cargar() {
    this.loading.set(true);
    this.error.set(null);
    this.odooError.set(false);
    try {
      const [dup, rev] = await Promise.allSettled([
        this.supabase.client.rpc('inventario_duplicados_odoo'),
        this.supabase.client.functions.invoke('odoo-revision', { body: {} }),
      ]);
      if (dup.status === 'fulfilled' && !dup.value.error) this.duplicados.set((dup.value.data ?? []) as DuplicadoGrupo[]);
      else throw (dup.status === 'fulfilled' ? dup.value.error : dup.reason);
      if (rev.status === 'fulfilled' && !rev.value.error && (rev.value.data as { ok?: boolean })?.ok) this.revision.set(rev.value.data as DatosRevisionOdoo);
      else this.odooError.set(true);
    } catch (e: unknown) {
      this.error.set(e);
    } finally {
      this.loading.set(false);
    }
  }

  descargarExcel() {
    const wb = XLSX.utils.book_new();
    const filasDup = this.duplicados().flatMap((g) => g.articulos.map((a) => ({
      Grupo: g.nombre, Codigo: a.codigo ?? '', Nombre: a.nombre, 'Id Odoo': a.odoo_product_id, 'Existencia en SGC': a.stock_total, 'Es copia': a.es_copia ? 'Sí' : 'No',
    })));
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(filasDup), 'Duplicados');
    const r = this.revision();
    if (r) {
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.negativos.map((n) => ({ Producto: n.producto, Ubicacion: n.ubicacion, Cantidad: n.cantidad }))), 'Negativos');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.almacenes_sin_vincular.map((a) => ({ 'Id Odoo': a.id, Codigo: a.codigo, Almacen: a.nombre }))), 'Almacenes sin vincular');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet(r.cuarentenas_activas.map((c) => ({ 'Id Odoo': c.id, Ubicacion: c.ubicacion }))), 'Cuarentenas activas');
      XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet((r.vinculos_archivados ?? []).map((v) => ({ Codigo: v.codigo ?? '', 'Articulo en SGC': v.nombre, 'Id Odoo': v.odoo_product_id, 'Producto archivado en Odoo': v.odoo_nombre }))), 'Enlazados a archivados');
    }
    XLSX.writeFile(wb, `revisar-en-odoo-${new Date().toISOString().slice(0, 10)}.xlsx`);
  }
}
