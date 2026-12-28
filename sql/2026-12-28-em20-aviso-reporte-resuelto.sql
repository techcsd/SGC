-- EM20 (EM3/EM17): un solo aviso al autor cuando su reporte queda resuelto, lo resuelva una persona o el agente,
-- con el código RP y abriendo ese reporte (/soporte?id=). Antes: a mano no avisaba; el agente avisaba sin código ni id.
create or replace function sgc.tg_reporte_usuario_resuelto()
returns trigger
language plpgsql
security definer
set search_path to 'sgc', 'pg_temp', 'extensions', 'public'
as $$
declare
  v_canales text[]; v_activo boolean;
  v_titulo text := 'Tu reporte ' || NEW.codigo || ' quedó resuelto';
  v_msg text := left(coalesce(NEW.asunto, 'Tu reporte'), 150);
  v_ruta text := '/soporte?id=' || NEW.id::text;
begin
  -- Quien cierra su propio reporte no necesita avisarse.
  if NEW.usuario_id is null or NEW.usuario_id is not distinct from auth.uid() then return NEW; end if;
  select canales, activo into v_canales, v_activo from sgc.notif_tipo where tipo = 'soporte';
  if not coalesce(v_activo, false) then return NEW; end if;

  if 'in_app' = any(v_canales) and sgc.notif_permitida(NEW.usuario_id, 'soporte') then
    insert into sgc.notificaciones (usuario_id, tipo, titulo, mensaje, ruta)
    values (NEW.usuario_id, 'soporte', v_titulo, v_msg, v_ruta);
  end if;
  if 'push' = any(v_canales) then
    perform sgc.send_push(array[NEW.usuario_id], v_titulo, v_msg, jsonb_build_object('tipo', 'soporte', 'ruta', v_ruta));
  end if;
  return NEW;
end $$;

revoke all on function sgc.tg_reporte_usuario_resuelto() from public, anon, authenticated;

drop trigger if exists trg_reporte_usuario_resuelto on sgc.reportes_usuario;
create trigger trg_reporte_usuario_resuelto
  after update of estado on sgc.reportes_usuario
  for each row
  when (NEW.estado = 'resuelto' and OLD.estado is distinct from 'resuelto')
  execute function sgc.tg_reporte_usuario_resuelto();

-- El camino del agente ya no inserta su propio aviso (serían dos). Se reescribe la función VIVA sin copiar su cuerpo.
do $$
declare def text; nuevo text;
begin
  select pg_get_functiondef('sgc.ing_cerrar_lazo_reporte()'::regprocedure) into def;
  if def not like '%Tu reporte ya está resuelto%' then return; end if;
  nuevo := regexp_replace(def,
    'insert into sgc\.notificaciones \(usuario_id, tipo, titulo, mensaje, ruta\)\s+values \(v_rep\.usuario_id, ''info'', ''Tu reporte ya está resuelto''[^;]*;', '');
  if nuevo = def then raise exception 'EM20: no se encontró el aviso viejo en ing_cerrar_lazo_reporte'; end if;
  execute nuevo;
end $$;
