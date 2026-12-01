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

// ED F8 -- pausa combinada: por agente (agente_<clave>_pausado) O global (agentes_pausa_total de ing_config_leer).
// Falla abierta como agenteEnPausa: si no se puede leer, el agente corre (son solo-detectar, sin efectos de negocio).
// deno-lint-ignore no-explicit-any
export async function agenteFrenado(svc: any, clave: string): Promise<boolean> {
  if (await agenteEnPausa(svc, clave)) return true;
  try {
    const { data } = await svc.rpc("ing_config_leer");
    const v = data?.agentes_pausa_total;
    return v === true || String(v).toLowerCase() === "true";
  } catch {
    return false;
  }
}
