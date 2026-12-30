// EO7 — separar voces con un proveedor externo (AssemblyAI). APAGADO: solo corre si existen
// STT_DIARIZE_PROVIDER=assemblyai y ASSEMBLYAI_API_KEY. Sin eso, todo sigue como siempre.
const BASE = "https://api.assemblyai.com/v2";
const MARCA = "VOCES:";

export interface DiarizacionConfig { apiKey: string }
export interface Turno { inicio: number; hablante: string; texto: string }

export function resolverDiarizacion(env: (k: string) => string | undefined): DiarizacionConfig | null {
  const apiKey = env("ASSEMBLYAI_API_KEY");
  return env("STT_DIARIZE_PROVIDER") === "assemblyai" && apiKey ? { apiKey } : null;
}

export async function transcribirConVoces(
  blob: Blob, cfg: DiarizacionConfig, terminos: string[],
  opts: { fetch?: typeof fetch; esperaMs?: number; maxIntentos?: number } = {},
): Promise<Turno[]> {
  const f = opts.fetch ?? fetch;
  const headers = { authorization: cfg.apiKey };
  const pedir = async (ruta: string, init?: RequestInit) => {
    const r = await f(`${BASE}${ruta}`, init ?? { headers });
    if (!r.ok) throw new Error(`STT ${r.status}: ${(await r.text()).slice(0, 300)}`);
    return await r.json();
  };
  const { upload_url } = await pedir("/upload", { method: "POST", headers, body: blob });
  const { id } = await pedir("/transcript", {
    method: "POST",
    headers: { ...headers, "content-type": "application/json" },
    body: JSON.stringify({ audio_url: upload_url, speaker_labels: true, language_code: "es", keyterms_prompt: terminos.slice(0, 200) }),
  });
  for (let i = 0; i < (opts.maxIntentos ?? 60); i++) {
    const t = await pedir(`/transcript/${id}`);
    if (t.status === "completed") {
      return (t.utterances ?? []).map((u: { speaker: string; start: number; text: string }) => ({ inicio: u.start / 1000, hablante: u.speaker, texto: u.text }));
    }
    if (t.status === "error") throw new Error(`STT diarización: ${t.error}`);
    await new Promise((r) => setTimeout(r, opts.esperaMs ?? 3000));
  }
  throw new Error("STT diarización: se agotó la espera");
}

/** Lo que se guarda en `reunion_grabacion_partes.texto` cuando hay voces. */
export const guardarTurnos = (t: Turno[]) => MARCA + JSON.stringify(t);
export const leerParte = (texto: string): string | Turno[] => (texto.startsWith(MARCA) ? JSON.parse(texto.slice(MARCA.length)) : texto);

/** Cada parte numera sus voces desde «A»: con más de un tramo, la etiqueta dice de cuál es. */
export function segmentosDePartes(partes: { inicio: number; texto: string }[]): { segundo: number; texto: string; hablante?: string }[] {
  return partes.flatMap((p, i) => {
    const leida = p.texto ? leerParte(p.texto) : "";
    if (typeof leida === "string") return leida ? [{ segundo: p.inicio, texto: leida }] : [];
    return leida.map((t) => ({
      segundo: Math.round(p.inicio + t.inicio), texto: t.texto,
      hablante: `Voz ${t.hablante}${partes.length > 1 ? ` · tramo ${i + 1}` : ""}`,
    }));
  });
}
