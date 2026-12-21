// scripts/data-fixes/2026-12-19-hf-cerrar-conduces-viejos-2.mjs — CD10/regla 19
// Segunda tanda (pedido de Xaviel, 19-dic-2026): cierra como realizados TODOS los conduces que
// seguían en "despachado" tras la tanda 1 (8: Juan Ocsena x2, Jonathan Roman, El Flaco,
// Roberly Camacho, Abraham Mercedes, Miguel Polanco x2). Los 3 "rechazada" quedan fuera.
// Idempotente: solo actúa sobre los que SIGUEN en "despachado". No toca stock.
//   node scripts/data-fixes/2026-12-19-hf-cerrar-conduces-viejos-2.mjs --env prod            (simula)
//   node scripts/data-fixes/2026-12-19-hf-cerrar-conduces-viejos-2.mjs --env prod --yes --aplicar
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const argv = process.argv.slice(2);
const env = await resolverEnv(argv);
const aplicar = argv.includes('--aplicar');

const CERRAR = [
  'fb6fc82a-28a7-44d7-be65-4e66ad3c33de', '00db7b8c-1c10-4e30-abd2-170455cc2bdd',
  'c93c6199-2371-47c7-88b4-c1c64ba67de2', '18c310d6-1ae4-4cb6-b759-8df180dc5694',
  'e05becb9-6816-4ba2-a014-cc25fa073454', 'f6b2155c-38a6-4da0-8b26-fe21a53bcca3',
  '3188ee9b-b852-46ae-8ae0-c6e23cf6ae20', '88580b45-5cc4-4f14-a768-d89fa7134dae',
];
const lista = CERRAR.map((i) => `'${i}'`).join(',');

const antes = await dbQuery(env, `select id, estado from sgc.salidas_inventario where id in (${lista}) order by created_at`);
console.log(`Entorno ${env.entorno}: ${antes.length} de ${CERRAR.length} existen.`);
for (const r of antes) console.log(`  ${r.id.slice(0, 8)}  ${r.estado}`);
if (!aplicar) { console.log('Simulado (sin --aplicar): no se cambió nada.'); process.exit(0); }

await dbQuery(env, `
do $$
declare v_admin uuid; v_ids uuid[]; n int := 0;
begin
  select id into v_admin from sgc.usuarios where nombre = 'Xaviel Terrero' limit 1;
  if v_admin is null then raise exception 'No se encontró el usuario Xaviel Terrero'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);
  select coalesce(array_agg(id), '{}') into v_ids from sgc.salidas_inventario
   where id = any (array[${lista}]::uuid[]) and estado = 'despachado' and recibido_por is null;
  if array_length(v_ids, 1) > 0 then
    n := sgc.cerrar_conduces_administrativo(v_ids, 'Entrega realizada en su momento; no se confirmó en el sistema (limpieza pedida por Xaviel Terrero, 19-dic-2026).');
  end if;
  raise notice 'OK — % cerrados.', n;
end $$;`);
const despues = await dbQuery(env, `select id, estado from sgc.salidas_inventario where id in (${lista}) order by created_at`);
console.log('Después:');
for (const r of despues) console.log(`  ${r.id.slice(0, 8)}  ${r.estado}`);
