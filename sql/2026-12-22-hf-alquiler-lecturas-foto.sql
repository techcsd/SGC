-- HOTFIX alquiler: el operador SOLO toma una foto del horómetro y elige un motivo; el sistema calcula las horas.
--  · sgc.alquiler_lecturas = marcas del día (inicio del día / pausa de comida / pausa / reanudar / fin de jornada / combustible).
--  · Las horas del día = horómetro del fin − horómetro del inicio (el horómetro no avanza con la máquina parada, así que las pausas
--    no se descuentan a mano). Alimenta alquiler_reportes_diarios (mismo flujo de revisión/estado de cuenta) y vehiculos.kilometraje.
--  · Combustible: foto del horómetro + (opcional) foto del conduce o galones escritos; también marca una lectura.
--  · alquiler_horas_resumen / alquiler_lecturas_de: horas por día, semana y mes para Flota/Logística.

create table if not exists sgc.alquiler_lecturas (
  id uuid primary key default gen_random_uuid(),
  client_uuid uuid unique,
  contrato_id uuid not null references sgc.alquiler_contratos(id),
  vehiculo_id uuid not null references sgc.vehiculos(id),
  fecha date not null,
  momento timestamptz not null default now(),
  motivo text not null check (motivo in ('inicio_dia','pausa_comida','pausa','reanudar','fin_jornada','combustible')),
  horometro numeric(12,1) not null check (horometro >= 0),
  horometro_ia numeric(12,1),
  confianza_ia numeric(3,2) check (confianza_ia is null or confianza_ia between 0 and 1),
  foto_path text,
  registrado_por uuid not null references sgc.usuarios(id),
  es_prueba boolean not null default false,
  created_at timestamptz not null default now()
);
create index if not exists alquiler_lecturas_contrato_idx on sgc.alquiler_lecturas (contrato_id, momento);
alter table sgc.alquiler_lecturas enable row level security;
drop policy if exists "alquiler_lecturas: ver" on sgc.alquiler_lecturas;
create policy "alquiler_lecturas: ver" on sgc.alquiler_lecturas for select to authenticated
  using (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(contrato_id));
revoke all on sgc.alquiler_lecturas from anon, authenticated;
grant select on sgc.alquiler_lecturas to authenticated;
grant all on sgc.alquiler_lecturas to service_role;
-- Como las demás tablas del módulo, es «libre» para el aislamiento del externo (su propia política limita a sus contratos).
drop policy if exists em10_externo_fuera on sgc.alquiler_lecturas;

alter table sgc.alquiler_combustible add column if not exists client_uuid uuid unique;
alter table sgc.alquiler_combustible add column if not exists foto_horometro_path text;
alter table sgc.alquiler_combustible add column if not exists horometro numeric(12,1);

-- ── Registrar una lectura (foto del horómetro + motivo) ─────────────────────
create or replace function sgc.alquiler_lectura_registrar(
  p_client_uuid uuid, p_contrato uuid, p_motivo text, p_horometro numeric, p_foto_path text default null,
  p_horometro_ia numeric default null, p_confianza_ia numeric default null, p_momento timestamptz default null)
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $$
declare
  v_c sgc.alquiler_contratos%rowtype; v_gestor boolean := sgc.alquiler_gestor(); v_mom timestamptz := coalesce(p_momento, now());
  v_fecha date; v_id uuid; v_prev numeric; v_prev_mom timestamptz; v_ini numeric; v_fin numeric; v_t_ini timestamptz; v_t_fin timestamptz;
  v_alm integer := 0; v_rep sgc.alquiler_reportes_diarios%rowtype;
