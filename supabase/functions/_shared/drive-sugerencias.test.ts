import { assertEquals } from "jsr:@std/assert@1";
import { sugerenciasPorRol, sugerir } from "./drive-sugerencias.ts";
import { GoogleTokenError } from "./google-token.ts";

const f = (id: string) => ({ id, nombre: id.toUpperCase() });

Deno.test("sugerir: solo las carpetas que tiene al menos la mitad del rol, sin contar duplicados", () => {
  const r = sugerir(
    [{ rol_id: 1, correos: ["a@x", "b@x", "c@x", "d@x"] }],
    new Map([["a@x", [f("obras"), f("obras"), f("solo-a")]], ["b@x", [f("obras")]], ["c@x", []], ["d@x", []]]),
  );
  assertEquals(r, [{ carpeta_id: "obras", nombre: "OBRAS", con_rol: 2, total_rol: 4 }]);
});

Deno.test("sin delegación de Drive → disponible:false", async () => {
  const r = await sugerenciasPorRol([{ rol_id: 1, correos: ["a@x"] }], {
    token: () => Promise.reject(new GoogleTokenError("unauthorized_client", 401, "no")),
  });
  assertEquals(r, { disponible: false, carpetas: [], motivo: "sin_delegacion" });
});

Deno.test("usa el alcance que sí esté autorizado y solo cuenta carpetas compartidas", async () => {
  const pedidos: string[] = [];
  const r = await sugerenciasPorRol([{ rol_id: 1, correos: ["a@x", "b@x"] }], {
    token: (_c, scope) => {
      pedidos.push(scope);
      if (scope.endsWith("drive.metadata.readonly")) return Promise.reject(new GoogleTokenError("unauthorized_client", 401, "no"));
      return Promise.resolve("tok");
    },
    fetchFn: () => Promise.resolve(new Response(JSON.stringify({
      files: [{ id: "c", name: "Compartida", shared: true, ownedByMe: false }, { id: "p", name: "Privada", shared: false, ownedByMe: true }],
    }))),
  });
  assertEquals(r.carpetas, [{ carpeta_id: "c", nombre: "Compartida", con_rol: 2, total_rol: 2 }]);
  assertEquals(pedidos.length, 3); // prueba el estrecho una sola vez
});

Deno.test("rol sin compañeros → no inventa sugerencias", async () => {
  const r = await sugerenciasPorRol([{ rol_id: 1, correos: [] }], { token: () => Promise.resolve("tok") });
  assertEquals(r.motivo, "sin_companeros");
});
