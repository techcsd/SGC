// EB-F8 -- pausa POR AGENTE (clave `agente_<clave>_pausado` en sgc.parametros, via sgc.agente_pausado).
// Se suma al interruptor global agentes_pausa_total; si falla la lectura NO se bloquea (falla abierta: el global sigue mandando).
// deno-lint-ignore no-explicit-any
export async function agenteEnPausa(svc: any, clave: string): Promise<boolean> {
  try {
    const { data } = await svc.rpc("agente_pausado", { p_clave: clave });
    return data === true;
  } catch {
    return false;
  }
}
