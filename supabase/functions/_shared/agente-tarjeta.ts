// EM13 — el informe del agente como TARJETA (números grandes y «lo que necesita tu atención»). Puro.
// El markdown se sigue guardando como texto del mensaje (app móvil, CSD Chat y correo).
import type { DatosInforme, FilaEquipo, ItemEntrega } from "./agente-personal-informes.ts";

export interface Numero { etiqueta: string; valor: number; tono: "normal" | "alerta" }
export interface Atencion { texto: string; ruta: string }
export interface Tarjeta { v: 1; titulo: string; numeros: Numero[]; atencion: Atencion[]; mas: number }

const MAX_ATENCION = 5;
const MI_AGENTE = "/mi-agente";

const num = (etiqueta: string, valor: number, alerta = false): Numero => ({ etiqueta, valor, tono: alerta && valor > 0 ? "alerta" : "normal" });
const hecha = (e: ItemEntrega) => e.estado === "entregado" || e.estado === "exento";

function tarjeta(titulo: string, numeros: Numero[], atencion: Atencion[]): Tarjeta {
  return { v: 1, titulo, numeros, atencion: atencion.slice(0, MAX_ATENCION), mas: Math.max(0, atencion.length - MAX_ATENCION) };
}

/** Lo atrasado primero; luego lo que solo esta persona puede destrabar; luego lo de su rol. */
function atencionDe(d: DatosInforme): Atencion[] {
  const out: Atencion[] = d.pendientes.filter((e) => e.estado === "atrasado")
    .map((e) => ({ texto: `Atrasado: ${e.nombre}`, ruta: e.ruta || MI_AGENTE }));
  if (d.preguntas.abiertas > 0) out.push({ texto: `${d.preguntas.abiertas} pregunta${d.preguntas.abiertas === 1 ? "" : "s"} de compañeros sin responder`, ruta: MI_AGENTE });
  if (d.borradoresPorAprobar > 0) out.push({ texto: `${d.borradoresPorAprobar} borrador${d.borradoresPorAprobar === 1 ? "" : "es"} esperando tu confirmación`, ruta: MI_AGENTE });
  for (const x of d.extras ?? []) x.lineas.forEach((texto, i) => out.push({ texto, ruta: x.rutas?.[i] || MI_AGENTE }));
  return out;
}

export function tarjetaInforme(tipo: "manana" | "dia" | "semana", titulo: string, d: DatosInforme): Tarjeta {
  const atrasadas = d.pendientes.filter((e) => e.estado === "atrasado").length;
  if (tipo === "manana") {
    return tarjeta(titulo, [
      num("Eventos hoy", d.agendaHoy?.length ?? 0), num("Por entregar", d.entregasDeHoy.filter((e) => !hecha(e)).length),
      num("Atrasadas", atrasadas, true), num("Recordatorios", d.recordatoriosHoy.length),
    ], atencionDe(d));
  }
  if (tipo === "dia") {
    return tarjeta(titulo, [
      num("Entregadas hoy", d.entregadasHoy.length), num("Pendientes", d.pendientes.length),
      num("Atrasadas", atrasadas, true), num("Para mañana", d.entregasManana.length + (d.agendaManana?.length ?? 0) + d.recordatoriosManana.length),
    ], atencionDe(d));
  }
  const s = d.semana ?? { entregadas: 0, atrasadas: 0, pendientes: 0, preguntasResueltas: 0 };
  return tarjeta(titulo, [
    num("Cumplidas", s.entregadas), num("Atrasadas", s.atrasadas, true), num("Pendientes", s.pendientes), num("Preguntas respondidas", s.preguntasResueltas),
  ], atencionDe(d));
}

export function tarjetaEquipo(titulo: string, filas: FilaEquipo[]): Tarjeta {
  const necesitan = filas.filter((f) => f.atrasadas > 0 || f.preguntas_sin_respuesta > 0)
    .sort((a, b) => (b.atrasadas - a.atrasadas) || (b.preguntas_sin_respuesta - a.preguntas_sin_respuesta) || a.nombre.localeCompare(b.nombre));
  return tarjeta(titulo, [
    num("Personas", filas.length), num("Necesitan ayuda", necesitan.length, true),
    num("Entregas atrasadas", filas.reduce((n, f) => n + f.atrasadas, 0), true),
  ], necesitan.map((f) => {
    const p: string[] = [];
    if (f.atrasadas) p.push(`${f.atrasadas} atrasada${f.atrasadas === 1 ? "" : "s"}`);
    if (f.preguntas_sin_respuesta) p.push(`${f.preguntas_sin_respuesta} sin responder`);
    return { texto: `${f.nombre}: ${p.join(" y ")}`, ruta: MI_AGENTE };
  }));
}
