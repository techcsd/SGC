/** Momentos en que el operador registra el horómetro. Espejo de `csd-app/core/util/alquiler.util.ts`. */
export type MomentoLectura = 'inicio_dia' | 'pausa_comida' | 'pausa' | 'reanudar' | 'fin_jornada';

export const MOMENTOS_LECTURA: { id: MomentoLectura; etiqueta: string; ayuda: string; hora: string }[] = [
  { id: 'inicio_dia', etiqueta: 'Inicio del día', ayuda: 'Cuando arranca a trabajar', hora: '07:00' },
  { id: 'pausa_comida', etiqueta: 'Pausa de comida', ayuda: 'Cuando para a comer', hora: '12:00' },
  { id: 'pausa', etiqueta: 'Pausa', ayuda: 'Otra parada (clima, espera…)', hora: '15:00' },
  { id: 'reanudar', etiqueta: 'Volvió al trabajo', ayuda: 'Cuando retoma después de una pausa', hora: '13:00' },
  { id: 'fin_jornada', etiqueta: 'Fin de jornada', ayuda: 'Cuando termina el día', hora: '17:00' },
];

/** Qué sigue según la última lectura del día (solo sugiere; la persona elige). */
export function momentoSugerido(ultimo: string | null): MomentoLectura {
  if (!ultimo) return 'inicio_dia';
  if (ultimo === 'pausa_comida' || ultimo === 'pausa') return 'reanudar';
  if (ultimo === 'fin_jornada') return 'inicio_dia';
  return 'fin_jornada';
}

/** null = ahora (hoy). Un día pasado se guarda con su fecha y hora de República Dominicana. */
export function momentoDeLectura(fecha: string, hora: string, hoy: string): string | null {
  return fecha === hoy ? null : `${fecha}T${hora || '12:00'}:00-04:00`;
}
