// EK-H1 — herramientas del agente personal (recordatorios, entregables, agenda, preguntas entre agentes).
import { assertEquals, assertMatch } from "jsr:@std/assert@1";
import {
  TOOLS, toolsParaUsuario, ejecutarHerramientaLectura, normalizarCuando, normalizarRepetir, inicioDiaRD, rangoAgenda,
} from "./herramientas.ts";

const base = { usuario_id: "u", nombre: "n", es_admin: false, roles: [] as string[], modulos: [] as string[] };
const tool = (n: string) => TOOLS.find((t) => t.name === n)!;
const NUEVAS = ["crear_recordatorio", "mis_recordatorios", "mis_entregables", "estado_entregas_equipo", "preguntar_a_agente", "mi_agenda"];

Deno.test("EK-H1: las 6 tools existen, sin gate de módulo, en Compa y MCP, y ninguna es write/propuesta", () => {
  for (const n of NUEVAS) {
    const t = tool(n);
    assertEquals(t !== undefined, true, n);
    assertEquals(t.modulos, null, `${n} sin gate de módulo`);
    assertEquals(t.canales, ["compa", "mcp"]);
    assertEquals(t.write, undefined, `${n} no crea registros de negocio`);
    assertEquals(t.escrituraDirecta, undefined);
  }
});

Deno.test("EK-H1: un usuario sin módulos ni rol ve las 6 en ambos canales", () => {
  for (const canal of ["compa", "mcp"] as const) {
    const nombres = toolsParaUsuario(base, canal).map((t) => t.name);
    for (const n of NUEVAS) assertEquals(nombres.includes(n), true, `${n} en ${canal}`);
  }
});

Deno.test("EK-H1: 'recordar' sigue siendo memoria (solo Compa) y su descripción redirige a crear_recordatorio", () => {
  const r = tool("recordar");
  assertEquals(r.memoria, true);
  assertEquals(r.canales, ["compa"]);
  assertMatch(r.description, /crear_recordatorio/);
});

Deno.test("EK-H1: normalizarCuando — sin zona horaria se asume hora RD (UTC-4)", () => {
  assertEquals(normalizarCuando("2026-12-19T08:00:00-04:00"), "2026-12-19T08:00:00-04:00");
  assertEquals(normalizarCuando("2026-12-19T12:00:00Z"), "2026-12-19T12:00:00Z");
  assertEquals(normalizarCuando("2026-12-19T08:00"), "2026-12-19T08:00:00-04:00");
  assertEquals(normalizarCuando("2026-12-19T08:00:00"), "2026-12-19T08:00:00-04:00");
  assertEquals(normalizarCuando("2026-12-19"), "2026-12-19T08:00:00-04:00");
  assertEquals(normalizarCuando(""), "");
});

Deno.test("EK-H1: normalizarRepetir — solo diaria/semanal/dias válidos; lo demás es sin repetición", () => {
  assertEquals(normalizarRepetir(undefined), null);
  assertEquals(normalizarRepetir("diaria"), { tipo: "diaria" });
  assertEquals(normalizarRepetir("Semanal"), { tipo: "semanal" });
  assertEquals(normalizarRepetir("cada rato"), null);
  assertEquals(normalizarRepetir({ tipo: "dias", dias: [1, 3, "5"] }), { tipo: "dias", dias: [1, 3, 5] });
});

Deno.test("EK-H1: crear_recordatorio.map arma los parámetros del RPC con origen 'usuario'", () => {
  const t = tool("crear_recordatorio");
  assertEquals(t.rpc, "agente_recordatorio_crear");
  assertEquals(t.map!({ texto: "  Llamar a Juan ", cuando: "2026-12-19T08:00", repetir: "diaria" }), {
    p_texto: "  Llamar a Juan ", p_cuando: "2026-12-19T08:00:00-04:00", p_repetir: { tipo: "diaria" }, p_origen: "usuario",
  });
});

