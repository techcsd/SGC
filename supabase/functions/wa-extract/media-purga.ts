// media-purga.ts — EI: borra de la Storage API los adjuntos de WhatsApp encolados por sgc.wa_purgar_mensajes_viejos().
// Lógica con el cliente inyectado (sin red) para poder probarla. Solo borra de la cola lo que Storage confirmó borrar.
// deno-lint-ignore no-explicit-any
type Any = any;

export interface ResultadoPurgaMedia { tandas: number; encolados_leidos: number; borrados: number; errores: string[] }

export async function purgarMediaEncolada(
  sb: Any,
  { bucket = "wa-media", tamTanda = 100, maxTandas = 20 }: { bucket?: string; tamTanda?: number; maxTandas?: number } = {},
): Promise<ResultadoPurgaMedia> {
  const res: ResultadoPurgaMedia = { tandas: 0, encolados_leidos: 0, borrados: 0, errores: [] };
  for (let i = 0; i < maxTandas; i++) {
    const { data, error } = await sb.from("wa_media_por_borrar").select("path").order("encolado_en").limit(tamTanda);
    if (error) { res.errores.push(`leer cola: ${error.message}`); break; }
    const paths: string[] = (data ?? []).map((r: Any) => String(r.path)).filter(Boolean);
    if (!paths.length) break;
    res.tandas++;
    res.encolados_leidos += paths.length;
    const { error: eRm } = await sb.storage.from(bucket).remove(paths);
    if (eRm) { res.errores.push(`storage.remove: ${eRm.message}`); break; } // no se toca la cola: se reintenta mañana
    const { error: eDel } = await sb.from("wa_media_por_borrar").delete().in("path", paths);
    if (eDel) { res.errores.push(`vaciar cola: ${eDel.message}`); break; }
    res.borrados += paths.length;
    if (paths.length < tamTanda) break;
  }
  return res;
}