begin
  if auth.uid() is null then raise exception 'No autenticado.' using errcode = '42501'; end if;
  if p_client_uuid is not null then
    select id, fecha into v_id, v_fecha from sgc.alquiler_lecturas where client_uuid = p_client_uuid;
    if found then return jsonb_build_object('id', v_id, 'repetida', true, 'fecha', v_fecha); end if;
  end if;
  select * into v_c from sgc.alquiler_contratos where id = p_contrato;
  if not found then raise exception 'Contrato no encontrado.' using errcode = 'P0002'; end if;
  if not (v_gestor or sgc.alquiler_en_contrato(p_contrato, 'operador')) then
    raise exception 'No eres operador de este contrato.' using errcode = '42501'; end if;
  if v_c.estado <> 'activo' then raise exception 'El contrato no está activo.' using errcode = '22023'; end if;
  if p_motivo is null or p_motivo not in ('inicio_dia','pausa_comida','pausa','reanudar','fin_jornada','combustible') then
    raise exception 'Motivo no válido.' using errcode = '22023'; end if;
  if p_horometro is null or p_horometro < 0 then raise exception 'Falta la lectura del horómetro.' using errcode = '22023'; end if;
  if v_mom > now() + interval '10 minutes' then raise exception 'La lectura no puede ser del futuro.' using errcode = '22023'; end if;
  if not v_gestor and v_mom < now() - interval '7 days' then
    raise exception 'Solo se pueden registrar los últimos 7 días; pide a CSD que lo corrija.' using errcode = '22023'; end if;
  v_fecha := (v_mom at time zone 'America/Santo_Domingo')::date;
  if v_fecha < v_c.desde then raise exception 'Esa fecha es anterior al inicio del contrato.' using errcode = '22023'; end if;

  -- Coherencia con la lectura anterior (el horómetro nunca baja).
  select l.horometro, l.momento into v_prev, v_prev_mom from sgc.alquiler_lecturas l
   where l.contrato_id = p_contrato and l.momento <= v_mom order by l.momento desc limit 1;
  if v_prev is null then v_prev := v_c.horometro_entrega; end if;
  if p_horometro < v_prev then
    raise exception 'La lectura (%) es menor a la anterior (%). Revisa la foto.', p_horometro, v_prev using errcode = '22023'; end if;
  if v_prev_mom is not null and (v_prev_mom at time zone 'America/Santo_Domingo')::date = v_fecha and p_horometro - v_prev > 16 and not v_gestor then
    raise exception 'Son más de 16 horas desde la lectura anterior de hoy. Revisa la foto.' using errcode = '22023'; end if;

  insert into sgc.alquiler_lecturas (client_uuid, contrato_id, vehiculo_id, fecha, momento, motivo, horometro, horometro_ia, confianza_ia, foto_path, registrado_por, es_prueba)
  values (p_client_uuid, p_contrato, v_c.vehiculo_id, v_fecha, v_mom, p_motivo, p_horometro, p_horometro_ia, p_confianza_ia, p_foto_path, auth.uid(), v_c.es_prueba)
  returning id into v_id;

  -- Resumen del día: inicio = lectura «inicio del día» (si no hay, la primera del día); fin = la última.
  select coalesce((select l.horometro from sgc.alquiler_lecturas l where l.contrato_id = p_contrato and l.fecha = v_fecha and l.motivo = 'inicio_dia' order by l.momento limit 1),
                  (select l.horometro from sgc.alquiler_lecturas l where l.contrato_id = p_contrato and l.fecha = v_fecha order by l.momento limit 1)),
         (select l.horometro from sgc.alquiler_lecturas l where l.contrato_id = p_contrato and l.fecha = v_fecha order by l.momento desc limit 1),
         (select min(l.momento) from sgc.alquiler_lecturas l where l.contrato_id = p_contrato and l.fecha = v_fecha),
         (select max(l.momento) from sgc.alquiler_lecturas l where l.contrato_id = p_contrato and l.fecha = v_fecha)
    into v_ini, v_fin, v_t_ini, v_t_fin;
  -- Minutos de comida: de «pausa de comida» a la siguiente lectura.
  select coalesce(sum(least(240, greatest(0, extract(epoch from (nx.momento - l.momento)) / 60))), 0)::int into v_alm
    from sgc.alquiler_lecturas l
    join lateral (select n.momento from sgc.alquiler_lecturas n where n.contrato_id = l.contrato_id and n.fecha = l.fecha and n.momento > l.momento order by n.momento limit 1) nx on true
   where l.contrato_id = p_contrato and l.fecha = v_fecha and l.motivo = 'pausa_comida';

  select * into v_rep from sgc.alquiler_reportes_diarios where contrato_id = p_contrato and fecha = v_fecha for update;
  if found then
    update sgc.alquiler_reportes_diarios set
        hora_inicio = (v_t_ini at time zone 'America/Santo_Domingo')::time,
        hora_fin = greatest((v_t_fin at time zone 'America/Santo_Domingo')::time, (v_t_ini at time zone 'America/Santo_Domingo')::time),
        almuerzo_min = least(240, v_alm), horometro_inicio = v_ini, horometro_fin = v_fin,
        estado = 'por_revisar', nota_revision = null, confirmado_por_supervisor = null, confirmado_en = null,
        historial = historial || jsonb_build_array(jsonb_build_object('cuando', now(), 'por', auth.uid(), 'lectura', p_motivo, 'horometro', p_horometro,
          'antes', jsonb_build_object('horometro_inicio', v_rep.horometro_inicio, 'horometro_fin', v_rep.horometro_fin, 'estado', v_rep.estado))),
        updated_at = now()
     where id = v_rep.id;
  else
    insert into sgc.alquiler_reportes_diarios (contrato_id, vehiculo_id, fecha, hora_inicio, hora_fin, almuerzo_min, horometro_inicio, horometro_fin,
        que_hizo, reportado_por, es_prueba)
    values (p_contrato, v_c.vehiculo_id, v_fecha, (v_t_ini at time zone 'America/Santo_Domingo')::time,
        greatest((v_t_fin at time zone 'America/Santo_Domingo')::time, (v_t_ini at time zone 'America/Santo_Domingo')::time),
        least(240, v_alm), v_ini, v_fin, 'Registro por fotos del horómetro', auth.uid(), v_c.es_prueba);
  end if;

  -- La máquina en Flota refleja su horómetro real (solo sube).
  update sgc.vehiculos set kilometraje = round(p_horometro)::int, updated_at = now()
   where id = v_c.vehiculo_id and (kilometraje is null or round(p_horometro)::int > kilometraje);

  return jsonb_build_object('id', v_id, 'fecha', v_fecha, 'horometro_inicio', v_ini, 'horometro_fin', v_fin, 'horas_dia', v_fin - v_ini);
