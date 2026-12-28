// ED12/ED17 — utilidades puras de la pestaña «Borradores» del módulo Claude (sin Angular, testeables con vitest).

/**
 * Título de oficina de cada herramienta `proponer_*` del conector (supabase/functions/_shared/herramientas.ts).
 * Hay un test (claude-borradores.util.spec.ts) que FALLA si se registra una herramienta `proponer_*` sin título aquí.
 */
export const TITULO_BORRADOR: Record<string, string> = {
  proponer_tarea: 'Tarea',
  proponer_correccion_echada: 'Corrección de echada',
  proponer_correccion_bitacora: 'Corrección de bitácora',
  proponer_edicion_contrato_alquiler: 'Cambio en un contrato de alquiler',
  proponer_cambio_tarea: 'Cambio en una tarea',
  proponer_requisicion: 'Requisición',
  proponer_decision_requisicion: 'Aprobar o rechazar una requisición',
  proponer_vincular_oc_requisicion: 'Vincular órdenes de compra a una requisición',
  proponer_cerrar_requisicion: 'Cerrar una requisición',
  proponer_edicion_vehiculo: 'Editar un vehículo',
  proponer_edicion_proyecto: 'Editar un proyecto',
  proponer_edicion_personal_obra: 'Editar una persona de obra',
  proponer_edicion_mantenimiento: 'Editar un mantenimiento',
  proponer_edicion_reunion: 'Editar una reunión',
  proponer_edicion_requisicion: 'Editar una requisición',
  proponer_vehiculo: 'Vehículo nuevo',
  proponer_proyecto: 'Proyecto nuevo',
  proponer_cierre_conduces: 'Cerrar conduces viejos',
  proponer_transferencia_conduce: 'Ofrecer un conduce a otro chofer',
  proponer_contrato_alquiler: 'Contrato de alquiler de maquinaria',
  proponer_dia_alquiler: 'Reporte de un día de alquiler',
  proponer_conduce: 'Conduce',
  proponer_correccion_conduce: 'Corrección de un conduce',
  proponer_ruta: 'Ruta de transporte',
  proponer_orden_de_compra: 'Orden de compra',
  proponer_entrada_inventario: 'Entrada de inventario',
  proponer_solicitud_movimiento: 'Solicitud de movimiento de material',
  proponer_mantenimiento: 'Mantenimiento de vehículo',
  proponer_bitacora: 'Bitácora de obra',
  proponer_reunion: 'Reunión',
  proponer_cancelar_reunion: 'Cancelar una reunión',
  proponer_cerrar_acuerdo: 'Cerrar un acuerdo de reunión',
  proponer_decision_legal: 'Decisión de una aprobación legal',
  proponer_actualizacion_oc: 'Cambio en una orden de compra',
  proponer_alinear_oc_con_odoo: 'Alinear una orden de compra con Odoo',
  proponer_actualizacion_expediente: 'Cambio en un expediente legal',
  proponer_mensaje: 'Mensaje directo',
  proponer_cambio_envio_automatico: 'Encender o apagar un envío automático',
  proponer_probar_envio: 'Prueba de un envío automático',
  proponer_nota_de_version: 'Nota de versión',
  proponer_tipo_equipo: 'Tipo de equipo tecnológico',
  proponer_equipo_tecnologico: 'Equipo tecnológico',
  proponer_cambio_estado_equipo: 'Cambio de estado de un equipo',
  proponer_asignacion_equipo: 'Asignación de un equipo',
  proponer_equipos_tecnologicos_lote: 'Carga de varios equipos tecnológicos',
};

/** Un borrador caduca a las 24 h; por debajo de este umbral se destaca. */
export const BORRADOR_UMBRAL_URGENTE_MS = 4 * 3_600_000;

export interface CaducidadBorrador {
  /** Ya caducó (no debería listarse, pero la hora del equipo puede ir desfasada). */
  vencido: boolean;
  /** Caduca en menos de 4 h. */
  urgente: boolean;
  horas: number;
  minutos: number;
}

export function caducidadBorrador(expiraEn: string, ahora: number = Date.now()): CaducidadBorrador {
  const ms = Date.parse(expiraEn) - ahora;
  if (!Number.isFinite(ms) || ms <= 0) return { vencido: true, urgente: true, horas: 0, minutos: 0 };
  const totalMin = Math.max(1, Math.ceil(ms / 60_000));
  return { vencido: false, urgente: ms < BORRADOR_UMBRAL_URGENTE_MS, horas: Math.floor(totalMin / 60), minutos: totalMin % 60 };
}
