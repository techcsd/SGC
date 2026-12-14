-- Prueba EI11: tope de 20/día, pendientes al resumen, RLS de wa_vinculacion. Corre en dev dentro de una transacción.
begin;
select set_config('request.jwt.claims', '', true);
-- 1) el tope corta en 20 y lo demás queda pendiente
do $$
declare i int; v boolean; enviados int := 0; pend int := 0;
begin
  delete from sgc.alertas_infra_log where clave like 'test-ei11-%';
  for i in 1..25 loop
    v := sgc.alerta_infra_puede_enviar('test-ei11-' || i, 'prueba', 20);
    if v then enviados := enviados + 1; else pend := pend + 1; end if;
  end loop;
  -- puede haber alertas reales del día: el invariante es que NUNCA se pasa de 20 enviados en el día
  if (select count(*) from sgc.alertas_infra_log where dia_rd = (now() at time zone 'America/Santo_Domingo')::date and enviada) > 20 then
    raise exception 'FALLO: se pasó del tope de 20';
  end if;
  if pend < 5 then raise exception 'FALLO: debían quedar >=5 pendientes, quedaron %', pend; end if;
end $$;
-- 2) wa_vinculacion: un usuario anónimo/authenticated sin rol no la ve
insert into sgc.wa_vinculacion (host, qr, codigo, vence_en) values ('test-ei11', 'qr', 'ABCD1234', now() + interval '60 seconds')
  on conflict (host) do update set vence_en = excluded.vence_en;
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
do $$ begin
  if exists (select 1 from sgc.wa_vinculacion where host = 'test-ei11') then raise exception 'FALLO: un usuario sin rol vio el código de vinculación'; end if;
end $$;
rollback;