end $$;

-- ── Combustible: foto del horómetro + (opcional) conduce o galones escritos ──
drop function if exists sgc.alquiler_combustible_registrar(uuid, date, numeric, text, text, text);
create or replace function sgc.alquiler_combustible_registrar(p_contrato uuid, p_fecha date, p_galones numeric,
  p_pagado_por text default 'cliente', p_foto_path text default null, p_nota text default null,
  p_foto_horometro_path text default null, p_horometro numeric default null, p_client_uuid uuid default null,
  p_horometro_ia numeric default null, p_confianza_ia numeric default null)
returns uuid language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_id uuid;
begin
  if p_client_uuid is not null then
    select id into v_id from sgc.alquiler_combustible where client_uuid = p_client_uuid;
    if found then return v_id; end if;
  end if;
  if not (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(p_contrato, 'operador')) then
    raise exception 'No eres operador de este contrato.' using errcode = '42501'; end if;
  if p_galones is null or p_galones <= 0 then raise exception 'Los galones deben ser mayores a 0.' using errcode = '22023'; end if;
  if p_fecha is null or p_fecha > current_date then raise exception 'Fecha no válida.' using errcode = '22023'; end if;
  insert into sgc.alquiler_combustible (client_uuid, contrato_id, fecha, galones, pagado_por, foto_path, nota, foto_horometro_path, horometro, registrado_por)
  values (p_client_uuid, p_contrato, p_fecha, p_galones, coalesce(p_pagado_por, 'cliente'), p_foto_path, p_nota, p_foto_horometro_path, p_horometro, auth.uid())
  returning id into v_id;
  if p_horometro is not null then
    perform sgc.alquiler_lectura_registrar(null, p_contrato, 'combustible', p_horometro, p_foto_horometro_path, p_horometro_ia, p_confianza_ia, null);
  end if;
  return v_id;
end $$;

