import type { AgentePanel, AgenteEquipoFila } from '../../../shared/models/agente-personal.model';
import type { DefEscritorio } from '../tecnologia/oficina-3d/oficina-3d.theme';
import type { EscritorioVista, EstadoEscritorio } from '../tecnologia/oficina-3d/oficina-3d.reductor';

/**
 * EM2 — la «oficina» personal de Mi agente: tu escritorio al centro y, alrededor (máx. 8), los agentes con los que tienes algo abierto
 * (preguntas en curso, y si eres jefe, tu equipo). Función PURA: arma los escritorios (posiciones del tema de la Oficina) y sus vistas.
 */
export interface DetalleEscritorio {
  titulo: string; lineas: string[]; ruta: string | null;
  /** Espero su respuesta (en tu escritorio: tienes algo abierto). */
  enCurso: boolean;
  /** EO1 — decide qué acciones ofrece el panel. */
  usuarioId: string; tipo: 'yo' | 'equipo' | 'pregunta'; atrasadas: number;
}

export interface OficinaPersonal {
  defs: DefEscritorio[];
  vistas: EscritorioVista[];
  detalle: Record<string, DetalleEscritorio>;
}

// Posiciones dentro de la sala (24×15) de la escena: tu mesa al centro-frente y 8 alrededor.
const POS_YO = { x: 0, z: 2.9 };
const POS_OTROS: { x: number; z: number }[] = [
  { x: -8.4, z: -2.2 }, { x: -4.2, z: -2.2 }, { x: 0, z: -2.2 }, { x: 4.2, z: -2.2 },
  { x: 8.4, z: -2.2 }, { x: -6.4, z: 2.9 }, { x: 6.4, z: 2.9 }, { x: -3.2, z: 6 },
];
const PALETA = [0x4da3ff, 0x3ecf8e, 0xfbbf24, 0xf472b6, 0xfb923c, 0x60a5fa, 0xa3e635, 0xc084fc];
const PIELES = [0xe0ac8a, 0x8d5a3c, 0xf1c9a5, 0xc68642, 0xd9a47c, 0xb98660, 0xe5b48f, 0xe8b890];
const PELOS = [0x2b1d14, 0x111111, 0x6b4a2a, 0x1b1b1b, 0x3a2a1e, 0x222222, 0x808080, 0x7a2e2e];

const vistaBase = (id: string, estado: EstadoEscritorio, tarea: string | null, pausado = false): EscritorioVista => ({
  id, agente: id, estado, pausado, pausaTotal: false, tarea, motivo: null, ultimos: [], ultimoEvento: null, pulso: null,
  tareaId: null, pr: null, intentos: null, revertida: false,
});

export function armarOficinaPersonal(panel: AgentePanel | null, miId: string, miNombre: string, equipo: AgenteEquipoFila[] = []): OficinaPersonal {
  const defs: DefEscritorio[] = [];
  const vistas: EscritorioVista[] = [];
  const detalle: Record<string, DetalleEscritorio> = {};
  const c = panel?.contadores ?? { por_entregar: 0, atrasadas: 0, recordatorios: 0, preguntas: 0 };
  const entregas = (panel?.entregas ?? []).filter((e) => e.estado === 'pendiente' || e.estado === 'atrasado');

  // Tu escritorio
  const estadoYo: EstadoEscritorio = panel?.agente?.pausado ? 'pausado' : c.atrasadas > 0 ? 'bloqueado' : c.preguntas > 0 ? 'esperando' : c.por_entregar > 0 ? 'trabajando' : 'reposo';
  defs.push({ id: 'yo', agente: 'yo' as never, nombre: miNombre || 'Tú', rol: 'Tu agente', color: 0xff5f00, piel: 0xe0ac8a, pelo: 0x2b1d14, ...POS_YO });
  const lineasYo = [
    c.atrasadas ? `${c.atrasadas} entrega${c.atrasadas === 1 ? '' : 's'} atrasada${c.atrasadas === 1 ? '' : 's'}` : '',
    c.por_entregar ? `${c.por_entregar} por entregar` : '',
    c.preguntas ? `${c.preguntas} pregunta${c.preguntas === 1 ? '' : 's'} sin responder` : '',
    c.recordatorios ? `${c.recordatorios} recordatorio${c.recordatorios === 1 ? '' : 's'}` : '',
  ].filter(Boolean);
  const primera = entregas.find((e) => e.ruta);
  vistas.push(vistaBase('yo', estadoYo, lineasYo[0] ?? null, !!panel?.agente?.pausado));
  detalle['yo'] = { titulo: 'Tu agente', lineas: lineasYo.length ? lineasYo : ['Nada pendiente'], ruta: primera?.ruta ?? null, enCurso: estadoYo !== 'reposo', usuarioId: miId, tipo: 'yo', atrasadas: c.atrasadas };

  // Con quién tienes algo abierto (preguntas en curso) y, si eres jefe, tu equipo con algo atrasado
  const otros = new Map<string, { nombre: string; esperoYo: string[]; meEspera: string[]; atrasadas: number }>();
  const tomar = (id: string, nombre: string) => { if (!otros.has(id)) otros.set(id, { nombre, esperoYo: [], meEspera: [], atrasadas: 0 }); return otros.get(id)!; };
  for (const s of panel?.solicitudes ?? []) {
    if (s.estado !== 'abierta') continue;
    if (s.de_usuario === miId) tomar(s.para_usuario, s.para_nombre ?? 'Compañero').esperoYo.push(s.pregunta);
    else if (s.para_usuario === miId) tomar(s.de_usuario, s.de_nombre ?? 'Compañero').meEspera.push(s.pregunta);
  }
  for (const m of equipo) {
    if (m.atrasadas > 0) tomar(m.usuario_id, m.nombre).atrasadas = m.atrasadas;
  }
  const deMiEquipo = new Set(equipo.map((m) => m.usuario_id));
  let i = 0;
  for (const [id, o] of [...otros.entries()].sort((a, b) => (b[1].atrasadas + b[1].meEspera.length) - (a[1].atrasadas + a[1].meEspera.length)).slice(0, 8)) {
    const clave = `u_${id}`;
    const estado: EstadoEscritorio = o.atrasadas ? 'bloqueado' : o.esperoYo.length ? 'esperando' : 'trabajando';
    defs.push({ id: clave, agente: clave as never, nombre: o.nombre, rol: o.atrasadas ? 'Tu equipo' : 'Pregunta en curso', color: PALETA[i % 8], piel: PIELES[i % 8], pelo: PELOS[i % 8], ...POS_OTROS[i] });
    const lineas = [
      ...o.esperoYo.map((p) => `Esperas su respuesta: ${p.slice(0, 80)}`),
      ...o.meEspera.map((p) => `Te espera: ${p.slice(0, 80)}`),
      ...(o.atrasadas ? [`${o.atrasadas} entrega${o.atrasadas === 1 ? '' : 's'} atrasada${o.atrasadas === 1 ? '' : 's'}`] : []),
    ];
    vistas.push(vistaBase(clave, estado, lineas[0] ?? null));
    detalle[clave] = {
      titulo: o.nombre, lineas, ruta: o.meEspera.length ? '/mi-agente' : null, enCurso: o.esperoYo.length > 0,
      usuarioId: id, tipo: deMiEquipo.has(id) ? 'equipo' : 'pregunta', atrasadas: o.atrasadas,
    };
    i++;
  }
  return { defs, vistas, detalle };
}
