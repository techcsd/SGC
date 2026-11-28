// EB-10 — clasifica el error de Resend: la cuota agotada NO es un fallo, es espera.
export type ErrorResend = "cuota_mensual" | "cuota_diaria" | "otro";

export function clasificarErrorResend(texto: string): ErrorResend {
  if (!/quota_exceeded|reached your (daily|monthly)/i.test(texto)) return "otro";
  return /monthly/i.test(texto) ? "cuota_mensual" : "cuota_diaria";
}
