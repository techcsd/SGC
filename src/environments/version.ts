// AUTO-GENERADO por scripts/gen-version.mjs (hook prebuild/prestart). No editar a mano.
export const APP_VERSION = '1.229.0';
export const APP_VERSION_TITULO: string | null = "Ubicación en entradas y requisiciones";
export const APP_VERSION_CAMBIOS: { t: string; d: string; m?: string }[] = [{"t":"nuevo","m":"Inventario","d":"En una entrada sin orden de compra puedes elegir a qué ubicación del almacén entra el material (la principal viene preseleccionada) y el traslado a Odoo la respeta."},{"t":"nuevo","m":"Inventario","d":"Al aprobar una requisición puedes elegir de qué ubicación sale el material; el conduce que se genera sale de ahí. Si el almacén no tiene subdivisiones, nada cambia."}];
export const APP_VERSION_URL: string | null = "https://github.com/techcsd/SGC/commit/e472bce";
