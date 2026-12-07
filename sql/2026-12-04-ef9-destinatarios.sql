-- EF9/EF10/EF11 (ronda 04-dic-2026) — correos: solo a quien necesita enterarse + presupuesto diario + uso del día.
-- Contexto (medido en prod, 30 días): 97 % de los correos son «requisición creada» y cada evento salía a ~20 personas
-- (todo usuario con módulo inventario, incluidos 12 ingenieros de campo y la gerencia). El plan gratis de Resend permite 100/día.
--
-- Qué hace (aditivo y reversible; las reglas viven en sgc.notif_regla → se revierten desde Admin › Matriz):
--  1. sgc.es_correo_entregable(): descarta correos que no existen como buzón (.local, qa_, test., usuarios de prueba).
--     Parámetro sgc.parametros['correo_filtro_prueba'] ('true' por defecto; en dev se puede poner 'false').
--  2. destinatarios_notificacion(): en canal email aplica (1) y reglas «solo correo» (tipos email_*) sin tocar in-app/push.
--  3. usuarios_con_modulo() y usuarios_destinatarios_requisicion(): sin no-entregables; la requisición «creada» solo
--     avisa por correo a quien APRUEBA/DESPACHA/COMPRA (los demás la siguen viendo en la app y por push).
--  4. Matriz «necesita enterarse»: reglas global-deny + rol-allow por familia de correo (entrega, flota, soporte, compra).
--  5. Asesor externo (Subadministrador de Softgroup): fuera de los envíos por módulo.
--  6. Presupuesto diario: parámetros + tabla sgc.correo_uso (la escribe la capa única _shared/correo.ts) + correo_uso_hoy().
-- Reversa: sql/_reversa/2026-12-04-ef9-destinatarios.sql

-- ── Parámetros ──────────────────────────────────────────────────────────────
insert into sgc.parametros (clave, valor, descripcion) values
  ('correo_filtro_prueba', 'true',  'EF9: descarta del correo cuentas qa_/.local/test/es_prueba. Poner false solo en dev.'),
  ('correo_tope_diario',   '80',    'EF10: máximo de correos por día (cada destinatario cuenta). El plan gratis de Resend permite 100.'),
  ('version_correo_activo','false', 'EF10: si true, «Publicar versión» también manda correo (solo Tecnología/admin).')
on conflict (clave) do nothing;

-- ── 1. ¿Es un buzón real? ───────────────────────────────────────────────────
create or replace function sgc.es_correo_entregable(p_email text, p_es_prueba boolean default false)
returns boolean
language sql
stable
set search_path to 'sgc', 'pg_temp'
as $function$
  select case
    when p_email is null or btrim(p_email) = '' then false
    when btrim(p_email) !~* '^[^@\s]+@[^@\s]+\.[a-z]{2,}$' then false
    -- Con el filtro apagado (dev) solo se exige que el correo tenga forma válida.
    when coalesce((select valor from sgc.parametros where clave = 'correo_filtro_prueba'), 'true') = 'false' then true
    when coalesce(p_es_prueba, false) then false
    when lower(btrim(p_email)) ~ '\.local$' then false
    when lower(btrim(p_email)) ~ '^(qa|test)[_.]' then false
    when lower(btrim(p_email)) ~ '@(example|test|invalid)\.' then false
    else true
  end;
$function$;
grant execute on function sgc.es_correo_entregable(text, boolean) to authenticated, service_role;

