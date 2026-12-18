// _shared/calendario-reglas.ts — EK2: reglas PURAS del espejo de Google Calendar (sin red, sin BD).
// Decisiones documentadas:
//  · singleEvents=true: Google expande las series en ocurrencias sueltas; así cada fila es una cita
//    concreta con su fecha real (con singleEvents=false una serie semanal quedaría anclada a su primer
//    día, años atrás, y nunca caería en la ventana). Probado: el syncToken funciona igual con
//    singleEvents=true (la sincronización incremental debe repetir singleEvents/showDeleted).
//  · showDeleted=true: así llegan las citas canceladas/borradas como `status: cancelled` y se
//    borran del espejo (no se guardan: el espejo es solo lo vigente).
//  · Ventana de la sincronización COMPLETA: -30 / +180 días (timeMin/timeMax). La incremental no lleva
//    ventana (Google no permite mezclarla con syncToken) y solo trae lo que cambió.
//  · 410 (token vencido): se limpia el token y se hace una completa.

export const DOMINIO_EMPRESA = "@constructorasd.com";
export const DIAS_ATRAS = 30;
export const DIAS_ADELANTE = 180;
export const MS_DIA = 86_400_000;
/** Zona fija de la empresa (UTC-4 todo el año, sin horario de verano). */
export const OFFSET_RD = "-04:00";

export function esCorreoEmpresa(email: string | null | undefined): boolean {
  return (email ?? "").trim().toLowerCase().endsWith(DOMINIO_EMPRESA);
}

// deno-lint-ignore no-explicit-any
type Any = any;

export interface FilaEvento {
  usuario_id: string;
  google_id: string;
  titulo: string;
  lugar: string | null;
  inicio: string;
  fin: string | null;
  todo_el_dia: boolean;
  estado: "confirmado" | "tentativo" | "cancelado";
  privado: boolean;
  organizador: string | null;
  enlace_meet: string | null;
  asistentes: { email: string; nombre: string | null; respuesta: string | null }[];
  recurrencia: string | null;
  actualizado_google: string | null;
}

export type ResultadoMapeo =
  | { accion: "borrar"; google_id: string }
  | { accion: "guardar"; fila: FilaEvento }
  | { accion: "ignorar" };

function fechaGoogle(x: Any, fallbackFinDia = false): { iso: string; diaCompleto: boolean } | null {
  if (!x) return null;
  if (x.dateTime) return { iso: new Date(x.dateTime).toISOString(), diaCompleto: false };
  if (x.date) return { iso: new Date(`${x.date}T00:00:00${OFFSET_RD}`).toISOString(), diaCompleto: true };
  return fallbackFinDia ? null : null;
}

/** Convierte un evento de la API de Google en una acción sobre el espejo. */
export function mapearEvento(ev: Any, usuarioId: string): ResultadoMapeo {
  if (!ev?.id) return { accion: "ignorar" };
  const inicio = fechaGoogle(ev.start);
  // Cancelado (o resto sin fecha de un evento borrado): sale del espejo.
  if (ev.status === "cancelled" || !inicio) return { accion: "borrar", google_id: String(ev.id) };

  const yo = (ev.attendees ?? []).find((a: Any) => a?.self);
  // Si la persona rechazó la invitación, esa cita no es suya: no se muestra.
  if (yo?.responseStatus === "declined") return { accion: "borrar", google_id: String(ev.id) };

  const fin = fechaGoogle(ev.end);
  const privado = ev.visibility === "private" || ev.visibility === "confidential";
  const enlace = ev.hangoutLink
    ?? ev.conferenceData?.entryPoints?.find((e: Any) => e?.entryPointType === "video")?.uri
    ?? null;

  const fila: FilaEvento = {
    usuario_id: usuarioId,
    google_id: String(ev.id),
    titulo: privado ? "Ocupado" : (String(ev.summary ?? "").trim().slice(0, 300) || "(sin título)"),
    lugar: privado ? null : (ev.location ? String(ev.location).slice(0, 300) : null),
    inicio: inicio.iso,
    fin: fin?.iso ?? null,
    todo_el_dia: inicio.diaCompleto,
    estado: ev.status === "tentative" ? "tentativo" : "confirmado",
    privado,
    organizador: privado ? null : (ev.organizer?.email ?? null),
    enlace_meet: privado ? null : enlace,
    asistentes: privado ? [] : ((ev.attendees ?? []) as Any[]).slice(0, 50).map((a) => ({
      email: String(a.email ?? ""), nombre: a.displayName ?? null, respuesta: a.responseStatus ?? null,
    })),
    recurrencia: privado ? null : (ev.recurringEventId ?? ev.recurrence?.[0] ?? null),
    actualizado_google: ev.updated ? new Date(ev.updated).toISOString() : null,
  };
  return { accion: "guardar", fila };
}

