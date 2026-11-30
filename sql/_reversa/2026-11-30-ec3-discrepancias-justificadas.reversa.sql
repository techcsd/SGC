-- Reversa de 2026-11-30-ec3-discrepancias-justificadas.sql: vuelve el conciliador a su versión anterior y quita las RPC.
-- La tabla de justificaciones NO se borra (contiene motivos humanos); si hace falta: drop table sgc.odoo_discrepancias_justificadas (solo con OK).
begin;
set local lock_timeout = '3s';
drop function if exists sgc.odoo_discrepancia_justificar(uuid, text);
drop function if exists sgc.odoo_discrepancia_justificar_quitar(uuid, text);
CREATE OR REPLACE FUNCTION sgc.odoo_conciliar_registrar(p_instancia uuid, p_tipo text, p_discrepancias jsonb, p_alcance text[], p_resumen jsonb, p_marca timestamp with time zone DEFAULT NULL::timestamp with time zone, p_error text DEFAULT NULL::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_corrida uuid; v_claves text[]; v_retraso numeric; v_umbral integer; v_alertar integer := 0;
begin
  if auth.role() <> 'service_role' then raise exception 'Solo service_role' using errcode = '42501'; end if;
  insert into sgc.odoo_conciliacion_corridas (odoo_instancia_id, tipo, terminada_en, marca_agua, resumen, error)
    values (p_instancia, p_tipo, now(), p_marca, coalesce(p_resumen, '{}'::jsonb), p_error) returning id into v_corrida;
  if p_error is not null then return jsonb_build_object('corrida', v_corrida, 'error', p_error); end if;

  select coalesce(array_agg(x->>'clave'), '{}') into v_claves from jsonb_array_elements(coalesce(p_discrepancias, '[]'::jsonb)) x;

  insert into sgc.odoo_discrepancias (odoo_instancia_id, clave, tipo, salida_id, picking_id, detalle)
  select p_instancia, x->>'clave', x->>'tipo', nullif(x->>'salida_id','')::uuid, nullif(x->>'picking_id','')::bigint, x->>'detalle'
  from jsonb_array_elements(coalesce(p_discrepancias, '[]'::jsonb)) x
  on conflict (odoo_instancia_id, clave) do update
    set ultima_vez = now(), detalle = excluded.detalle,
        primera_vez = case when sgc.odoo_discrepancias.resuelta_en is not null then now() else sgc.odoo_discrepancias.primera_vez end,
        alertada_en = case when sgc.odoo_discrepancias.resuelta_en is not null then null else sgc.odoo_discrepancias.alertada_en end,
        resuelta_en = null;

  update sgc.odoo_discrepancias set resuelta_en = now()
   where odoo_instancia_id = p_instancia and resuelta_en is null and tipo = any(p_alcance) and not (clave = any(v_claves));

  -- Metricas: retraso del outbox de salidas (min), inciertos abiertos, deriva > 24 h.
  select coalesce(extract(epoch from (now() - min(creado_en))) / 60, 0) into v_retraso
    from sgc.odoo_eventos where agregado_tipo = 'salida_inventario' and estado in ('pendiente','reintento') and odoo_instancia_id = p_instancia
       and exists (select 1 from sgc.odoo_publicacion_politica pp where pp.agregado_tipo = 'salida_inventario' and pp.habilitada);
  select coalesce(nullif(valor,'')::integer, 5) into v_umbral from sgc.parametros where clave = 'odoo_outbox_retraso_min';
  v_umbral := coalesce(v_umbral, 5);

  -- Alerta una sola vez por hallazgo de transito vencido; y una por hora si el outbox va atrasado.
  with al as (update sgc.odoo_discrepancias set alertada_en = now()
      where odoo_instancia_id = p_instancia and tipo = 'transito_vencido' and resuelta_en is null and alertada_en is null returning 1)
  select count(*) into v_alertar from al;
  if v_alertar > 0 then
    perform sgc.odoo_notificar_tecnologia('Material en tránsito vencido',
      v_alertar || ' conduce(s) llevan más de ' || coalesce((select valor from sgc.parametros where clave = 'odoo_transito_horas_max'), '72') || ' h en tránsito en Odoo.', '/tecnologia/odoo-conciliacion');
  end if;
  if v_retraso > v_umbral and not exists (select 1 from sgc.notificaciones where tipo = 'alerta' and titulo = 'Cola de Odoo atrasada' and created_at > now() - interval '1 hour') then
    perform sgc.odoo_notificar_tecnologia('Cola de Odoo atrasada',
      'Hay conduces esperando publicarse en Odoo hace ' || round(v_retraso)::text || ' min.', '/tecnologia/odoo-sync');
  end if;

  return jsonb_build_object('corrida', v_corrida, 'retraso_outbox_min', round(v_retraso),
    'inciertos_abiertos', (select count(*) from sgc.salidas_inventario where odoo_instancia_id = p_instancia and odoo_sync_estado = 'incierto'),
    'deriva_24h', (select count(*) from sgc.odoo_discrepancias where odoo_instancia_id = p_instancia and resuelta_en is null and primera_vez < now() - interval '24 hours'),
    'abiertas', (select count(*) from sgc.odoo_discrepancias where odoo_instancia_id = p_instancia and resuelta_en is null));
end $function$;
commit;
