import type { AnalisisReunion, HablanteAsignado, ModoReproceso } from '../../../../shared/services/reuniones.service';

export interface FilaVoz {
  etiqueta: string;
  minutos: number | null;
  cita: string | null;
  sugerido: string | null;
  usuario_id: string | null;
  nombre: string | null;
}

/** EO7 — «¿Quién es quién?»: con voces separadas sale de la transcripción; sin ellas, de lo que detectó el modelo. */
export function filasVoces(
  transcripcion: { segundo: number; texto: string; hablante?: string }[],
  detectados: NonNullable<AnalisisReunion['hablantes']>,
  asignados: HablanteAsignado[],
): FilaVoz[] {
  const voces = [...new Set(transcripcion.map((s) => s.hablante).filter((h): h is string => !!h))];
  const base = voces.length
    ? voces.map((etiqueta) => {
      const seg = transcripcion.reduce((t, s, i) => s.hablante === etiqueta ? t + Math.max(0, (transcripcion[i + 1]?.segundo ?? s.segundo) - s.segundo) : t, 0);
      return { etiqueta, minutos: Math.max(1, Math.round(seg / 60)), cita: transcripcion.find((s) => s.hablante === etiqueta)!.texto.slice(0, 160), sugerido: null as string | null };
    })
    : detectados.map((h) => ({ etiqueta: h.etiqueta, minutos: null, cita: null, sugerido: h.nombre_probable ?? null }));
  return base.map((f) => {
    const a = asignados.find((x) => x.etiqueta === f.etiqueta);
    return { ...f, usuario_id: a?.usuario_id ?? null, nombre: a?.usuarios?.nombre ?? null };
  });
}

/** EO11 — estimado a partir de lo que costó la vez anterior (dictado ≈ US$0.006 por minuto). */
export function costoReproceso(modo: ModoReproceso, previo: number | null, segundos: number | null): number | null {
  if (previo == null) return null;
  const dictado = ((segundos ?? 0) / 60) * 0.006;
  const analisis = Math.max(0.05, previo - dictado);
  return modo === 'reanalizar' ? analisis : analisis + dictado;
}
