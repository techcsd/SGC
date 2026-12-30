// _shared/drive-sugerencias.ts — EO2-f: «N de M con este rol» sobre las carpetas de Drive compartidas.
// Solo METADATOS (id y nombre de carpeta). No lee contenido y no comparte nada.
import { GoogleTokenError } from "./google-token.ts";

/** Se intenta primero el más estrecho; la delegación de Workspace solo entrega el que esté autorizado. */
export const SCOPES_DRIVE_LECTURA = [
  "https://www.googleapis.com/auth/drive.metadata.readonly",
  "https://www.googleapis.com/auth/drive.readonly",
];

export const UMBRAL_ROL = 0.5;
const MAX_PAGINAS = 5;
const MAX_PERSONAS = 40;

export interface Carpeta { id: string; nombre: string }
export interface Sugerencia { carpeta_id: string; nombre: string; con_rol: number; total_rol: number }
export interface GrupoRol { rol_id: number; correos: string[] }
export interface Resultado { disponible: boolean; carpetas: Sugerencia[]; motivo?: string }

export interface Deps {
  /** access_token de Google para `correo` con `scope`; lanza GoogleTokenError si Google lo rechaza. */
  token: (correo: string, scope: string) => Promise<string>;
  fetchFn?: typeof fetch;
}

/** Carpetas compartidas (con la persona o por la persona) que ve `correo`. */
export async function carpetasCompartidas(accessToken: string, fetchFn: typeof fetch = fetch): Promise<Carpeta[]> {
  const out: Carpeta[] = [];
  let pageToken = "";
  for (let p = 0; p < MAX_PAGINAS; p++) {
    const url = new URL("https://www.googleapis.com/drive/v3/files");
    url.searchParams.set("q", "mimeType='application/vnd.google-apps.folder' and trashed=false");
    url.searchParams.set("fields", "nextPageToken,files(id,name,shared,ownedByMe,driveId)");
    url.searchParams.set("pageSize", "1000");
    url.searchParams.set("corpora", "allDrives");
    url.searchParams.set("includeItemsFromAllDrives", "true");
    url.searchParams.set("supportsAllDrives", "true");
    if (pageToken) url.searchParams.set("pageToken", pageToken);
    const res = await fetchFn(url, { headers: { Authorization: `Bearer ${accessToken}` } });
    if (!res.ok) throw new Error(`drive:${res.status}`);
    // deno-lint-ignore no-explicit-any
    const data = await res.json() as any;
    for (const f of data.files ?? []) {
      if (f.shared || f.driveId || f.ownedByMe === false) out.push({ id: f.id, nombre: f.name });
    }
    pageToken = data.nextPageToken ?? "";
    if (!pageToken) break;
  }
  return out;
}

/** Carpetas que tiene ≥50 % de las personas de un rol; si vale en varios roles queda la proporción más alta. */
export function sugerir(grupos: GrupoRol[], porCorreo: Map<string, Carpeta[]>): Sugerencia[] {
  const mejor = new Map<string, Sugerencia>();
  for (const g of grupos) {
    const leidos = g.correos.filter((c) => porCorreo.has(c));
    if (leidos.length === 0) continue;
    const cuenta = new Map<string, { nombre: string; n: number }>();
    for (const c of leidos) {
      for (const f of new Map(porCorreo.get(c)!.map((x) => [x.id, x])).values()) {
        const v = cuenta.get(f.id) ?? { nombre: f.nombre, n: 0 };
        v.n++;
        cuenta.set(f.id, v);
      }
    }
    for (const [id, v] of cuenta) {
      if (v.n / leidos.length < UMBRAL_ROL) continue;
      const previa = mejor.get(id);
      if (!previa || v.n / leidos.length > previa.con_rol / previa.total_rol) {
        mejor.set(id, { carpeta_id: id, nombre: v.nombre, con_rol: v.n, total_rol: leidos.length });
      }
    }
  }
  return [...mejor.values()].sort((a, b) => (b.con_rol / b.total_rol) - (a.con_rol / a.total_rol) || a.nombre.localeCompare(b.nombre));
}

/** Lee las carpetas de cada persona y sugiere. Sin delegación o sin ninguna lectura → disponible:false. */
export async function sugerenciasPorRol(grupos: GrupoRol[], deps: Deps): Promise<Resultado> {
  const correos = [...new Set(grupos.flatMap((g) => g.correos))].slice(0, MAX_PERSONAS);
  if (correos.length === 0) return { disponible: true, carpetas: [], motivo: "sin_companeros" };
  const porCorreo = new Map<string, Carpeta[]>();
  let scopes = SCOPES_DRIVE_LECTURA;
  for (const correo of correos) {
    for (const scope of scopes) {
      try {
        const token = await deps.token(correo, scope);
        porCorreo.set(correo, await carpetasCompartidas(token, deps.fetchFn));
        scopes = [scope];
        break;
      } catch (e) {
        // El alcance no está delegado: probar el siguiente. Cualquier otro fallo es de esta persona.
        if (e instanceof GoogleTokenError && /unauthorized_client|invalid_scope/.test(e.codigo)) continue;
        console.error("drive-sugerencias:", e instanceof Error ? e.message.slice(0, 120) : "error");
        break;
      }
    }
  }
  if (porCorreo.size === 0) return { disponible: false, carpetas: [], motivo: "sin_delegacion" };
  return { disponible: true, carpetas: sugerir(grupos, porCorreo) };
}
