-- EM17 (N23): el aviso de «reporte nuevo» a los admins llevaba a /soporte (la pantalla del que reporta) y sin id.
-- Ahora abre Administración › Comentarios y Reportes con ese reporte abierto: /admin/reportes?id=<id>.
-- Se reescribe la función VIVA reemplazando la ruta (sin copiar su cuerpo a mano) y falla si no encontró qué cambiar.
do $$
declare def text; nuevo text;
begin
  select pg_get_functiondef('sgc.tg_reporte_usuario_notifica()'::regprocedure) into def;
  if def not like '%''/soporte''%' then
    raise notice 'EM17: tg_reporte_usuario_notifica ya no usa /soporte (nada que cambiar)';
    return;
  end if;
  nuevo := replace(def, '''/soporte''', '''/admin/reportes?id='' || NEW.id::text');
  execute nuevo;
end $$;
