// ============================================================================
// EK4 (PROMPT-174) — armado PURO de los informes personales (markdown). El edge recoge los datos
// y llama aquí; nada de red. Texto de cara al usuario en español, sin jerga técnica.
// ============================================================================
import { cuandoTexto, fechaCorta, partesRD } from "./agente-personal-reglas.ts";

export interface ItemEntrega { nombre: string; estado: string; vence_at: string | null; entregado_at?: string | null; ruta?: string | null }
export interface ItemAgenda { titulo: string; inicio: string; lugar?: string | null; enlace_meet?: string | null }
export interface ItemRecordatorio { texto: string; cuando: string }

export interface DatosInforme {
  nombre: string;
  ahora: Date;
  /** null = el calendario aún no existe / no se pudo leer → se omite la sección. */
  agendaHoy: ItemAgenda[] | null;
  agendaManana: ItemAgenda[] | null;
  entregasDeHoy: ItemEntrega[];          // vencen hoy (cualquier estado)
  entregadasHoy: ItemEntrega[];          // entregadas hoy
  pendientes: ItemEntrega[];             // pendiente/atrasado
  entregasManana: ItemEntrega[];
  recordatoriosHoy: ItemRecordatorio[];
  recordatoriosManana: ItemRecordatorio[];
  borradoresPorAprobar: number;
  preguntas: { recibidas: number; abiertas: number; respondidas: number; hechas: number };
  /** EM13c — cosas útiles por rol (tickets abiertos, requisiciones paradas…). Cada línea ya viene redactada. */
  extras?: { titulo: string; lineas: string[]; rutas?: string[] }[];
  semana?: { entregadas: number; atrasadas: number; pendientes: number; hechosPorTipo: Record<string, number>; preguntasResueltas: number };
}

const hhmm = (iso: string) => {
  const p = partesRD(new Date(iso));
  const h12 = p.hh % 12 === 0 ? 12 : p.hh % 12;
  return `${h12}:${String(p.mm).padStart(2, "0")} ${p.hh < 12 ? "a. m." : "p. m."}`;
};
const lista = (xs: string[], vacio: string) => (xs.length ? xs.map((x) => `- ${x}`).join("\n") : vacio);
const entregaLinea = (e: ItemEntrega) =>
  `${e.nombre}${e.vence_at ? ` — vence ${e.estado === "atrasado" ? "(atrasado) " : ""}${e.vence_at ? hhmm(e.vence_at) : ""}` : ""}`;

export function nombrePila(nombre: string): string { return (nombre || "").trim().split(/\s+/)[0] || "Hola"; }

export function mdManana(d: DatosInforme): string {
  const out: string[] = [`## Resumen de la mañana`, `Buenos días, ${nombrePila(d.nombre)}. Esto es lo que tienes hoy:`];
  if (d.agendaHoy) {
    out.push(`### Tu agenda`, lista(d.agendaHoy.map((e) => `${hhmm(e.inicio)} · ${e.titulo}${e.lugar ? ` (${e.lugar})` : ""}`), "No tienes reuniones ni eventos hoy."));
  }
  out.push(`### Lo que debes entregar hoy`, lista(d.entregasDeHoy.filter((e) => e.estado !== "entregado" && e.estado !== "exento").map(entregaLinea), "Nada vence hoy."));
  const atras = d.pendientes.filter((e) => e.estado === "atrasado");
  if (atras.length) out.push(`### Atrasado`, lista(atras.map(entregaLinea), ""));
  out.push(`### Tus recordatorios`, lista(d.recordatoriosHoy.map((r) => `${hhmm(r.cuando)} · ${r.texto}`), "No tienes recordatorios para hoy."));
  if (d.borradoresPorAprobar > 0) {
    out.push(`### Borradores por aprobar`, `Tienes ${d.borradoresPorAprobar} borrador${d.borradoresPorAprobar === 1 ? "" : "es"} esperando tu confirmación.`);
  }
  if (d.preguntas.abiertas > 0) out.push(`### Preguntas`, `Te quedan ${d.preguntas.abiertas} pregunta${d.preguntas.abiertas === 1 ? "" : "s"} de compañeros sin responder.`);
  for (const x of d.extras ?? []) if (x.lineas.length) out.push(`### ${x.titulo}`, lista(x.lineas, ""));
  return out.join("\n\n");
}

