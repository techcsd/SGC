// EO7/EO8/EO10 — reglas puras del acta de una reunión (sin red ni base de datos).

const MAX_PROMPT_STT = 600; // ~200 tokens: Whisper ignora lo que pase de ahí

const unicos = (xs: (string | null | undefined)[]) => {
  const vistos = new Set<string>();
  return xs.map((x) => (x ?? "").trim()).filter((x) => x && !vistos.has(x.toLowerCase()) && !!vistos.add(x.toLowerCase()));
};

/** Vocabulario para el dictado, en orden de importancia: lo que no quepa se cae por el final. */
export function construirPromptStt(v: { participantes?: string[]; obra?: string | null; extra?: string[]; glosario?: string[]; otros?: string[] }): string {
  let out = "";
  for (const t of unicos([...(v.participantes ?? []), v.obra, ...(v.extra ?? []), ...(v.glosario ?? []), ...(v.otros ?? [])])) {
    const siguiente = out ? `${out}, ${t}` : t;
    if (siguiente.length > MAX_PROMPT_STT) break;
    out = siguiente;
  }
  return out;
}

export function sistemaActa(glosario: string[]): string {
  return `Eres el asistente de actas de Constructora SD (República Dominicana). Recibes la transcripción de una reunión presencial (español dominicano, con marcas de tiempo [mm:ss] al inicio de cada bloque) y devuelves SOLO un JSON válido, sin texto fuera de él.
Reglas: no inventes nada que no esté en la transcripción; si algo no es claro, déjalo vacío o márcalo en preguntas_abiertas. Los nombres pueden estar mal transcritos: corrígelos con la lista de personas cuando sea evidente. Las fechas relativas («el viernes», «mañana») conviértelas a AAAA-MM-DD usando la fecha de la reunión dada.
Vocabulario de la empresa: ${unicos(glosario).join(", ")}. Corrige estos términos si se transcribieron mal (por ejemplo «Cloud» → «Claude»), también en tus textos.
Responsables: llena "responsable_id" con "responsable_estado":"lo_dijo" SOLO si en la transcripción alguien asumió el acuerdo («yo lo hago») o se lo asignaron explícitamente («Xaviel, encárgate»). Si solo lo supones, deja responsable_id en null, pon el nombre sugerido en "responsable_nombre" y "responsable_estado":"por_confirmar". Estar en la lista de participantes NO es motivo para asignar.
No compactes de más: "puntos_por_bloque" recorre TODA la reunión en bloques de unos 5 minutos y recoge lo que se dijo en cada uno (quién, cifras, fechas, nombres).
Esquema:
{
 "resumen_corto": "10 líneas máximo",
 "resumen_detallado": [{"tema": "…", "texto": "…"}],
 "puntos_por_bloque": [{"desde_seg": 0, "hasta_seg": 300, "puntos": ["…"]}],
 "cifras_y_fechas": [{"dato": "…", "contexto": "…"}],
 "menciones": {"personas": ["…"], "obras": ["…"], "proveedores": ["…"], "sistemas": ["…"]},
 "acuerdos": [{"texto": "…", "responsable_nombre": "nombre o null", "responsable_id": "uuid de la lista o null", "responsable_estado": "lo_dijo|por_confirmar|null", "fecha": "AAAA-MM-DD o null", "segundo": 0}],
 "decisiones": ["…"],
 "riesgos": ["…"],
 "preguntas_abiertas": ["…"],
 "obra_detectada": "nombre de obra/proyecto mencionado o null",
 "palabras_clave": ["…"],
 "hablantes": [{"etiqueta": "Persona 1", "nombre_probable": "… o null"}],
 "cronologia": [{"segundo": 0, "titulo": "…"}],
 "sugerencias": [{"tipo": "tarea|requisicion|reunion_seguimiento|nota_bitacora|mensaje", "titulo": "…", "detalle": "…", "responsable_id": "uuid o null"}]
}
Si la transcripción trae el nombre de quién habla, úsalo. Si no trae separación por hablante, en "hablantes" infiere cuántas personas hablan y, si el contexto lo permite, quién es quién; si no, usa etiquetas genéricas «Persona N».`;
}

export interface AcuerdoNormalizado {
  texto: string;
  responsable_id: string | null;
  responsable_sugerido: string | null;
  responsable_estado: "lo_dijo" | "por_confirmar" | null;
  fecha: string | null;
}

// deno-lint-ignore no-explicit-any
export function normalizarAcuerdos(acuerdos: any[], personas: Map<string, string>): AcuerdoNormalizado[] {
  return (Array.isArray(acuerdos) ? acuerdos : []).filter((a) => a?.texto).map((a) => {
    const valido = a.responsable_id && personas.has(a.responsable_id) ? a.responsable_id as string : null;
    const asignado = valido && a.responsable_estado === "lo_dijo" ? valido : null;
    const nombre = asignado ? null : (a.responsable_nombre || (valido ? personas.get(valido) : null) || null);
    return {
      texto: String(a.texto).slice(0, 1000),
      responsable_id: asignado,
      responsable_sugerido: nombre ? String(nombre).slice(0, 120) : null,
      responsable_estado: asignado ? "lo_dijo" : nombre ? (a.responsable_estado === "lo_dijo" ? "lo_dijo" : "por_confirmar") : null,
      fecha: /^\d{4}-\d{2}-\d{2}$/.test(a.fecha ?? "") ? a.fecha : null,
    };
  });
}

const clave = (t: string) => t.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** Los acuerdos que ya tienen tarea no se tocan: el nuevo que diga lo mismo no se repite. */
export function sinDuplicar<T extends { texto: string }>(nuevos: T[], conTarea: string[]): T[] {
  const hay = new Set(conTarea.map(clave));
  return nuevos.filter((a) => !hay.has(clave(a.texto)));
}

export const maxTokensActa = (segundos: number) => (segundos > 40 * 60 ? 16000 : 12000);

export const mmss = (seg: number) => `${String(Math.floor(seg / 60)).padStart(2, "0")}:${String(Math.floor(seg % 60)).padStart(2, "0")}`;

export function textoTranscripcion(segmentos: { segundo: number; texto: string; hablante?: string }[], nombres: Record<string, string>): string {
  return segmentos.map((s) => `[${mmss(s.segundo)}] ${s.hablante ? `${nombres[s.hablante] ?? s.hablante}: ` : ""}${s.texto}`).join("\n\n");
}

export interface Segmento { segundo: number; texto: string; hablante?: string; grabacion?: string }

/** Una reunión puede tener varias grabaciones: la nueva se suma al acta; reprocesar la misma la reemplaza.
 *  `yaProcesada` cubre las actas anteriores, cuyos bloques no dicen de qué grabación salieron. */
export function unirSegmentos(previos: Segmento[], nuevos: Segmento[], grabacionId: string, yaProcesada: boolean): Segmento[] {
  const otros = previos.filter((s) => (s.grabacion ? s.grabacion !== grabacionId : !yaProcesada));
  const desde = otros.length ? otros[otros.length - 1].segundo + 300 : 0;
  return [...otros, ...nuevos.map((s) => ({ ...s, segundo: s.segundo + desde, grabacion: grabacionId }))];
}
