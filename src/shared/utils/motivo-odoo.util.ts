/**
 * EB-13 — convierte el estado/error de sincronización de un conduce con Odoo en texto claro para la persona,
 * con la acción que sigue. El texto técnico crudo no se muestra (BS2): queda en Tecnología › Odoo.
 * `t` es el traductor (i18n.t) para que las frases salgan en el idioma del usuario.
 */
export interface MotivoOdoo { texto: string; accion: string | null }

export function motivoOdooLegible(estado: string, error: string | null | undefined, t: (k: string) => string): MotivoOdoo {
  const e = (error ?? '').trim();
  if (estado === 'sincronizado') return { texto: t('Publicado en Odoo.'), accion: null };
  if (/ubicaci[oó]n de obra/i.test(e)) {
    return { texto: t('Falta la ubicación de esta obra en Odoo.'), accion: t('Tecnología debe homologarla en Tecnología › Homologación; el conduce saldrá solo después.') };
  }
  if (/Invalid field|move_ids_without_package/i.test(e)) {
    return { texto: t('Odoo cambió de versión y SGC usaba un campo antiguo. Ya se corrigió.'), accion: t('Tecnología puede reintentar el envío.') };
  }
  if (/sin_stock|sin existencias|stock insuficiente/i.test(e)) {
    return { texto: t('Odoo no tiene existencias suficientes en el almacén de origen.'), accion: t('Revisa el stock del almacén en Odoo; luego Tecnología reintenta.') };
  }
  if (estado === 'incierto') {
    return { texto: t('No se pudo confirmar si Odoo recibió el conduce.'), accion: t('Tecnología lo verifica antes de reintentar para no duplicarlo.') };
  }
  if (estado === 'pendiente' && !e) {
    return { texto: t('Esperando su turno para publicarse en Odoo.'), accion: t('Sale solo en uno o dos minutos; no hay que hacer nada.') };
  }
  if (e) {
    const limpio = e.replace(/\s*\[[a-z_]+:[\s\S]*\]\s*$/i, '').trim();
    return { texto: limpio || t('Odoo no pudo publicar este conduce.'), accion: t('Avisa a Tecnología con el número del conduce.') };
  }
  return { texto: t('Odoo no pudo publicar este conduce.'), accion: t('Avisa a Tecnología con el número del conduce.') };
}
