// EB-F8 — Reductor PURO: eventos de agente_eventos + tareas del Ingeniero -> estado visible de cada escritorio.
// Sin Angular, sin three, sin red: se testea con vitest (oficina-3d.reductor.spec.ts).

export type EstadoEscritorio = 'reposo' | 'trabajando' | 'esperando' | 'bloqueado' | 'pausado';

export interface EventoAgente {
  id: string;
  agente_id: string;
  tipo: string;
  estado: 'observando' | 'trabajando' | 'esperando_ok' | 'error' | 'inactivo';
  resumen: string | null;
  creado_en: string;
  evidencia_json?: Record<string, unknown> | null;
}

/** Subconjunto de sgc.agente_ingeniero_tareas que usa la oficina. */
export interface TareaMin {
  id: string;
  titulo: string;
  estado: string;
  intentos: number;
  pr_url: string | null;
  motivo: string | null;
  zona_roja: boolean;
  updated_at: string;
  prod_en: string | null;
}

export interface DefEscritorioMin {
  id: string;
  agente: string; // clave del agente (vigia, ingeniero, guardian...)
  filtro?: string; // regex (texto) sobre el resumen del evento, p. ej. G1/G2
}

export interface ContextoReductor {
  ahoraMs: number;
  pausaTotal: boolean;
  pausados: Record<string, boolean>; // por clave de agente
  claveDeAgenteId: Record<string, string>; // agente_id -> clave
  /** Ventana en la que un evento sigue "vivo" para mostrar al agente activo. */
  vigenciaMs?: number;
  /** Ventana para los agentes que solo "observan" (cron). */
  vigenciaObservarMs?: number;
}

export interface EscritorioVista {
  id: string;
  agente: string;
  estado: EstadoEscritorio;
  pausado: boolean;
  pausaTotal: boolean;
  tarea: string | null;
  motivo: string | null;
  ultimos: EventoAgente[];
  ultimoEvento: EventoAgente | null;
  /** id del último evento: cambia cuando llega uno nuevo (la escena lo usa para animar al agente hacia la pizarra). */
  pulso: string | null;
  tareaId: string | null;
  pr: string | null;
  intentos: number | null;
  /** La última tarea del Ingeniero fue revertida (reversión de una promoción): se muestra como incidente. */
  revertida: boolean;
}

export const VIGENCIA_MS = 30 * 60_000;
export const VIGENCIA_OBSERVAR_MS = 10 * 60_000;
export const MAX_EVENTOS_PANEL = 8;
/** Cuánto tiempo sigue visible una reversión en la oficina. */
export const REVERSION_VISIBLE_MS = 6 * 3_600_000;

const ACTIVAS_ING = ['analizando', 'plan_listo', 'en_codigo'];
const TERMINALES = ['rechazada', 'revertida', 'en_prod'];

function porRecientes(a: { creado_en: string }, b: { creado_en: string }): number {
  return Date.parse(b.creado_en) - Date.parse(a.creado_en);
}

export function eventosDeEscritorio(def: DefEscritorioMin, eventos: EventoAgente[], ctx: ContextoReductor): EventoAgente[] {
  const re = def.filtro ? new RegExp(def.filtro, 'i') : null;
  return eventos
    .filter((e) => ctx.claveDeAgenteId[e.agente_id] === def.agente && (!re || re.test(e.resumen ?? '')))
    .sort(porRecientes);
}

function tituloIntento(t: TareaMin): string {
  return t.intentos > 0 ? `${t.titulo} · ${t.intentos}` : t.titulo;
}

/** Tarea "viva" más reciente de un conjunto, según estados. */
function masReciente(ts: TareaMin[]): TareaMin | null {
  return [...ts].sort((a, b) => Date.parse(b.updated_at) - Date.parse(a.updated_at))[0] ?? null;
}