export type Ventana =
  | { tipo: "incremental"; syncToken: string }
  | { tipo: "completa"; timeMin: string; timeMax: string };

/** Con token → incremental; sin token → completa (-30/+180 días). */
export function decidirVentana(syncToken: string | null | undefined, ahoraMs = Date.now()): Ventana {
  if (syncToken) return { tipo: "incremental", syncToken };
  return {
    tipo: "completa",
    timeMin: new Date(ahoraMs - DIAS_ATRAS * MS_DIA).toISOString(),
    timeMax: new Date(ahoraMs + DIAS_ADELANTE * MS_DIA).toISOString(),
  };
}

export type Veredicto =
  | { cual: "resync" }                       // 410: borrar token y hacer completa
  | { cual: "sin_permiso" }                  // la delegación no cubre a esta persona
  | { cual: "reintentar" }                   // cuota/transitorio: se reintenta en la próxima vuelta
  | { cual: "error" };

export interface RespuestaGoogleError { status: number; razon?: string | null }

/** Clasifica un fallo de la API de Calendar (no del token). */
export function clasificarErrorApi(r: RespuestaGoogleError): Veredicto {
  if (r.status === 410) return { cual: "resync" };
  const razon = (r.razon ?? "").toLowerCase();
  if (r.status === 429 || /ratelimit|quota/.test(razon) || r.status >= 500) return { cual: "reintentar" };
  if (r.status === 403 || r.status === 401 || r.status === 404) return { cual: "sin_permiso" };
  return { cual: "error" };
}

/** Clasifica un fallo al pedir el TOKEN (delegación de dominio). */
export function clasificarErrorToken(codigo: string): Veredicto {
  // invalid_grant = el correo no existe en el Workspace / delegación sin alcance; unauthorized_client = delegación sin autorizar.
  if (codigo === "invalid_grant" || codigo === "unauthorized_client" || codigo === "access_denied") return { cual: "sin_permiso" };
  return { cual: "error" };
}

export const MENSAJE_ERROR_SYNC = "No pudimos actualizar tu calendario de Google. Lo intentaremos de nuevo en unos minutos.";
export const MENSAJE_SIN_PERMISO = "Tu correo de empresa aún no tiene permiso para conectar el calendario. Avísale a Tecnología.";

/** Cuánto esperar entre pasadas del respaldo según haya canal push vigente o no. */
export function minutosMinimosEntreSync(canalVigente: boolean): number {
  return canalVigente ? 60 : 4;
}

/** Comparación en tiempo constante de dos strings (token del canal). */
export function iguales(a: string | null | undefined, b: string | null | undefined): boolean {
  if (!a || !b) return false;
  const ea = new TextEncoder().encode(a), eb = new TextEncoder().encode(b);
  let d = ea.length ^ eb.length;
  const n = Math.max(ea.length, eb.length);
  for (let i = 0; i < n; i++) d |= (ea[i] ?? 0) ^ (eb[i] ?? 0);
  return d === 0;
}

/** ¿El canal vence dentro de `horas`? (sin canal => false: eso se crea, no se renueva). */
export function canalPorVencer(expira: string | null | undefined, ahoraMs = Date.now(), horas = 36): boolean {
  if (!expira) return false;
  return new Date(expira).getTime() - ahoraMs < horas * 3_600_000;
}
