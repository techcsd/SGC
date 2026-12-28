import { assertEquals } from "jsr:@std/assert@1";
import { tarjetaEquipo, tarjetaInforme } from "./agente-tarjeta.ts";
import type { DatosInforme } from "./agente-personal-informes.ts";

const base: DatosInforme = {
  nombre: "Rafael", ahora: new Date("2026-12-18T11:00:00Z"),
  agendaHoy: [], agendaManana: [], entregasDeHoy: [], entregadasHoy: [], pendientes: [], entregasManana: [],
  recordatoriosHoy: [], recordatoriosManana: [], borradoresPorAprobar: 0,
  preguntas: { recibidas: 0, abiertas: 0, respondidas: 0, hechas: 0 },
};

Deno.test("EM13 tarjeta: atrasado primero con su ruta, máximo 5 y cuenta el resto", () => {
  const t = tarjetaInforme("manana", "Tu resumen", {
    ...base,
    pendientes: [{ nombre: "Bitácora", estado: "atrasado", vence_at: null, ruta: "/bitacora" }],
    extras: [{ titulo: "Tickets", lineas: ["a", "b", "c", "d", "e"], rutas: ["/admin/reportes?id=1"] }],
  });
  assertEquals(t.atencion.length, 5);
  assertEquals(t.mas, 1);
  assertEquals(t.atencion[0], { texto: "Atrasado: Bitácora", ruta: "/bitacora" });
  assertEquals(t.atencion[1].ruta, "/admin/reportes?id=1");
  assertEquals(t.atencion[2].ruta, "/mi-agente");
  assertEquals(t.numeros.find((n) => n.etiqueta === "Atrasadas"), { etiqueta: "Atrasadas", valor: 1, tono: "alerta" });
});

Deno.test("EM13 tarjeta de equipo: solo quien necesita ayuda", () => {
  const t = tarjetaEquipo("Tu equipo", [
    { nombre: "Luis", roles: "", entregadas_semana: 4, pendientes: 1, atrasadas: 0, preguntas_sin_respuesta: 0 },
    { nombre: "Eva", roles: "", entregadas_semana: 2, pendientes: 1, atrasadas: 2, preguntas_sin_respuesta: 1 },
  ]);
  assertEquals(t.atencion, [{ texto: "Eva: 2 atrasadas y 1 sin responder", ruta: "/mi-agente" }]);
  assertEquals(t.numeros[1], { etiqueta: "Necesitan ayuda", valor: 1, tono: "alerta" });
});
