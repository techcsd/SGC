// AUTO-GENERADO por scripts/gen-version.mjs (hook prebuild/prestart). No editar a mano.
export const APP_VERSION = '1.230.0';
export const APP_VERSION_TITULO: string | null = "Devolución a proveedor y existencias por ubicación";
export const APP_VERSION_CAMBIOS: { t: string; d: string; m?: string }[] = [{"t":"arreglo","m":"Inventario","d":"Una «Devolución a proveedor» ya sale hacia la ubicación de Proveedores de Odoo; antes el material quedaba en tránsito como pendiente de ubicación de obra."},{"t":"mejora","m":"Inventario","d":"Si eliges una ubicación de origen en el conduce, las existencias que ves y que se validan son las de esa ubicación, no las del almacén completo."}];
export const APP_VERSION_URL: string | null = "https://github.com/techcsd/SGC/commit/4de8f67";
