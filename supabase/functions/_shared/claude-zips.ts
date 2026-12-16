// _shared/claude-zips.ts — EJ2 (ronda 16-dic-2026). Estructura de los zips del módulo Claude.
//
//  • Zip de UNA skill  → `<slug>/SKILL.md` (+ recursos). Listo para «Subir skill» en Claude SIN descomprimir.
//    Las instrucciones NO van adentro (si no, el LEEME termina siendo parte de la skill): van en la pantalla del SGC.
//  • Pack              → un .zip POR skill (cada uno listo para subir) + `LEEME.md` en la raíz.
import { buildStoreZip } from "./zip.ts";

export interface ArchivoSkill { slug: string; nombreArchivo: string; datos: Uint8Array }

/** Si lo guardado ya es un .zip (la persona subió uno), se entrega tal cual; si es un .md, se envuelve en `<slug>/SKILL.md`. */
export function zipDeSkill(s: ArchivoSkill): Uint8Array {
  if (/\.zip$/i.test(s.nombreArchivo)) return s.datos;
  return buildStoreZip([{ name: `${s.slug}/SKILL.md`, data: s.datos }]);
}

export function zipDePack(skills: ArchivoSkill[], leeme: string, notas: { name: string; data: Uint8Array }[] = []): Uint8Array {
  return buildStoreZip([
    { name: "LEEME.md", data: new TextEncoder().encode(leeme) },
    ...skills.map((s) => ({ name: `${s.slug}.zip`, data: zipDeSkill(s) })),
    ...notas,
  ]);
}
