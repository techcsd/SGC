// AUTO-GENERADO por scripts/gen-version.mjs (hook prebuild/prestart). No editar a mano.
export const APP_VERSION = '1.247.4';
export const APP_VERSION_TITULO: string | null = "Ya se puede registrar combustible desde la web";
export const APP_VERSION_CAMBIOS: { t: string; d: string; m?: string }[] = [{"t":"arreglo","m":"Flota","d":"Registrar combustible desde la web volvía a fallar con un error de función duplicada en la base de datos. Quedó una sola versión y las echadas se registran de nuevo. Las echadas del 15-dic que no se pudieron registrar necesitan permiso de registro retroactivo de Flota."}];
export const APP_VERSION_URL: string | null = "https://github.com/techcsd/SGC/commit/b0d9785";