Deno.test("EK-H1: rango de agenda — hoy en hora RD; a las 01:00 UTC todavía es el día anterior en RD", () => {
  const ahora = new Date("2026-12-19T01:00:00Z"); // 21:00 del 18 en RD
  assertEquals(inicioDiaRD(undefined, ahora), "2026-12-18T00:00:00-04:00");
  assertEquals(rangoAgenda({}, ahora), { p_desde: "2026-12-18T00:00:00-04:00", p_hasta: "2026-12-19T04:00:00.000Z" });
  assertEquals(rangoAgenda({ desde: "2026-12-20", dias: 7 }, ahora).p_hasta, "2026-12-27T04:00:00.000Z");
  assertEquals(rangoAgenda({ dias: 999 }, ahora).p_hasta, "2027-01-18T04:00:00.000Z"); // tope 31 días
});

// Cliente falso: registra los RPC llamados y devuelve lo que se le programe.
// deno-lint-ignore no-explicit-any
function fake(respuestas: Record<string, { data?: any; error?: { message: string } | null }>) {
  // deno-lint-ignore no-explicit-any
  const llamadas: { fn: string; args: any }[] = [];
  const cliente = {
    schema: (_s: string) => ({
      // deno-lint-ignore no-explicit-any
      rpc: (fn: string, args: any) => {
        llamadas.push({ fn, args });
        const r = respuestas[fn] ?? { data: null, error: { message: `could not find the function sgc.${fn}` } };
        return Promise.resolve({ data: r.data ?? null, error: r.error ?? null });
      },
    }),
  };
  return { cliente, llamadas };
}

Deno.test("EK-H1: crear_recordatorio devuelve confirmación (no el uuid crudo) y valida campos obligatorios", async () => {
  const { cliente, llamadas } = fake({ agente_recordatorio_crear: { data: "id-1" } });
  const falta = await ejecutarHerramientaLectura(cliente, tool("crear_recordatorio"), { texto: "x" });
  assertMatch(falta.error!.message, /cuando/);
  assertEquals(llamadas.length, 0);
  const ok = await ejecutarHerramientaLectura(cliente, tool("crear_recordatorio"), { texto: "Llamar a Juan", cuando: "2026-12-19T08:00:00-04:00" });
  assertEquals(ok.error, null);
  assertEquals(ok.data.creado, true);
  assertEquals(llamadas[0].fn, "agente_recordatorio_crear");
});

Deno.test("EK-H1: mis_entregables / mis_recordatorios recortan el panel", async () => {
  const panel = { contadores: { atrasadas: 1 }, entregas: [{ nombre: "Parte diario" }], recordatorios: [], informes: [{ x: 1 }], solicitudes: [] };
  const { cliente } = fake({ agente_mi_panel: { data: panel } });
  const ent = await ejecutarHerramientaLectura(cliente, tool("mis_entregables"), {});
  assertEquals(ent.data, { contadores: { atrasadas: 1 }, entregas: [{ nombre: "Parte diario" }] });
  const rec = await ejecutarHerramientaLectura(cliente, tool("mis_recordatorios"), {});
  assertEquals(rec.data.recordatorios, []);
  assertMatch(rec.data.mensaje, /No tienes recordatorios/);
});

Deno.test("EK-H1: estado_entregas_equipo — sin equipo lo dice, con equipo lo lista", async () => {
  const vacio = fake({ agente_mi_equipo: { data: [] } });
  const a = await ejecutarHerramientaLectura(vacio.cliente, tool("estado_entregas_equipo"), {});
  assertMatch(a.data.mensaje, /no tienes un equipo/i);
  const con = fake({ agente_mi_equipo: { data: [{ nombre: "Ana", atrasadas: 2 }] } });
  const b = await ejecutarHerramientaLectura(con.cliente, tool("estado_entregas_equipo"), {});
  assertEquals(b.data.equipo.length, 1);
});

