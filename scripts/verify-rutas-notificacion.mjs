// verify-rutas-notificacion.mjs — EM17 — una notificación nueva debe abrir el ELEMENTO, no solo el módulo.
// Revisa las migraciones desde el 28-dic-2026 y las edge functions: toda ruta literal de una notificación
// debe llevar ?id= (u otro parámetro), terminar en «/» (se le concatena el id), o justificarse.
// Justificar un aviso que de verdad es de la lista completa: comentario «ruta-modulo-ok: motivo» en la misma línea.
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';

const DESDE = '2026-12-28';
const LITERAL = /(['"`])(\/[a-z0-9][a-z0-9/_-]*)\1/gi;

export function rutasSinId(texto, esSql) {
  const malas = [];
  const lineas = texto.split(/\r?\n/);
  let enAviso = 0; // líneas restantes de una sentencia que notifica
  lineas.forEach((linea, i) => {
    const sinComentario = esSql ? linea.replace(/--.*$/, '') : linea.replace(/^\s*\/\/.*$/, '');
    if (/notificar_[a-z_]+\s*\(|into\s+sgc\.notificaciones/i.test(sinComentario)) enAviso = 8;
    const revisar = enAviso > 0 || (!esSql && /\b(p_)?ruta\s*:/.test(sinComentario));
    if (revisar && !/ruta-modulo-ok:/.test(linea)) {
      for (const m of sinComentario.matchAll(LITERAL)) {
        if (!m[2].endsWith('/')) malas.push({ linea: i + 1, ruta: m[2] });
      }
    }
    if (enAviso > 0) enAviso = /;\s*$/.test(sinComentario) ? 0 : enAviso - 1;
  });
  return malas;
}

/** Rutas de módulo que ya existían al crear el guard (lista completa a propósito o pendientes). No agregar nuevas aquí. */
const PREEXISTENTES = new Set(JSON.parse(readFileSync(new URL('./rutas-notificacion.excepciones.json', import.meta.url), 'utf8')));

function* archivos(dir) {
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) yield* archivos(p);
    else yield p.replace(/\\/g, '/');
  }
}

export function revisar() {
  const hallazgos = [];
  const lista = [
    ...readdirSync('sql').filter((f) => f.endsWith('.sql') && f.slice(0, 10) >= DESDE).map((f) => `sql/${f}`),
    ...[...archivos('supabase/functions')].filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts')),
  ];
  for (const f of lista) {
    for (const h of rutasSinId(readFileSync(f, 'utf8'), f.endsWith('.sql'))) {
      if (!PREEXISTENTES.has(`${f}::${h.ruta}`)) hallazgos.push({ archivo: f, ...h });
    }
  }
  return hallazgos;
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('verify-rutas-notificacion.mjs')) {
  const malas = revisar();
  if (malas.length) {
    console.error('🔴 Notificaciones que abren un módulo sin decir qué elemento:');
    for (const h of malas) console.error(`   ${h.archivo}:${h.linea}  ${h.ruta}  → añade ?id=<id> (o «ruta-modulo-ok: motivo»)`);
    process.exit(1);
  }
  console.log('✓ rutas de notificación: ninguna nueva sin id');
}
