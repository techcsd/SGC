// _shared/cors.ts — CY21 punto 1. CORS por lista de orígenes permitidos, en vez
// de "Access-Control-Allow-Origin": "*". Mismo patrón que ya probó la edge
// odoo-api (PR #22): Vary: Origin + Access-Control-Max-Age + headers/métodos
// explícitos, origen reflejado SOLO si está en la lista.
//
// Nota: esto solo importa para llamadas desde un NAVEGADOR o un WebView
// (la web, la PWA, y la app nativa csd-app vía Capacitor). Llamadas
// servidor-a-servidor (pg_cron, otra edge, webhooks de terceros) no envían
// `Origin` y no aplican CORS — restringir la lista no les afecta en nada.
//
// FIX (26-oct-2026, hallazgo de la sesión PROMPT-119 de csd-app, verificado
// en vivo contra dev): la lista original asumía "solo navegador/PWA" y
// olvidó el WebView de Capacitor (csd-app, hijo de este repo). Capacitor NO
// usa el dominio real de la app como Origin -- sirve el bundle desde un
// esquema propio: `https://localhost` en Android (confirmado real, csd-app
// no override `server.androidScheme`) y `capacitor://localhost` en iOS (el
// default de Capacitor cuando no hay `server.iosScheme` -- csd-app hoy es
// Android-only pero `ios-templates/` ya anticipa un futuro puerto, así que
// se agrega preventivamente). Sin esto, TODA llamada desde el APK nativo a
// cualquier edge que use `corsHeaders()` queda sin `Access-Control-Allow-
// Origin` -- el navegador/WebView bloquea la respuesta aunque el servidor
// sí la procesó.
export const ORIGENES_SGC = [
  "https://sgcconstructorasd.com",
  // DB7 (29-oct-2026): www existe en Vercel (307 → apex). El redirect cubre la
  // navegación, pero si algún día sirve la app directa (o un proxy conserva el
  // host), el preflight no debe morir mudo. Verificado: el preflight real a
  // `assistant` con Origin www devolvía 204 SIN Access-Control-Allow-Origin.
  "https://www.sgcconstructorasd.com",
  "https://dev.sgcconstructorasd.com",
  // ED5 — dirección antigua de Vercel: sigue en uso (Artículos/Categorías fallaban con «transporte» por CORS).
  "https://sgc-ashen.vercel.app",
  "https://app.sgcconstructorasd.com",
  "https://app-dev.sgcconstructorasd.com",
  // EK3 — CSD Chat (PWA aparte, proyecto Vercel propio; misma cuenta y mismo backend que el SGC).
  "https://chat.sgcconstructorasd.com",
  "https://chat-dev.sgcconstructorasd.com",
  "http://localhost:4200",
  "https://localhost", // Capacitor Android (csd-app, server.androidScheme default)
  "capacitor://localhost", // Capacitor iOS (csd-app, server.iosScheme default -- aún no construido, preventivo)
];

const BASE_HEADERS: Record<string, string> = {
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-sgc-client",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Max-Age": "86400",
  "Vary": "Origin",
};

/**
 * Cabeceras CORS para una request puntual. Si el `Origin` está en la lista
 * (o en `extra`, para edges que necesitan un header adicional como
 * `x-sync-secret`), se refleja; si no, se omite `Access-Control-Allow-Origin`
 * (el navegador bloqueará la respuesta, como se espera de un origen no
 * autorizado).
 */
export function corsHeaders(req: Request, opts: { origenes?: string[]; headersExtra?: string } = {}): Record<string, string> {
  const origenes = opts.origenes ?? ORIGENES_SGC;
  const base = opts.headersExtra
    ? { ...BASE_HEADERS, "Access-Control-Allow-Headers": `${BASE_HEADERS["Access-Control-Allow-Headers"]}, ${opts.headersExtra}` }
    : BASE_HEADERS;
  const origen = req.headers.get("Origin");
  return origen && origenes.includes(origen) ? { ...base, "Access-Control-Allow-Origin": origen } : base;
}
