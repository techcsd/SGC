// BS2 — el usuario nunca ve el error crudo de Google; el detalle técnico va al log de la edge.
import { GoogleTokenError } from "./google-token.ts";

// Errores de configuración (cuenta organizadora inexistente, permiso no delegado): reintentar no sirve.
const DE_CONFIGURACION = ["invalid_grant", "unauthorized_client", "invalid_client"];

export function errorCalendar(e: unknown): { estado: "no_conectado" | "error"; mensaje: string } {
  if (e instanceof GoogleTokenError && DE_CONFIGURACION.includes(e.codigo)) {
    return {
      estado: "no_conectado",
      mensaje: "Calendar no conectado. Copia la invitación y mándala tú — avísale a Tecnología que falta configurar Google Calendar.",
    };
  }
  return { estado: "error", mensaje: "Google Calendar no respondió. Reintenta; si sigue igual, avisa a Tecnología." };
}
