// 2026-12-19 — EK: encendido ESCALONADO de las familias `agentes_personales` y `calendario` en prod (OK de Xaviel, 19-dic).
// Etapa 1: pausa a todos los agentes personales salvo tecnologia@ y enciende las dos familias (solo Tecnología ve actuar al agente).
// Etapa 2: quita la pausa a todos (solo si la etapa 1 salió bien).
// Reversa total: update sgc.envios_automaticos set activo=false where familia in ('agentes_personales','calendario'); update sgc.agente_personal set pausado=false;
//   node scripts/data-fixes/2026-12-19-ek-encender-agentes-escalonado.mjs --env prod --yes --etapa 1            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-19-ek-encender-agentes-escalonado.mjs --env prod --yes --etapa 1 --aplicar
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const etapa = process.argv[process.argv.indexOf('--etapa') + 1];
if (!['1', '2'].includes(etapa)) throw new Error('--etapa 1|2');
const DUENO = "tecnologia@constructorasd.com";
console.log(`Entorno: ${env.entorno} · etapa ${etapa} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
console.log(JSON.stringify(await dbQuery(env, `select familia, activo from sgc.envios_automaticos where familia in ('agentes_personales','calendario') order by 1`)));
console.log(JSON.stringify(await dbQuery(env, `select count(*) total, count(*) filter (where pausado) pausados from sgc.agente_personal`)));
if (!aplicar) process.exit(0);
if (etapa === '1') {
  await dbQuery(env, `update sgc.agente_personal set pausado = (usuario_id <> (select id from sgc.usuarios where email='${DUENO}'))`);
  await dbQuery(env, `update sgc.envios_automaticos set activo=true where familia in ('agentes_personales','calendario')`);
} else {
  await dbQuery(env, `update sgc.agente_personal set pausado=false where pausado`);
}
console.log(JSON.stringify(await dbQuery(env, `select count(*) total, count(*) filter (where pausado) pausados from sgc.agente_personal`)));