-- ── 2. destinatarios_notificacion: + entregable (solo email) + reglas «solo correo» ────────────────────
create or replace function sgc.destinatarios_notificacion(p_tipo text, p_modulo text default null, p_usuarios uuid[] default null, p_canal text default 'email')
returns table(usuario_id uuid, email text, nombre text, excluido_por text)
language plpgsql
stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
begin
  return query
  with base as (
    select distinct u.id, u.email::text as email, u.nombre::text as nombre, coalesce(u.es_prueba, false) as es_prueba
    from sgc.usuarios u
    where u.activo
      and (
        (p_usuarios is not null and u.id = any(p_usuarios))
        or (p_usuarios is null and p_modulo is not null and exists (
              select 1 from sgc.usuarios_roles ur
              join sgc.roles r on r.id = ur.rol_id
              where ur.usuario_id = u.id
                and (p_modulo = any(r.modulos) or 'admin' = any(r.modulos))))
      )
  ),
  reglas as (
    select b.id,
           (select case
                     when nr.usuario_id is not null then 'regla_usuario'
                     when nr.rol is not null        then 'regla_rol'
                     else 'regla_global'
                   end
              from sgc.notif_regla nr
             where nr.tipo = p_tipo
               and (
                 nr.usuario_id = b.id
                 or (nr.usuario_id is null and nr.rol is null)
                 or (nr.usuario_id is null and nr.rol is not null and exists (
                       select 1 from sgc.usuarios_roles ur
                       join sgc.roles ro on ro.id = ur.rol_id
                       where ur.usuario_id = b.id and ro.codigo = nr.rol))
               )
               and nr.habilitado = false
             order by (nr.usuario_id is not null) desc, (nr.rol is not null) desc
             limit 1) as regla_bloquea
    from base b
  )
  select b.id, b.email, b.nombre,
         case
           when coalesce(sgc.notif_regla_habilitado(b.id, p_tipo), true) = false
             then coalesce(r.regla_bloquea, 'regla_global')
           -- EF9: solo en correo — el buzón debe existir (no .local / qa_ / prueba).
           when p_canal = 'email' and not sgc.es_correo_entregable(b.email, b.es_prueba)
             then 'no_entregable'
           -- EF9: reglas «solo correo» (tipos email_<tipo> y email_<módulo>): no afectan in-app ni push.
           when p_canal = 'email' and (
                  coalesce(sgc.notif_regla_habilitado(b.id, 'email_' || p_tipo), true) = false
               or (p_modulo is not null and coalesce(sgc.notif_regla_habilitado(b.id, 'email_' || p_modulo), true) = false))
             then 'regla_correo'
           -- CA1: las alarmas de chofer solo a operativos de flota.
           when p_tipo in ('alarm-weekly-inspection','alarma-reporte-semanal')
                and not sgc.es_usuario_operativo_flota(b.id)
             then 'no_operativo'
           -- El silencio del usuario cuenta si PUEDE silenciar o si lo fijó un admin.
           when exists (
                  select 1 from sgc.notif_pref_usuario np
                  where np.usuario_id = b.id and np.tipo = p_tipo and np.silenciado
                    and (np.definida_por is not null or sgc.puede_silenciar_notif(b.id, p_tipo)))
             then 'pref_usuario'
           else null
         end as excluido_por
  from base b
  left join reglas r on r.id = b.id;
end;
$function$;

-- ── 3. usuarios_con_modulo y requisición «creada» ───────────────────────────────────────────────────
create or replace function sgc.usuarios_con_modulo(p_modulo text)
returns table(email text, nombre text)
language sql
stable
as $function$
  select distinct u.email, u.nombre
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  where u.activo
    and sgc.es_correo_entregable(u.email, u.es_prueba)
    and (p_modulo = any(r.modulos) or 'admin' = any(r.modulos));
$function$;

-- Quien APRUEBA / DESPACHA / COMPRA (el resto ve la requisición en la app y por push, sin correo):
-- guarda de almacén, logística, coordinación de compras, quien tenga «puede despachar», y admin.
create or replace function sgc.usuarios_destinatarios_requisicion()
returns table(email text, nombre text)
language sql
stable
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select distinct u.email, u.nombre
  from sgc.usuarios u
  where u.activo
    and u.email is not null
    and sgc.es_correo_entregable(u.email, u.es_prueba)
    and (
      coalesce(u.puede_despachar, false)
      or exists (
        select 1 from sgc.usuarios_roles ur
        join sgc.roles r on r.id = ur.rol_id
        where ur.usuario_id = u.id
          and (r.codigo in ('guarda_almacen', 'logistica', 'coord_compras') or 'admin' = any(r.modulos))
      )
    );
$function$;

-- ── 4. Matriz «necesita enterarse»: global-deny + rol-allow (el rol gana al global; usuario gana a rol) ─────
-- Tipos «solo correo» nuevos, visibles y apagables en Admin › Matriz de notificaciones.
insert into sgc.notif_tipo (tipo, etiqueta, descripcion, es_operativa, canales, activo, orden)
select v.tipo, v.etiqueta, v.descripcion, false, array['email']::text[], true, 900
from (values
  ('email_entrega', 'Correo de entregas (conduces)',        'Informativo: quién recibe el CORREO cuando se entrega un conduce. La app y el push no cambian.'),
  ('email_flota',   'Correo de avisos de flota',            'Accionable: quién recibe el CORREO de bloqueos y consumos anormales de flota.'),
  ('email_soporte', 'Correo de reportes de Soporte',        'Accionable: quién recibe el CORREO cuando alguien manda un reporte.'),
  ('email_compras', 'Correo de solicitudes de compra',      'Accionable: quién recibe el CORREO cuando se crea una solicitud de compra. Quien la pidió siempre recibe la respuesta.'),
  ('email_incidente','Correo de incidentes de obra',        'Crítico: quién recibe el CORREO de un incidente o accidente. Sin reglas = el equipo de la obra y admin.')
) as v(tipo, etiqueta, descripcion)
where not exists (select 1 from sgc.notif_tipo t where t.tipo = v.tipo);

