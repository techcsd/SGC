-- Prueba EK3: movil_chat se acepta, no dispara push de CSD App, y una plataforma inválida sigue rechazada. Todo en transacción con rollback.
begin;
do $$
declare v jsonb; ok boolean := false;
begin
  perform set_config('request.jwt.claims', '{"role":"service_role"}', true);
  perform sgc.registrar_version('movil_chat'::text, '9.9.9'::text, 'prueba'::text, 'Prueba chat'::text, '[{"t":"nuevo","d":"x"}]'::jsonb, null::text);
  if not exists (select 1 from sgc.app_versiones where plataforma='movil_chat' and version='9.9.9') then raise exception 'FALLÓ: no se registró movil_chat'; end if;
  if exists (select 1 from sgc.app_versiones where plataforma='movil_chat' and version='9.9.9' and push_notificada_at is not null) then raise exception 'FALLÓ: movil_chat disparó el push de CSD App'; end if;
  begin
    perform sgc.registrar_version('otra'::text, '9.9.9'::text, 'x'::text, 'x'::text, '[]'::jsonb, null::text);
  exception when others then ok := true; end;
  if not ok then raise exception 'FALLÓ: plataforma inválida aceptada'; end if;
end $$;
rollback;
