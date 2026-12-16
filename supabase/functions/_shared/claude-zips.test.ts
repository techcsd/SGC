import { assertEquals } from "jsr:@std/assert@1";
import { readZipCentralDirectory, extractZipEntry } from "./zip.ts";
import { zipDePack, zipDeSkill } from "./claude-zips.ts";

const enc = (t: string) => new TextEncoder().encode(t);
const dec = (b: Uint8Array) => new TextDecoder().decode(b);

Deno.test("zip de una skill: <slug>/SKILL.md y nada más (sin LEEME adentro)", async () => {
  const z = zipDeSkill({ slug: "resumir-documento", nombreArchivo: "SKILL.md", datos: enc("---\nname: resumir-documento\n---\nhola") });
  const entradas = readZipCentralDirectory(z);
  assertEquals(entradas.map((e) => e.name), ["resumir-documento/SKILL.md"]);
  assertEquals(dec(await extractZipEntry(z, entradas[0])).includes("name: resumir-documento"), true);
});

Deno.test("si lo guardado ya es .zip se entrega tal cual", () => {
  const original = enc("PK-fake");
  assertEquals(zipDeSkill({ slug: "x", nombreArchivo: "x.zip", datos: original }), original);
});

Deno.test("pack: LEEME.md en la raíz + un .zip por skill, y cada uno contiene <slug>/SKILL.md", async () => {
  const pack = zipDePack(
    [
      { slug: "pedir-bien-a-la-ia", nombreArchivo: "SKILL.md", datos: enc("a") },
      { slug: "notas-a-acta", nombreArchivo: "SKILL.md", datos: enc("b") },
    ],
    "# Cómo subirlas",
  );
  const entradas = readZipCentralDirectory(pack);
  assertEquals(entradas.map((e) => e.name).sort(), ["LEEME.md", "notas-a-acta.zip", "pedir-bien-a-la-ia.zip"]);
  const interno = entradas.find((e) => e.name === "notas-a-acta.zip")!;
  const interior = readZipCentralDirectory(await extractZipEntry(pack, interno));
  assertEquals(interior.map((e) => e.name), ["notas-a-acta/SKILL.md"]);
});