-- ── Horas de uso por día, semana y mes (Flota / Logística / Dirección) ──────
create or replace function sgc.alquiler_horas_resumen(p_contrato uuid default null, p_dias integer default 90)
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare v_gestor boolean := sgc.alquiler_gestor(); v_hoy date := (now() at time zone 'America/Santo_Domingo')::date; r jsonb;
begin
  if auth.uid() is null then raise exception 'No autenticado.' using errcode = '42501'; end if;
  p_dias := least(greatest(coalesce(p_dias, 90), 7), 365);
  select coalesce(jsonb_agg(t.x order by t.x->>'codigo'), '[]'::jsonb) into r from (
    select jsonb_build_object(
      'contrato_id', c.id, 'codigo', c.codigo, 'estado', c.estado,
      'maquina', coalesce(v.alias, trim(coalesce(v.marca,'') || ' ' || coalesce(v.modelo,''))) || ' · ' || v.placa,
      'cliente', cl.nombre, 'obra', c.obra_cliente,
      'ultima_lectura', (select jsonb_build_object('momento', l.momento, 'motivo', l.motivo, 'horometro', l.horometro)
                           from sgc.alquiler_lecturas l where l.contrato_id = c.id order by l.momento desc limit 1),
      'estado_hoy', coalesce((select case when l.fecha <> v_hoy then 'sin_reporte'
                                          when l.motivo in ('inicio_dia','reanudar','combustible') then 'trabajando'
                                          when l.motivo in ('pausa','pausa_comida') then 'en_pausa' else 'termino' end
                                from sgc.alquiler_lecturas l where l.contrato_id = c.id order by l.momento desc limit 1), 'sin_reporte'),
      'horas_hoy', coalesce((select sum(d.horas_horometro) from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.fecha = v_hoy), 0),
      'horas_semana', coalesce((select sum(d.horas_horometro) from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.fecha >= date_trunc('week', v_hoy)::date), 0),
      'horas_mes', coalesce((select sum(d.horas_horometro) from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.fecha >= date_trunc('month', v_hoy)::date), 0),
      'promedio_30d', coalesce((select round(sum(d.horas_horometro) / greatest(1, count(*)), 1) from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.fecha > v_hoy - 30), 0),
      'galones_mes', coalesce((select sum(f.galones) from sgc.alquiler_combustible f where f.contrato_id = c.id and f.fecha >= date_trunc('month', v_hoy)::date), 0),
      'dias_por_revisar', (select count(*) from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.estado = 'por_revisar'),
      'dias', coalesce((select jsonb_agg(jsonb_build_object('fecha', d.fecha, 'horas', d.horas_horometro, 'estado', d.estado,
                          'inicio', d.horometro_inicio, 'fin', d.horometro_fin) order by d.fecha desc)
                          from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.fecha > v_hoy - p_dias), '[]'::jsonb),
      'semanas', coalesce((select jsonb_agg(jsonb_build_object('desde', s.sem, 'horas', s.h, 'dias', s.n) order by s.sem desc)
                          from (select date_trunc('week', d.fecha)::date sem, sum(d.horas_horometro) h, count(*) n
                                  from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id and d.fecha > v_hoy - p_dias group by 1) s), '[]'::jsonb),
      'meses', coalesce((select jsonb_agg(jsonb_build_object('desde', s.mes, 'horas', s.h, 'dias', s.n) order by s.mes desc)
                          from (select date_trunc('month', d.fecha)::date mes, sum(d.horas_horometro) h, count(*) n
                                  from sgc.alquiler_reportes_diarios d where d.contrato_id = c.id group by 1) s), '[]'::jsonb)
    ) x
    from sgc.alquiler_contratos c
    join sgc.vehiculos v on v.id = c.vehiculo_id
    join sgc.clientes cl on cl.id = c.cliente_id
   where (p_contrato is null or c.id = p_contrato)
     and (v_gestor or sgc.alquiler_en_contrato(c.id))
  ) t;
  return r;
end $$;

create or replace function sgc.alquiler_lecturas_de(p_contrato uuid, p_dias integer default 7)
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
begin
  if auth.uid() is null then raise exception 'No autenticado.' using errcode = '42501'; end if;
  if not (sgc.alquiler_gestor() or sgc.alquiler_en_contrato(p_contrato)) then
    raise exception 'No tienes acceso a este contrato.' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', l.id, 'fecha', l.fecha, 'momento', l.momento, 'motivo', l.motivo,
            'horometro', l.horometro, 'horometro_ia', l.horometro_ia, 'confianza_ia', l.confianza_ia, 'foto_path', l.foto_path,
            'por', (select u.nombre from sgc.usuarios u where u.id = l.registrado_por)) order by l.momento desc)
          from sgc.alquiler_lecturas l
         where l.contrato_id = p_contrato and l.fecha > (now() at time zone 'America/Santo_Domingo')::date - least(greatest(coalesce(p_dias, 7), 1), 60)), '[]'::jsonb);
end $$;

revoke all on function sgc.alquiler_lectura_registrar(uuid, uuid, text, numeric, text, numeric, numeric, timestamptz) from public, anon;
grant execute on function sgc.alquiler_lectura_registrar(uuid, uuid, text, numeric, text, numeric, numeric, timestamptz) to authenticated, service_role;
revoke all on function sgc.alquiler_combustible_registrar(uuid, date, numeric, text, text, text, text, numeric, uuid, numeric, numeric) from public, anon;
grant execute on function sgc.alquiler_combustible_registrar(uuid, date, numeric, text, text, text, text, numeric, uuid, numeric, numeric) to authenticated, service_role;
revoke all on function sgc.alquiler_horas_resumen(uuid, integer) from public, anon;
grant execute on function sgc.alquiler_horas_resumen(uuid, integer) to authenticated, service_role;
revoke all on function sgc.alquiler_lecturas_de(uuid, integer) from public, anon;
grant execute on function sgc.alquiler_lecturas_de(uuid, integer) to authenticated, service_role;
