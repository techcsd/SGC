// EM18 — confirmación de una edición dentro del chat (elicitation). Puro, para probarlo sin servidor.
export interface PorConfirmar { borradorId: string; mensaje: string }

const fmt = (v: unknown) => v === null || v === undefined || v === "" ? "—" : typeof v === "object" ? JSON.stringify(v) : String(v);

export function textoCambios(antes: Record<string, unknown> | undefined, despues: Record<string, unknown> | undefined): string {
  const lineas = Object.keys(despues ?? {}).map((k) => `• ${k}: ${fmt(antes?.[k])} → ${fmt(despues?.[k])}`);
  return `¿Aplico este cambio en el SGC?\n${lineas.join("\n")}`.slice(0, 1500);
}

/** «enlace»: el cliente no puede preguntar, o la persona no aceptó → queda el borrador. Solo un `true` explícito aplica. */
export function pedirConfirmacion(
  capacidades: { elicitation?: unknown } | undefined,
  respuestas: Record<string, unknown> | undefined,
  contenido: { confirmar?: unknown } | undefined,
): "enlace" | "preguntar" | "aplicar" {
  if (!capacidades?.elicitation) return "enlace";
  if (respuestas?.confirmar === undefined) return "preguntar";
  return contenido?.confirmar === true ? "aplicar" : "enlace";
}
