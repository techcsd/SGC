// AUTO-GENERADO por scripts/gen-version.mjs (hook prebuild/prestart). No editar a mano.
export const APP_VERSION = '1.236.1';
export const APP_VERSION_TITULO: string | null = "Los cortes de conexión ya no se reportan como errores de la app";
export const APP_VERSION_CAMBIOS: { t: string; d: string; m?: string }[] = [{"t":"arreglo","m":"Tecnología","d":"Un fallo de red mientras el equipo está sin conexión (por ejemplo «NetworkError when attempting to fetch resource») ya no llega al panel de errores como si fuera un bug cuando el equipo está sin conexión o cuando la petición se cortó al salir o recargar la página. En cualquier otro caso se sigue reportando, marcado como fallo de red."}];
export const APP_VERSION_URL: string | null = "https://github.com/techcsd/SGC/commit/c63f721";
