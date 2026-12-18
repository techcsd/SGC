drop function if exists sgc.reunion_buscar_compa(text, date, date, text);
do $$ begin perform cron.unschedule('sgc-reunion-reintentar'); exception when others then null; end $$;
do $$ begin perform cron.unschedule('sgc-reunion-purgar-audio'); exception when others then null; end $$;