Deno.test("EK-H1: preguntar_a_agente — un solo candidato abre la solicitud y advierte que NO hay respuesta", async () => {
  const { cliente, llamadas } = fake({
    buscar_usuarios: { data: [{ id: "u-ana", nombre: "Ana Pérez" }] },
    agente_solicitud_crear: { data: "sol-1" },
  });
  const r = await ejecutarHerramientaLectura(cliente, tool("preguntar_a_agente"), { persona: "ana", pregunta: "¿Ya mandaste la requisición?" });
  assertEquals(r.data.abierta, true);
  assertMatch(r.data.mensaje, /NO hay respuesta/);
  assertEquals(llamadas.map((l) => l.fn), ["buscar_usuarios", "agente_solicitud_crear"]);
  assertEquals(llamadas[1].args.p_para, "u-ana");
});

Deno.test("EK-H1: preguntar_a_agente — ambiguo devuelve candidatos y NO crea nada; sin resultados tampoco", async () => {
  const amb = fake({ buscar_usuarios: { data: [{ id: "1", nombre: "Juan Pérez" }, { id: "2", nombre: "Juan Gómez" }] } });
  const r = await ejecutarHerramientaLectura(amb.cliente, tool("preguntar_a_agente"), { persona: "Juan", pregunta: "¿?" });
  assertEquals(r.data.ambiguo, true);
  assertEquals(r.data.candidatos.length, 2);
  assertEquals(amb.llamadas.some((l) => l.fn === "agente_solicitud_crear"), false);
  const nada = fake({ buscar_usuarios: { data: [] } });
  const r2 = await ejecutarHerramientaLectura(nada.cliente, tool("preguntar_a_agente"), { persona: "Zzz", pregunta: "¿?" });
  assertEquals(r2.data.abierta, false);
  assertEquals(nada.llamadas.some((l) => l.fn === "agente_solicitud_crear"), false);
});

Deno.test("EK-H1: preguntar_a_agente — nombre exacto desambigua; persona_id salta la búsqueda; el error del RPC se propaga", async () => {
  const ex = fake({
    buscar_usuarios: { data: [{ id: "1", nombre: "Juan Pérez" }, { id: "2", nombre: "Juan Pérez Gómez" }] },
    agente_solicitud_crear: { data: "sol-2" },
  });
  const r = await ejecutarHerramientaLectura(ex.cliente, tool("preguntar_a_agente"), { persona: "juan perez", pregunta: "¿?" });
  assertEquals(r.data.abierta, true);
  assertEquals(ex.llamadas[1].args.p_para, "1");
  const porId = fake({ agente_solicitud_crear: { error: { message: "Esa persona no está disponible." } } });
  const e = await ejecutarHerramientaLectura(porId.cliente, tool("preguntar_a_agente"), { persona_id: "0f8fad5b-d9cb-469f-a165-70867728950e", pregunta: "¿?" });
  assertEquals(porId.llamadas.map((l) => l.fn), ["agente_solicitud_crear"]);
  assertMatch(e.error!.message, /no está disponible/);
  const sinP = await ejecutarHerramientaLectura(porId.cliente, tool("preguntar_a_agente"), { pregunta: "¿?" });
  assertMatch(sinP.error!.message, /a quién/i);
});

Deno.test("EK-H1: mi_agenda — con RPC devuelve eventos; vacío da aviso; sin RPC desplegado, aviso amable (no error)", async () => {
  const con = fake({ calendario_mis_eventos: { data: [{ id: "a", titulo: "Reunión", capa: "sgc" }] } });
  const a = await ejecutarHerramientaLectura(con.cliente, tool("mi_agenda"), { dias: 7 });
  assertEquals(a.data.eventos.length, 1);
  assertEquals(con.llamadas[0].args.p_desde.endsWith("-04:00"), true);
  const vacio = fake({ calendario_mis_eventos: { data: [] } });
  assertMatch((await ejecutarHerramientaLectura(vacio.cliente, tool("mi_agenda"), {})).data.mensaje, /nada agendado/);
  const sin = fake({});
  const c = await ejecutarHerramientaLectura(sin.cliente, tool("mi_agenda"), {});
  assertEquals(c.error, null);
  assertMatch(c.data.mensaje, /aún no está conectado/);
  const otro = fake({ calendario_mis_eventos: { error: { message: "boom" } } });
  assertEquals((await ejecutarHerramientaLectura(otro.cliente, tool("mi_agenda"), {})).error!.message, "boom");
});
