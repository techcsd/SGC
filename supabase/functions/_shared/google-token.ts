// _shared/google-token.ts — EK2: token de cuenta de servicio de Google (domain-wide delegation),
// parametrizado por correo (`sub`) y scope. Sale de reuniones-mi-calendario para que lo compartan
// ese edge y calendario-sync. Flujo "service account JWT bearer". El scope por defecto es SOLO lectura.

export const SCOPE_CALENDAR_READONLY = "https://www.googleapis.com/auth/calendar.readonly";

export interface CuentaServicioGoogle { client_email: string; private_key: string }

/** Error de token de Google. `codigo` = error OAuth (invalid_grant, unauthorized_client…). */
export class GoogleTokenError extends Error {
  codigo: string;
  status: number;
  constructor(codigo: string, status: number, detalle: string) {
    // Mismo prefijo que antes: reuniones-mi-calendario clasifica por regex sobre el mensaje.
    super(`google_token:${detalle}`);
    this.name = "GoogleTokenError";
    this.codigo = codigo;
    this.status = status;
  }
}

function base64url(bytes: Uint8Array | string): string {
  const b = typeof bytes === "string" ? new TextEncoder().encode(bytes) : bytes;
  let bin = "";
  for (const x of b) bin += String.fromCharCode(x);
  return btoa(bin).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function pemToArrayBuffer(pem: string): ArrayBuffer {
  const clean = pem.replace(/-----BEGIN PRIVATE KEY-----/, "").replace(/-----END PRIVATE KEY-----/, "").replace(/\s+/g, "");
  const bin = atob(clean);
  const buf = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) buf[i] = bin.charCodeAt(i);
  return buf.buffer;
}

export interface OpcionesToken {
  /** JSON de la cuenta de servicio (string tal como está en el secret). */
  saJson: string;
  /** Correo de la persona a la que se "suplanta" (delegación de dominio). */
  subject: string;
  scope?: string;
  /** Inyectable en pruebas. */
  fetchFn?: typeof fetch;
  /** Segundos desde epoch, inyectable en pruebas. */
  ahora?: number;
}

/** Pide un access_token de Google para `subject`. Lanza GoogleTokenError si Google lo rechaza. */
export async function tokenGoogle(o: OpcionesToken): Promise<string> {
  const sa = JSON.parse(o.saJson) as CuentaServicioGoogle;
  const f = o.fetchFn ?? fetch;
  const header = base64url(JSON.stringify({ alg: "RS256", typ: "JWT" }));
  const now = o.ahora ?? Math.floor(Date.now() / 1000);
  const claims = base64url(JSON.stringify({
    iss: sa.client_email,
    scope: o.scope ?? SCOPE_CALENDAR_READONLY,
    aud: "https://oauth2.googleapis.com/token",
    sub: o.subject,
    iat: now, exp: now + 3600,
  }));
  const signingInput = `${header}.${claims}`;
  const key = await crypto.subtle.importKey(
    "pkcs8", pemToArrayBuffer(sa.private_key), { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" }, false, ["sign"],
  );
  const sig = await crypto.subtle.sign("RSASSA-PKCS1-v1_5", key, new TextEncoder().encode(signingInput));
  const jwt = `${signingInput}.${base64url(new Uint8Array(sig))}`;

  const res = await f("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: `grant_type=${encodeURIComponent("urn:ietf:params:oauth:grant-type:jwt-bearer")}&assertion=${jwt}`,
  });
  // deno-lint-ignore no-explicit-any
  const tok = await res.json().catch(() => ({})) as any;
  if (!res.ok || !tok.access_token) {
    throw new GoogleTokenError(String(tok?.error ?? "desconocido"), res.status, JSON.stringify(tok).slice(0, 300));
  }
  return tok.access_token as string;
}
