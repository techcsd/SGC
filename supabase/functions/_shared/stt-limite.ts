// El proveedor de transcripción limita cuánto audio acepta por hora (Groq, plan gratis: 30 min). Ese tope se pasa
// esperando; no es lo mismo que quedarse sin saldo. Aquí se distingue, sin red ni Deno, para poder probarlo.
export type FalloStt = 'espera' | 'demasiado_largo' | 'sin_saldo' | 'otro';

export function clasificarFalloStt(mensaje: string): FalloStt {
  if (/insufficient_quota|insufficient credit|billing/i.test(mensaje)) return 'sin_saldo';
  if (!/^STT 429\b|rate limit/i.test(mensaje)) return 'otro';
  // «Limit 1800, Used 0, Requested 2931»: si el pedido solo ya pasa del tope, esperar no sirve.
  const limite = Number(/\bLimit (\d+)/.exec(mensaje)?.[1]);
  const pedido = Number(/\bRequested (\d+)/.exec(mensaje)?.[1]);
  return limite && pedido > limite ? 'demasiado_largo' : 'espera';
}

export function mensajeEnEspera(hechas: number, total: number): string {
  return `Transcritas ${hechas} de ${total} partes. El servicio limita cuánto audio acepta por hora: sigue sola, no hay que volver a grabar.`;
}
