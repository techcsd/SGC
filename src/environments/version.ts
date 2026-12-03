// AUTO-GENERADO por scripts/gen-version.mjs (hook prebuild/prestart). No editar a mano.
export const APP_VERSION = '1.239.1';
export const APP_VERSION_TITULO: string | null = "Días de ausencia se recalculan al cambiar las fechas y correo de respaldo con Brevo";
export const APP_VERSION_CAMBIOS: { t: string; d: string; m?: string }[] = [{"t":"arreglo","m":"RRHH","d":"En Ausencias, los días laborables de la solicitud ahora se recalculan al cambiar la fecha de inicio o de fin; antes el número se quedaba fijo."},{"t":"mejora","m":"Correo","d":"Los avisos por correo tienen un segundo proveedor de respaldo (Brevo): si el principal falla o se queda sin cuota, el correo sale igual."}];
export const APP_VERSION_URL: string | null = "https://github.com/techcsd/SGC/commit/fff6a82";
