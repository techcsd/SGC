// EK3c — a qué producto (app) llega cada aviso cuando una persona tiene CSD App y CSD Chat.
// Regla: los MENSAJES van a CSD Chat si la persona tiene un dispositivo activo de CSD Chat (o lo
// eligió), si no a CSD App; los DEMÁS avisos (tareas, flota…) siguen en CSD App / SGC web, nunca en CSD Chat.
export type Producto = "csd_app" | "csd_chat" | "sgc_web";
export type PreferenciaMensajes = "auto" | "csd_chat" | "csd_app" | "ambas";

const SIN_CHAT: Producto[] = ["csd_app", "sgc_web"];

export function normalizarPreferencia(v: unknown): PreferenciaMensajes {
  return v === "csd_chat" || v === "csd_app" || v === "ambas" ? v : "auto";
}

/** Productos permitidos para un aviso de una persona, dado lo que tiene instalado/activo. */
export function productosPermitidos(
  tipoAviso: string | null | undefined,
  preferencia: PreferenciaMensajes,
  tiene: ReadonlySet<Producto>,
): Set<Producto> {
  if (tipoAviso !== "mensaje") return new Set(SIN_CHAT);
  const tieneChat = tiene.has("csd_chat");
  switch (preferencia) {
    case "ambas": return new Set<Producto>(["csd_app", "csd_chat", "sgc_web"]);
    case "csd_app": return new Set(SIN_CHAT);
    case "csd_chat": return tieneChat ? new Set<Producto>(["csd_chat"]) : new Set(SIN_CHAT);
    default: return tieneChat ? new Set<Producto>(["csd_chat"]) : new Set(SIN_CHAT);
  }
}

export interface Destino { usuario_id: string; producto?: string | null }

/** Filtra una lista de dispositivos (tokens o suscripciones web) según la regla de arriba. */
export function filtrarPorProducto<T extends Destino>(
  tipoAviso: string | null | undefined,
  dispositivos: T[],
  preferenciaPorUsuario: ReadonlyMap<string, PreferenciaMensajes>,
  todos: Destino[] = dispositivos,
): T[] {
  const tienePorUsuario = new Map<string, Set<Producto>>();
  for (const d of todos) {
    const s = tienePorUsuario.get(d.usuario_id) ?? new Set<Producto>();
    s.add((d.producto as Producto) || "csd_app");
    tienePorUsuario.set(d.usuario_id, s);
  }
  return dispositivos.filter((d) => {
    const permitidos = productosPermitidos(
      tipoAviso,
      preferenciaPorUsuario.get(d.usuario_id) ?? "auto",
      tienePorUsuario.get(d.usuario_id) ?? new Set(),
    );
    return permitidos.has((d.producto as Producto) || "csd_app");
  });
}