-- Entregas (informativo): correo solo a almacén, logística y admin.
-- Flota (accionable): jefes de flota, logística y admin. Soporte (accionable): Tecnología/admin.
-- Solicitudes de compra (accionable): coordinación de compras, logística, asistente administrativa y admin (el solicitante
-- recibe siempre la respuesta: esa ruta no pasa por esta regla).
do $$
declare
  fam record; rol_ok text;
begin
  for fam in
    select * from (values
      ('email_entrega',    array['guarda_almacen','logistica','admin']),
      ('email_flota',      array['jefe_flota','logistica','admin']),
      ('email_soporte',    array['admin','desarrollador']),
      ('email_compras',    array['coord_compras','logistica','asistente_administrativa','admin'])
    ) as t(tipo, roles)
  loop
    if not exists (select 1 from sgc.notif_regla where tipo = fam.tipo and rol is null and usuario_id is null) then
      insert into sgc.notif_regla (tipo, rol, usuario_id, habilitado) values (fam.tipo, null, null, false);
    end if;
    foreach rol_ok in array fam.roles loop
      if not exists (select 1 from sgc.notif_regla where tipo = fam.tipo and rol = rol_ok and usuario_id is null) then
        insert into sgc.notif_regla (tipo, rol, usuario_id, habilitado) values (fam.tipo, rol_ok, null, true);
      end if;
    end loop;
  end loop;
end $$;

-- ── 5. Asesor externo: fuera de los envíos por módulo (solo conserva lo que se le asigne a mano) ────────────
insert into sgc.notif_regla (tipo, rol, usuario_id, habilitado)
select t.tipo, null, u.id, false
from sgc.usuarios u
cross join (values ('email_entrega'), ('email_flota'), ('email_compras'), ('email_incidente')) as t(tipo)
where lower(u.email) = 'amp@softgrouprd.com'
  and not exists (select 1 from sgc.notif_regla r where r.tipo = t.tipo and r.usuario_id = u.id and r.rol is null);

-- ── 6. Uso diario de correo (lo escribe la capa única; cada destinatario cuenta, como en Resend) ───────────
create table if not exists sgc.correo_uso (
  id            uuid primary key default gen_random_uuid(),
  created_at    timestamptz not null default now(),
  proveedor     text not null,
  tipo          text,
  clase         text not null default 'accionable' check (clase in ('critico', 'accionable', 'informativo')),
  destinatarios int not null check (destinatarios > 0)
);
create index if not exists idx_correo_uso_fecha on sgc.correo_uso (created_at desc);
alter table sgc.correo_uso enable row level security;
drop policy if exists correo_uso_read on sgc.correo_uso;
create policy correo_uso_read on sgc.correo_uso for select to authenticated
  using (sgc.is_admin() or sgc.tiene_modulo('tecnologia'));
grant select on sgc.correo_uso to authenticated;
grant all on sgc.correo_uso to service_role;

-- «Hoy» = día calendario de República Dominicana.
create or replace function sgc.correo_uso_hoy()
returns jsonb
language plpgsql
stable
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_ini timestamptz := (date_trunc('day', now() at time zone 'America/Santo_Domingo')) at time zone 'America/Santo_Domingo';
  v_tope int := coalesce(nullif((select valor from sgc.parametros where clave = 'correo_tope_diario'), '')::int, 80);
  v_total int;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('tecnologia') or auth.role() = 'service_role') then
    raise exception 'Sin permiso para ver el uso de correo.';
  end if;
  select coalesce(sum(destinatarios), 0) into v_total from sgc.correo_uso where created_at >= v_ini;
  return jsonb_build_object(
    'tope', v_tope, 'usados', v_total,
    'por_proveedor', coalesce((select jsonb_object_agg(proveedor, n) from (select proveedor, sum(destinatarios)::int n from sgc.correo_uso where created_at >= v_ini group by proveedor) x), '{}'::jsonb),
    'por_tipo', coalesce((select jsonb_object_agg(coalesce(tipo, 'sin_tipo'), n) from (select tipo, sum(destinatarios)::int n from sgc.correo_uso where created_at >= v_ini group by tipo) x), '{}'::jsonb),
    'por_clase', coalesce((select jsonb_object_agg(clase, n) from (select clase, sum(destinatarios)::int n from sgc.correo_uso where created_at >= v_ini group by clase) x), '{}'::jsonb)
  );
end;
$function$;
revoke all on function sgc.correo_uso_hoy() from public, anon;
grant execute on function sgc.correo_uso_hoy() to authenticated, service_role;