/** EM13d — si no hay nada que decir, no se manda nada (ni «no tienes nada pendiente» todos los días). */
export function sinNovedadManana(d: DatosInforme): boolean {
  const hoyPend = d.entregasDeHoy.some((e) => e.estado !== "entregado" && e.estado !== "exento");
  return !(d.agendaHoy?.length) && !hoyPend && !d.pendientes.length && !d.recordatoriosHoy.length
    && d.borradoresPorAprobar === 0 && d.preguntas.abiertas === 0 && !(d.extras ?? []).some((x) => x.lineas.length);
}

export function sinNovedadDia(d: DatosInforme): boolean {
  return !d.entregadasHoy.length && !d.pendientes.length && !d.entregasManana.length && !(d.agendaManana?.length)
    && !d.recordatoriosManana.length && d.preguntas.recibidas === 0;
}

export function mdDia(d: DatosInforme): string {
  const out: string[] = [`## Resumen del día`, `${nombrePila(d.nombre)}, así cerró tu día:`];
  out.push(`### Lo que entregaste hoy`, lista(d.entregadasHoy.map((e) => `${e.nombre}${e.entregado_at ? ` — ${hhmm(e.entregado_at)}` : ""}`), "Hoy no se registró ninguna entrega."));
  out.push(`### Lo que falta`, lista(d.pendientes.map(entregaLinea), "No te queda nada pendiente."));
  out.push(`### Lo que viene mañana`);
  const m: string[] = [];
  if (d.agendaManana) for (const e of d.agendaManana) m.push(`${hhmm(e.inicio)} · ${e.titulo}${e.lugar ? ` (${e.lugar})` : ""}`);
  for (const e of d.entregasManana) m.push(entregaLinea(e));
  for (const r of d.recordatoriosManana) m.push(`${hhmm(r.cuando)} · ${r.texto}`);
  out.push(lista(m, "Mañana no tienes nada programado."));
  const p = d.preguntas;
  out.push(`### Lo que te preguntaron`, p.recibidas
    ? `Hoy te hicieron ${p.recibidas} pregunta${p.recibidas === 1 ? "" : "s"}: ${p.respondidas} respondida${p.respondidas === 1 ? "" : "s"} y ${p.abiertas} abierta${p.abiertas === 1 ? "" : "s"}.`
    : "Hoy nadie te hizo preguntas.");
  for (const x of d.extras ?? []) if (x.lineas.length) out.push(`### ${x.titulo}`, lista(x.lineas, ""));
  return out.join("\n\n");
}

export function mdSemana(d: DatosInforme): string {
  const s = d.semana ?? { entregadas: 0, atrasadas: 0, pendientes: 0, hechosPorTipo: {}, preguntasResueltas: 0 };
  const etiquetas: Record<string, string> = {
    bitacora_dia: "Bitácoras", requisicion_semana: "Requisiciones", informe_semanal_obra: "Informes de obra",
    tarea_completada: "Tareas completadas", documento_subido: "Documentos", checklist_vehiculo: "Checklists",
    combustible_registro: "Combustible registrado", personal_doc_firmado: "Documentos de personal firmados",
  };
  const hechos = Object.entries(s.hechosPorTipo).map(([t, n]) => `${etiquetas[t] ?? t}: ${n}`);
  return [
    `## Mi semana`,
    `${nombrePila(d.nombre)}, este es el resumen de tu semana.`,
    `### En números`,
    lista([`Entregas cumplidas: ${s.entregadas}`, `Entregas atrasadas: ${s.atrasadas}`, `Pendientes al cierre: ${s.pendientes}`, `Preguntas de compañeros que respondiste: ${s.preguntasResueltas}`], ""),
    `### Lo que hiciste`, lista(hechos, "No se registraron movimientos esta semana."),
    `### Para la próxima semana`, lista(d.entregasManana.concat(d.pendientes).slice(0, 10).map(entregaLinea), "Nada pendiente por ahora."),
  ].join("\n\n");
}

export interface FilaEquipo { nombre: string; roles: string; entregadas_semana: number; pendientes: number; atrasadas: number; preguntas_sin_respuesta: number }

