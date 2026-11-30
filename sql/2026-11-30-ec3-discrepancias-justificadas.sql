-- 2026-11-30 -- EC3 (#204): hallazgos del conciliador JUSTIFICADOS con motivo.
-- Hoy un hallazgo explicado (p.ej. pickings tocados a mano por Tecnologia el 22-nov, o pruebas en vivo de un colaborador) se reabre en cada
-- corrida y mantiene «fuera de canal» > 0, aunque ya este explicado. Ahora Tecnologia/admin lo justifica con un motivo (>= 15 caracteres), queda
-- registrado quien y cuando, y el conciliador ya no lo reabre. Es REVERSIBLE (odoo_discrepancia_justificar_quitar). Aditiva:
-- tabla nueva + 2 RPC + CREATE OR REPLACE de odoo_conciliar_registrar (mismo contrato; solo el INSERT salta lo justificado).
-- Reversa: sql/_reversa/2026-11-30-ec3-discrepancias-justificadas.reversa.sql
begin;
set local lock_timeout = '3s';

create table if not exists sgc.odoo_discrepancias_justificadas (
  odoo_instancia_id uuid not null,
  clave text not null,
  tipo text not null,
  motivo text not null check (length(btrim(motivo)) >= 15),
  justificada_por uuid,
  justificada_en timestamptz not null default now(),
  primary key (odoo_instancia_id, clave)
);
alter table sgc.odoo_discrepancias_justificadas enable row level security;
drop policy if exists odoo_disc_just_sel on sgc.odoo_discrepancias_justificadas;
create policy odoo_disc_just_sel on sgc.odoo_discrepancias_justificadas for select to authenticated using (sgc.es_tecnologia() or sgc.is_admin());
grant select on sgc.odoo_discrepancias_justificadas to authenticated;
grant all on sgc.odoo_discrepancias_justificadas to service_role;

create or replace function sgc.odoo_discrepancia_justificar(p_id uuid, p_motivo text)
returns void language plpgsql security definer set search_path to 'sgc', 'pg_temp' as $fn$
declare v sgc.odoo_discrepancias%rowtype;
begin
  if not (sgc.es_tecnologia() or sgc.is_admin()) then
    raise exception 'Solo Tecnología o un administrador puede justificar un hallazgo.' using errcode = '42501';
  end if;
  if length(btrim(coalesce(p_motivo, ''))) < 15 then
    raise exception 'Explica el motivo con al menos 15 caracteres.' using errcode = '22023';
  end if;
  select * into v from sgc.odoo_discrepancias where id = p_id;
  if not found then raise exception 'Hallazgo no encontrado.' using errcode = 'P0002'; end if;
  insert into sgc.odoo_discrepancias_justificadas (odoo_instancia_id, clave, tipo, motivo, justificada_por)
    values (v.odoo_instancia_id, v.clave, v.tipo, btrim(p_motivo), auth.uid())
  on conflict (odoo_instancia_id, clave) do update set motivo = excluded.motivo, justificada_por = excluded.justificada_por, justificada_en = now();
  update sgc.odoo_discrepancias set resuelta_en = coalesce(resuelta_en, now()) where id = p_id;
end $fn$;

create or replace function sgc.odoo_discrepancia_justificar_quitar(p_instancia uuid, p_clave text)
returns void language plpgsql security definer set search_path to 'sgc', 'pg_temp' as $fn$
begin
  if not (sgc.es_tecnologia() or sgc.is_admin()) then
    raise exception 'Solo Tecnología o un administrador puede quitar una justificación.' using errcode = '42501';
  end if;
  delete from sgc.odoo_discrepancias_justificadas where odoo_instancia_id = p_instancia and clave = p_clave;
  -- el próximo ciclo del conciliador lo vuelve a abrir si la deriva sigue ahí
end $fn$;

revoke all on function sgc.odoo_discrepancia_justificar(uuid, text), sgc.odoo_discrepancia_justificar_quitar(uuid, text) from public, anon;
grant execute on function sgc.odoo_discrepancia_justificar(uuid, text), sgc.odoo_discrepancia_justificar_quitar(uuid, text) to authenticated, service_role;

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
  -- EC3: un hallazgo JUSTIFICADO por Tecnología (con motivo) no se reabre en cada corrida.
  where not exists (select 1 from sgc.odoo_discrepancias_justificadas j where j.odoo_instancia_id = p_instancia and j.clave = x->>'clave')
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
