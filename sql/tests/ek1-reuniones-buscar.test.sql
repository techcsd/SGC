-- EK1: la RPC exige ≥3 letras y existe con el grant a authenticated; crons programados.
do $$ begin
  begin perform * from sgc.reunion_buscar_compa('ab'); raise exception 'debió fallar'; exception when sqlstate '22023' then null; end;
  if not has_function_privilege('authenticated','sgc.reunion_buscar_compa(text,date,date,text)','execute') then raise exception 'sin grant'; end if;
  if (select count(*) from cron.job where jobname in ('sgc-reunion-reintentar','sgc-reunion-purgar-audio')) <> 2 then raise exception 'faltan crons'; end if;
end $$;
