-- EM3: códigos RP sin huecos ni repetidos; un insert nuevo recibe el siguiente; reporte_por_codigo normaliza.
do $$
declare n int; d int; mx int; v_id uuid := gen_random_uuid(); v_cod text; v_u uuid;
begin
  select count(*), count(distinct codigo) into n, d from sgc.reportes_usuario;
  if n <> d then raise exception 'EM3: códigos repetidos (% filas, % distintos)', n, d; end if;
  if exists (select 1 from sgc.reportes_usuario where codigo !~ '^RP-\d{5,}$') then raise exception 'EM3: código con formato inválido'; end if;

  select usuario_id into v_u from sgc.reportes_usuario limit 1;
  if v_u is null then return; end if;
  select max(regexp_replace(codigo,'\D','','g')::int) into mx from sgc.reportes_usuario;
  insert into sgc.reportes_usuario (id, usuario_id, tipo, asunto, descripcion) values (v_id, v_u, 'bug', 'em3 test', 'em3 test') returning codigo into v_cod;
  if v_cod <> 'RP-' || lpad((mx + 1)::text, 5, '0') then raise exception 'EM3: el nuevo recibió % y se esperaba el siguiente de %', v_cod, mx; end if;
  if sgc.reporte_por_codigo(lower(v_cod)) is distinct from v_id then raise exception 'EM3: reporte_por_codigo(minúsculas) falló'; end if;
  if sgc.reporte_por_codigo(ltrim(regexp_replace(v_cod,'\D','','g'),'0')) is distinct from v_id then raise exception 'EM3: reporte_por_codigo(sin ceros) falló'; end if;
  delete from sgc.reportes_usuario where id = v_id;
  raise notice 'EM3 OK';
end $$;
