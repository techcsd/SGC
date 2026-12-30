/** Hotfix 1.252.1 — escuchar y reenviar el audio: cuentas sin estado. */

export function parteEnSegundo(partes: { segundos: number }[], segundo: number): { indice: number; dentro: number } {
  let resto = Math.max(0, segundo);
  for (let i = 0; i < partes.length - 1; i++) {
    if (resto < partes[i].segundos) return { indice: i, dentro: resto };
    resto -= partes[i].segundos;
  }
  return { indice: Math.max(0, partes.length - 1), dentro: Math.min(resto, partes.at(-1)?.segundos ?? 0) };
}

/** El minuto de la transcripción es corrido entre grabaciones; aquí vuelve a ser el de su audio. */
export function segundoEnGrabacion(
  todos: { segundo: number; grabacion?: string }[],
  seg: { segundo: number; grabacion?: string },
  unica: string,
): { grabacionId: string; segundo: number } {
  if (!seg.grabacion) return { grabacionId: unica, segundo: seg.segundo };
  const inicio = todos.find((s) => s.grabacion === seg.grabacion)?.segundo ?? 0;
  return { grabacionId: seg.grabacion, segundo: seg.segundo - inicio };
}

export function nombreParte(titulo: string, fechaIso: string, indice: number, total: number, path: string): string {
  const limpio = titulo.replace(/[\\/:*?"<>|]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 80) || 'Reunion';
  const parte = total > 1 ? ` parte ${indice + 1}` : '';
  return `${limpio} ${fechaIso.slice(0, 10)}${parte}.${path.split('.').pop() || 'm4a'}`;
}