export function reducirEscritorio(def: DefEscritorioMin, eventos: EventoAgente[], tareas: TareaMin[], ctx: ContextoReductor): EscritorioVista {
  const vig = ctx.vigenciaMs ?? VIGENCIA_MS;
  const vigObs = ctx.vigenciaObservarMs ?? VIGENCIA_OBSERVAR_MS;
  const propios = eventosDeEscritorio(def, eventos, ctx);
  const ultimo = propios[0] ?? null;
  const pausado = !!ctx.pausados[def.agente];
  const base: EscritorioVista = {
    id: def.id,
    agente: def.agente,
    estado: 'reposo',
    pausado,
    pausaTotal: ctx.pausaTotal,
    tarea: null,
    motivo: null,
    ultimos: propios.slice(0, MAX_EVENTOS_PANEL),
    ultimoEvento: ultimo,
    pulso: ultimo?.id ?? null,
    tareaId: null,
    pr: null,
    intentos: null,
    revertida: false,
  };

  // 1) Pausa: manda sobre todo lo demás (la pausa total del sistema es el interruptor global).
  const enPausa = pausado || ctx.pausaTotal;
  const fresco = ultimo ? ctx.ahoraMs - Date.parse(ultimo.creado_en) <= vig : false;

  // 2) Estado a partir de las tareas (Ingeniero y Guardián).
  let estado: EstadoEscritorio = 'reposo';
  if (def.agente === 'ingeniero') {
    const bloqueada = masReciente(tareas.filter((t) => t.estado === 'necesita_humano'));
    const enCodigo = masReciente(tareas.filter((t) => ACTIVAS_ING.includes(t.estado)));
    const enRevision = masReciente(tareas.filter((t) => t.estado === 'en_revision'));
    const enDev = masReciente(tareas.filter((t) => t.estado === 'en_dev'));
    const revertida = masReciente(tareas.filter((t) => t.estado === 'revertida' && ctx.ahoraMs - Date.parse(t.updated_at) <= REVERSION_VISIBLE_MS));
    const elegida = bloqueada ?? revertida ?? enCodigo ?? enRevision ?? enDev;
    if (elegida) {
      base.tareaId = elegida.id;
      base.pr = elegida.pr_url;
      base.intentos = elegida.intentos;
      base.tarea = tituloIntento(elegida);
      if (elegida === bloqueada) {
        estado = 'bloqueado';
        base.motivo = elegida.motivo;
      } else if (elegida === revertida) {
        estado = 'bloqueado';
        base.motivo = elegida.motivo;
        base.revertida = true;
      } else if (elegida === enCodigo) estado = 'trabajando';
      else estado = 'esperando'; // en_revision (guardianes) o en_dev (probando)
    }
  } else if (def.agente === 'guardian') {
    const rev = masReciente(tareas.filter((t) => t.estado === 'en_revision'));
    if (rev) {
      estado = 'trabajando';
      base.tarea = rev.titulo;
      base.tareaId = rev.id;
      base.pr = rev.pr_url;
      base.intentos = rev.intentos;
    }
  }

  // 3) Sin tarea que lo explique: el último evento manda mientras siga vivo.
  if (estado === 'reposo' && ultimo) {
    const edad = ctx.ahoraMs - Date.parse(ultimo.creado_en);
    if (ultimo.estado === 'error' && fresco) {
      estado = 'bloqueado';
      base.motivo = ultimo.resumen;
    } else if (ultimo.estado === 'esperando_ok' && fresco) estado = 'esperando';
    else if (ultimo.estado === 'trabajando' && fresco) estado = 'trabajando';
    else if (ultimo.estado === 'observando' && edad <= vigObs && ultimo.tipo !== 'pausa_agente') estado = 'trabajando';
    if (estado !== 'reposo' && !base.tarea) base.tarea = ultimo.resumen;
  }

  base.estado = enPausa ? 'pausado' : estado;
  if (enPausa && !base.tarea) base.tarea = null;
  return base;
}

export function reducirEscritorios(defs: readonly DefEscritorioMin[], eventos: EventoAgente[], tareas: TareaMin[], ctx: ContextoReductor): EscritorioVista[] {
  return defs.map((d) => reducirEscritorio(d, eventos, tareas, ctx));
}

export interface DatosTablero {
  reportes: number; // trabajo abierto antes de llegar a dev
  dev: number; // en revisión o probando en dev
  prod: number; // llegaron a producción hoy
}

/** Embudo reportes -> dev -> prod. `inicioDiaMs` = 00:00 hora local del día en curso. */
export function resumirTablero(tareas: TareaMin[], inicioDiaMs: number): DatosTablero {
  const antes = ['nueva', 'analizando', 'plan_listo', 'en_codigo', 'propuesta', 'necesita_humano'];
  return {
    reportes: tareas.filter((t) => antes.includes(t.estado)).length,
    dev: tareas.filter((t) => t.estado === 'en_revision' || t.estado === 'en_dev').length,
    prod: tareas.filter((t) => !!t.prod_en && Date.parse(t.prod_en) >= inicioDiaMs && !TERMINALES.slice(0, 2).includes(t.estado)).length,
  };
}

/** ED F9 — embudo de las oficinas de ámbito: abiertos → urgentes → resueltos hoy (en vez de reportes → dev → prod). */
export interface HallazgoMin {
  agente_id: string;
  severidad: string;
  estado: string;
  creado_en: string;
}
export function resumirTableroAmbito(abiertos: HallazgoMin[], resueltosHoy: number): DatosTablero {
  return {
    reportes: abiertos.length,
    dev: abiertos.filter((h) => h.severidad === 'alta' || h.severidad === 'critica').length,
    prod: resueltosHoy,
  };
}

export interface ItemMesa {
  tipo: 'aprobacion' | 'tarea';
  id: string;
  texto: string;
  prUrl: string | null;
  tareaId: string | null;
}

export interface AprobacionMin {
  id: string;
  propuesta: string;
  pr_url: string | null;
}

/** Lo que espera una decisión humana: aprobaciones pendientes + tareas que necesitan humano (sin duplicar zona roja). */
export function itemsDeMesa(aprobaciones: AprobacionMin[], tareas: TareaMin[], tareaPorAprobacion: Record<string, string | undefined> = {}): ItemMesa[] {
  const items: ItemMesa[] = aprobaciones.map((a) => ({
    tipo: 'aprobacion',
    id: a.id,
    texto: a.propuesta,
    prUrl: a.pr_url,
    tareaId: tareaPorAprobacion[a.id] ?? null,
  }));
  const yaEnMesa = new Set(items.map((i) => i.tareaId).filter(Boolean));
  for (const t of tareas) {
    if (t.estado === 'necesita_humano' && !yaEnMesa.has(t.id)) {
      items.push({ tipo: 'tarea', id: t.id, texto: t.titulo + (t.motivo ? ' — ' + t.motivo : ''), prUrl: t.pr_url, tareaId: t.id });
    }
  }
  return items;
}

/** Eventos nuevos entre dos pasadas (para animar solo lo que llegó en vivo, no la carga inicial). */
export function pulsosNuevos(antes: EscritorioVista[] | null, ahora: EscritorioVista[]): string[] {
  if (!antes) return [];
  const prev = new Map(antes.map((e) => [e.id, e.pulso]));
  return ahora.filter((e) => e.pulso && prev.has(e.id) && prev.get(e.id) !== e.pulso).map((e) => e.id);
}