export function mdEquipo(nombre: string, filas: FilaEquipo[]): string {
  // EM13b — sin tabla de 50 filas: solo quien necesita ayuda, una línea por persona, y cuántos no tienen novedades.
  const necesitan = [...filas].filter((f) => f.atrasadas > 0 || f.preguntas_sin_respuesta > 0)
    .sort((a, b) => (b.atrasadas - a.atrasadas) || (b.preguntas_sin_respuesta - a.preguntas_sin_respuesta) || a.nombre.localeCompare(b.nombre));
  const sinNovedad = filas.length - necesitan.length;
  const linea = (f: FilaEquipo) => {
    const p: string[] = [];
    if (f.atrasadas) p.push(`${f.atrasadas} entrega${f.atrasadas === 1 ? "" : "s"} atrasada${f.atrasadas === 1 ? "" : "s"}`);
    if (f.preguntas_sin_respuesta) p.push(`${f.preguntas_sin_respuesta} pregunta${f.preguntas_sin_respuesta === 1 ? "" : "s"} sin responder`);
    return `${f.nombre}: ${p.join(" y ")}`;
  };
  const out = [`## Mi equipo`, `${nombrePila(nombre)}, así empieza la semana tu equipo (${filas.length} persona${filas.length === 1 ? "" : "s"}):`];
  out.push(necesitan.length ? `### Necesitan tu ayuda\n\n${lista(necesitan.slice(0, 8).map(linea), "")}` : "Nadie de tu equipo tiene entregas atrasadas ni preguntas sin responder.");
  if (necesitan.length > 8) out.push(`Y ${necesitan.length - 8} persona${necesitan.length - 8 === 1 ? "" : "s"} más con pendientes.`);
  if (sinNovedad > 0 && necesitan.length) out.push(`${sinNovedad} persona${sinNovedad === 1 ? "" : "s"} sin novedades.`);
  return out.join("\n\n");
}

/** Título corto para la notificación / el correo. */
export function tituloInforme(tipo: "manana" | "dia" | "semana" | "equipo", fechaRD: string): string {
  const base = { manana: "Tu resumen de la mañana", dia: "Tu resumen del día", semana: "Tu semana", equipo: "Tu equipo" }[tipo];
  const [y, m, dd] = fechaRD.split("-");
  return `${base} · ${dd}/${m}${tipo === "semana" ? `/${y}` : ""}`;
}

/** Markdown → texto plano de una línea para la campana (primeras líneas con contenido). */
export function resumenCorto(md: string, max = 160): string {
  const t = md.split("\n").filter((l) => l.trim() && !l.startsWith("#") && !l.startsWith("|")).slice(0, 3).join(" ").replace(/\s+/g, " ").replace(/^- /, "");
  return t.length > max ? t.slice(0, max - 1) + "…" : t;
}

/** Markdown mínimo → HTML para el correo (títulos, listas, tablas, párrafos). */
export function mdAHtml(md: string): string {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const out: string[] = [];
  let enLista = false, enTabla = false;
  const cerrar = () => { if (enLista) { out.push("</ul>"); enLista = false; } if (enTabla) { out.push("</table>"); enTabla = false; } };
  for (const raw of md.split("\n")) {
    const l = raw.trimEnd();
    if (/^\|[-|\s]+\|$/.test(l)) continue;
    if (l.startsWith("|")) {
      if (!enTabla) { cerrar(); out.push('<table style="border-collapse:collapse" cellpadding="4" border="1">'); enTabla = true; }
      out.push("<tr>" + l.split("|").slice(1, -1).map((c) => `<td>${esc(c.trim())}</td>`).join("") + "</tr>");
    } else if (l.startsWith("- ")) {
      if (!enLista) { cerrar(); out.push("<ul>"); enLista = true; }
      out.push(`<li>${esc(l.slice(2))}</li>`);
    } else {
      cerrar();
      if (l.startsWith("### ")) out.push(`<h3>${esc(l.slice(4))}</h3>`);
      else if (l.startsWith("## ")) out.push(`<h2>${esc(l.slice(3))}</h2>`);
      else if (l.trim()) out.push(`<p>${esc(l)}</p>`);
    }
  }
  cerrar();
  return out.join("\n");
}

export { cuandoTexto, fechaCorta };
