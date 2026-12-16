-- Prueba EJ2: claude_mi_conexion trae preguntas_reales (sin contar las de arranque) y uso_skill. DEV, transacción con rollback.
begin;
do $$
declare v_u uuid; r jsonb;
begin
  select id into v_u from sgc.usuarios limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  insert into sgc.claude_llamadas (usuario_id, herramienta, ok) values (v_u, 'quien_soy', true);
  set local role authenticated;
  r := sgc.claude_mi_conexion();
  reset role;
  if (r->>'preguntas_reales')::int <> 0 and not exists (select 1 from sgc.claude_llamadas where usuario_id = v_u and herramienta not in ('quien_soy','que_puedo_consultar','mis_permisos','leer_skill_claude','mis_skills_claude')) then
    raise exception 'FALLO: quien_soy no debe contar como pregunta real';
  end if;
  insert into sgc.claude_llamadas (usuario_id, herramienta, ok) values (v_u, 'buscar_folio', true);
  insert into sgc.claude_llamadas (usuario_id, herramienta, ok) values (v_u, 'leer_skill_claude', true);
  set local role authenticated;
  r := sgc.claude_mi_conexion();
  reset role;
  if (r->>'preguntas_reales')::int < 1 then raise exception 'FALLO: buscar_folio debe contar como pregunta real'; end if;
  if not (r->>'uso_skill')::boolean then raise exception 'FALLO: leer_skill_claude debe marcar uso_skill'; end if;
end $$;
rollback;
