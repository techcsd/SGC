import { assertEquals } from "jsr:@std/assert@1";
import { purgarMediaEncolada } from "./media-purga.ts";

// Cliente falso: cola en memoria + bucket que registra lo borrado.
function fakeSb(cola: string[], opts: { fallaRemove?: boolean } = {}) {
  const borradosStorage: string[] = [];
  const sb = {
    from: (_t: string) => ({
      select: () => ({ order: () => ({ limit: (n: number) => Promise.resolve({ data: cola.slice(0, n).map((path) => ({ path })), error: null }) }) }),
      delete: () => ({ in: (_c: string, paths: string[]) => { for (const p of paths) { const i = cola.indexOf(p); if (i >= 0) cola.splice(i, 1); } return Promise.resolve({ error: null }); } }),
    }),
    storage: { from: (_b: string) => ({ remove: (paths: string[]) => { if (opts.fallaRemove) return Promise.resolve({ error: { message: "boom" } }); borradosStorage.push(...paths); return Promise.resolve({ error: null }); } }) },
  };
  return { sb, borradosStorage };
}

Deno.test("borra en tandas y vacía la cola", async () => {
  const cola = Array.from({ length: 250 }, (_, i) => `g/${i}.jpg`);
  const { sb, borradosStorage } = fakeSb(cola);
  const r = await purgarMediaEncolada(sb, { tamTanda: 100 });
  assertEquals(r.borrados, 250);
  assertEquals(r.tandas, 3);
  assertEquals(cola.length, 0);
  assertEquals(borradosStorage.length, 250);
  assertEquals(r.errores, []);
});

Deno.test("si Storage falla NO se vacía la cola (se reintenta)", async () => {
  const cola = ["a.jpg", "b.jpg"];
  const { sb } = fakeSb(cola, { fallaRemove: true });
  const r = await purgarMediaEncolada(sb);
  assertEquals(r.borrados, 0);
  assertEquals(cola.length, 2);
  assertEquals(r.errores.length, 1);
});

Deno.test("cola vacía no hace nada", async () => {
  const { sb } = fakeSb([]);
  const r = await purgarMediaEncolada(sb);
  assertEquals(r, { tandas: 0, encolados_leidos: 0, borrados: 0, errores: [] });
});
