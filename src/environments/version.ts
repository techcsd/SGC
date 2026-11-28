// AUTO-GENERADO por scripts/gen-version.mjs (hook prebuild/prestart). No editar a mano.
export const APP_VERSION = '1.233.0';
export const APP_VERSION_TITULO: string | null = "Retiro de material dañado sin cuarentena";
export const APP_VERSION_CAMBIOS: { t: string; d: string; m?: string }[] = [{"t":"mejora","m":"Inventario","d":"Al recibir un retiro de material dañado eliges en el acto qué se hace con él: descarte (se da de baja), devolución a proveedor o reparación (sale al taller y vuelve por una entrada). Ya no pasa por una cuarentena."},{"t":"mejora","m":"Inventario","d":"El movimiento sale directo de la obra al desecho o al proveedor en Odoo, en un solo paso y sin duplicarse."},{"t":"arreglo","m":"Inventario","d":"Se quitó la pestaña «Cuarentena (stock dañado)» de Retiros: ya no se usa."}];
export const APP_VERSION_URL: string | null = "https://github.com/techcsd/SGC/commit/30ea140";
