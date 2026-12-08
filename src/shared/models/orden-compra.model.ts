export type OrdenEstado = 'borrador' | 'aprobada' | 'recibida' | 'recibida_parcial' | 'cancelada';

export interface OrdenCompraItem {
  id?: string;
  orden_id?: string;
  articulo_id: string | null;
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  total: number;
}

export interface OrdenCompra {
  id: string;
  numero: string;
  proveedor_id: string;
  proveedor?: { nombre: string };
  proyecto_id: string | null;
  proyecto?: { nombre: string };
  estado: OrdenEstado;
  fecha: string;
  fecha_entrega_esperada: string | null;
  subtotal: number;
  impuesto: number;
  total: number;
  notas: string | null;
  items?: OrdenCompraItem[];
  created_at: string;
  // Z6
  destino?: 'proyecto' | 'oficina';
  aplica_impuesto?: boolean;
  es_prueba?: boolean;
  /** EF3 — id de la OC en Odoo; con valor, la OC ya no se edita en SGC. */
  odoo_id?: number | null;
}
