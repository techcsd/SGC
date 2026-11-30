-- EC2/EC4/EC11/EC5 — Preferencias nuevas por persona (aditivo sobre sgc.usuario_preferencias, patrón DG8):
--   dashboard_ocultos     text[]  — secciones del Dashboard que la persona ocultó (lista CERRADA; por defecto todo visible).
--   animaciones_cabecera  boolean — animación junto al título de cada pantalla (por defecto encendida).
-- Sigue el patrón BS3/DG8: mis_preferencias() las devuelve y set_mi_preferencia(clave, valor) las escribe (whitelist estricta).
-- No agrega tablas ni cambia permisos de nadie: solo el propio usuario lee/escribe lo suyo (auth.uid()).
-- Reversa: sql/_reversa/2026-11-30-ec-preferencias-dashboard-cabecera.reversa.sql
begin;
set local lock_timeout = '3s';
set local search_path = sgc, public;

alter table sgc.usuario_preferencias
  add column if not exists dashboard_ocultos text[] not null default '{}',
  add column if not exists animaciones_cabecera boolean default true;

create or replace function sgc.mis_preferencias()
returns jsonb
language sql
security definer
set search_path = sgc, public
stable
as $$
  select jsonb_build_object(
    'idioma',                           coalesce(up.idioma, u.idioma, 'es'),
    'tema',                             coalesce(up.tema, 'sistema'),
    'densidad',                         coalesce(up.densidad, 'normal'),
    'tamano_letra',                     coalesce(up.tamano_letra, 'normal'),
    'modulo_inicio',                    up.modulo_inicio,
    'idioma_elegido_at',                up.idioma_elegido_at,
    'compa_flotante',                   coalesce(up.compa_flotante, true),
    'compa_flotante_recordar_posicion', coalesce(up.compa_flotante_recordar_posicion, true),
    'dashboard_ocultos',                to_jsonb(coalesce(up.dashboard_ocultos, '{}'::text[])),
    'animaciones_cabecera',             coalesce(up.animaciones_cabecera, true)
  )
  from sgc.usuarios u
  left join sgc.usuario_preferencias up on up.usuario_id = u.id
  where u.id = auth.uid();
$$;

grant execute on function sgc.mis_preferencias() to authenticated;

create or replace function sgc.set_mi_preferencia(p_clave text, p_valor text)
returns jsonb
language plpgsql
security definer
set search_path = sgc, public
as $$
declare
  v_uid uuid := auth.uid();
  v_arr text[];
begin
  if v_uid is null then
    raise exception 'No autenticado';
  end if;

  insert into sgc.usuario_preferencias(usuario_id) values (v_uid)
    on conflict (usuario_id) do nothing;

  if p_clave = 'idioma' then
    if coalesce(p_valor,'') not in ('es','en','ht') then
      raise exception 'Idioma no soportado' using errcode = '22023';
    end if;
    update sgc.usuarios set idioma = p_valor, updated_at = now() where id = v_uid;
    update sgc.usuario_preferencias
      set idioma = p_valor,
          idioma_elegido_at = coalesce(idioma_elegido_at, now()),
          actualizado_en = now()
      where usuario_id = v_uid;

  elsif p_clave = 'tema' then
    if coalesce(p_valor,'') not in ('claro','oscuro','sistema') then
      raise exception 'Tema no válido' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias set tema = p_valor, actualizado_en = now() where usuario_id = v_uid;

  elsif p_clave = 'densidad' then
    if coalesce(p_valor,'') not in ('compacta','normal','comoda') then
      raise exception 'Densidad no válida' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias set densidad = p_valor, actualizado_en = now() where usuario_id = v_uid;

  elsif p_clave = 'tamano_letra' then
    if coalesce(p_valor,'') not in ('pequena','normal','grande') then
      raise exception 'Tamaño de letra no válido' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias set tamano_letra = p_valor, actualizado_en = now() where usuario_id = v_uid;

  elsif p_clave = 'modulo_inicio' then
    update sgc.usuario_preferencias
      set modulo_inicio = nullif(btrim(coalesce(p_valor,'')), ''), actualizado_en = now()
      where usuario_id = v_uid;

  elsif p_clave = 'compa_flotante' then
    if coalesce(p_valor,'') not in ('true','false') then
      raise exception 'Valor no válido' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias set compa_flotante = (p_valor = 'true'), actualizado_en = now() where usuario_id = v_uid;

  elsif p_clave = 'compa_flotante_recordar_posicion' then
    if coalesce(p_valor,'') not in ('true','false') then
      raise exception 'Valor no válido' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias set compa_flotante_recordar_posicion = (p_valor = 'true'), actualizado_en = now() where usuario_id = v_uid;

  elsif p_clave = 'animaciones_cabecera' then
    if coalesce(p_valor,'') not in ('true','false') then
      raise exception 'Valor no válido' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias set animaciones_cabecera = (p_valor = 'true'), actualizado_en = now() where usuario_id = v_uid;

  elsif p_clave = 'dashboard_ocultos' then
    -- p_valor: arreglo JSON de ids, p. ej. '["hoy_en_vivo","pulso_obras"]' (vacío = todo visible). Lista CERRADA de ids.
    begin
      v_arr := array(select jsonb_array_elements_text(coalesce(nullif(btrim(p_valor), ''), '[]')::jsonb));
    exception when others then
      raise exception 'Valor no válido' using errcode = '22023';
    end;
    if exists (
      select 1 from unnest(v_arr) x
      where x not in ('hoy_en_vivo', 'flujo_pedidos', 'flota_en_vivo', 'pulso_obras', 'flujo_requisicion')
    ) then
      raise exception 'Sección del Dashboard no válida' using errcode = '22023';
    end if;
    update sgc.usuario_preferencias
      set dashboard_ocultos = coalesce((select array_agg(distinct x order by x) from unnest(v_arr) x), '{}'::text[]),
          actualizado_en = now()
      where usuario_id = v_uid;

  else
    raise exception 'Preferencia no reconocida: %', p_clave using errcode = '22023';
  end if;

  return sgc.mis_preferencias();
end;
$$;

grant execute on function sgc.set_mi_preferencia(text, text) to authenticated;

commit;
