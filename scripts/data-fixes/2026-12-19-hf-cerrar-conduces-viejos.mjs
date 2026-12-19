// scripts/data-fixes/2026-12-19-hf-cerrar-conduces-viejos.mjs — CD10/regla 19
// Pedido de Raykler Peña: conduces de 97–130 días en "despachado" que ya se hicieron.
//   · CERRAR como realizados (sgc.cerrar_conduces_administrativo, no toca stock): 10 conduces
//     de Bernabel Ortiz, Wagner De los Santos (2), Polin Ramírez (5), Ivan Lapaix, Roberly Camacho.
//   · ANULAR (sgc.anular_conduce, repone stock): 2 de Test User 3 (conduces de prueba).
//   · FUERA: los 3 "rechazada" y los más nuevos (Juan Ocsena, etc.).
// Solo actúa sobre los que SIGUEN en "despachado" (idempotente). Se ejecuta como Xaviel (admin).
//   node scripts/data-fixes/2026-12-19-hf-cerrar-conduces-viejos.mjs --env prod            (simula)
//   node scripts/data-fixes/2026-12-19-hf-cerrar-conduces-viejos.mjs --env prod --yes --aplicar
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const argv = process.argv.slice(2);
const env = await resolverEnv(argv);
const aplicar = argv.includes('--aplicar');

const CERRAR = [
  'd483dbe8-f718-4595-8e7e-26d141399b9f', '4a1fc3c1-62f7-4712-8780-f50870b614e9',
  '53486e78-9bef-4337-9bff-e32a882dfb8a', '3223a9e0-2ced-4daa-89c1-420a39ac0c2f',
  '909b84a8-5058-43ee-8521-56f5ae3b50b1', '4f6308bf-4b15-4f84-b033-a863dc8b7d18',
  'f9cff145-dac7-4925-ae6f-5413ce040b72', '2547faac-4109-40de-8aeb-3da9a0de7a50',
  '1843c6cd-b18b-4210-a1f6-c23f2ce4f4fb', '5819a8b0-fe74-4281-98e3-4a508a78523d',
];
const ANULAR = [
  '37a55504-4dd8-4361-96b7-dcd1384f865b', 'aa1c5276-f3ef-40d1-86b5-c6abe13629d0',
];
const todos = [...CERRAR, ...ANULAR].map((i) => `'${i}'`).join(',');

const estado = await dbQuery(env, `select id, estado, es_prueba from sgc.salidas_inventario where id in (${todos}) order by created_at`);
console.log(`Entorno ${env.entorno}: ${estado.length} de ${CERRAR.length + ANULAR.length} conduces existen.`);
for (const r of estado) console.log(`  ${r.id.slice(0, 8)}  ${r.estado}  prueba=${r.es_prueba}`);
if (!aplicar) { console.log('Simulado (sin --aplicar): no se cambió nada.'); process.exit(0); }

const sql = `
do $$
declare v_admin uuid; v_cerrar uuid[]; v_anular uuid; n int := 0;
begin
  select id into v_admin from sgc.usuarios where nombre = 'Xaviel Terrero' limit 1;
  if v_admin is null then raise exception 'No se encontró el usuario Xaviel Terrero'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  perform set_config('role', 'authenticated', true);

  select coalesce(array_agg(id), '{}') into v_cerrar from sgc.salidas_inventario
   where id = any (array[${CERRAR.map((i) => `'${i}'`).join(',')}]::uuid[]) and estado = 'despachado' and recibido_por is null;
  if array_length(v_cerrar, 1) > 0 then
    n := sgc.cerrar_conduces_administrativo(v_cerrar, 'Entrega realizada en su momento; no se confirmó en el sistema (pedido de Raykler Peña, 19-dic-2026).');
  end if;

  for v_anular in select id from sgc.salidas_inventario
   where id = any (array[${ANULAR.map((i) => `'${i}'`).join(',')}]::uuid[]) and estado = 'despachado' and recibido_por is null loop
    perform sgc.anular_conduce(v_anular, 'Conduce de prueba (Test User 3) sin entrega real; limpieza pedida por Raykler Peña, 19-dic-2026.');
  end loop;
  raise notice 'OK — % cerrados.', n;
end $$;`;
await dbQuery(env, sql);
const despues = await dbQuery(env, `select id, estado from sgc.salidas_inventario where id in (${todos}) order by created_at`);
console.log('Después:');
for (const r of despues) console.log(`  ${r.id.slice(0, 8)}  ${r.estado}`);
