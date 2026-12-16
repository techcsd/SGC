-- EJ6 (ronda 16-dic-2026) — Plantillas legales con autollenado: datos nuevos de la ficha, orden de huecos del Word,
-- categorías nuevas y documentos legales del expediente (generado → por_firmar → firmado).
-- Aditiva: nada se borra ni se renombra.
begin;

-- ── 1) Ficha de personal de obra: fecha de nacimiento (la pide Yonairy para la póliza) y encargado de cuadrilla (Doc 3) ──
alter table sgc.personal_obra add column if not exists fecha_nacimiento date;
alter table sgc.personal_obra add column if not exists maestro_id uuid references sgc.personal_obra(id) on delete set null;
comment on column sgc.personal_obra.fecha_nacimiento is 'EJ6 — la lee la IA de cédula si viene; la necesita el aseguramiento.';
comment on column sgc.personal_obra.maestro_id is 'EJ6 — encargado de cuadrilla (maestro) de esta persona; sus datos llenan el Recibo de descargo maestro.';
-- columnas nuevas: el SELECT de tabla ya lo tiene authenticated (esta tabla no usa permisos por columna), nada que otorgar.

-- ── 2) Plantillas Word: orden de los huecos `____` → variable ('' = se deja la raya tal cual, p. ej. líneas de firma) ──
alter table sgc.plantillas_documento add column if not exists huecos jsonb;
comment on column sgc.plantillas_documento.huecos is 'EJ6 — arreglo ordenado: la clave de variable de cada `____` del .docx original (en orden de aparición). Vacío = se deja la raya.';

-- Categorías nuevas (se amplía el CHECK, no se quita ninguna).
alter table sgc.plantillas_documento drop constraint if exists plantillas_documento_categoria_check;
alter table sgc.plantillas_documento add constraint plantillas_documento_categoria_check
  check (categoria = any (array['contrato','recibo_pago','orden_pago','carta_entrega','acta_incidencia','descargo','otro',
                                'contrato_obra','descargo_csd','descargo_maestro','carta_renuncia']));

-- ── 3) Documentos legales del expediente ─────────────────────────────────────────────────────────
create table if not exists sgc.personal_documentos (
  id               uuid primary key default gen_random_uuid(),
  personal_id      uuid not null references sgc.personal_obra(id) on delete cascade,
  plantilla_id     uuid references sgc.plantillas_documento(id),
  plantilla_version int,
  categoria        text not null check (categoria in ('contrato_obra','descargo_csd','descargo_maestro','carta_renuncia','otro')),
  estado           text not null default 'generado' check (estado in ('generado','por_firmar','firmado','anulado')),
  valores          jsonb not null default '{}'::jsonb,
  docx_path        text,
  pdf_path         text,
  firmado_path     text,
  generado_por     uuid references sgc.usuarios(id),
  generado_at      timestamptz not null default now(),
  firmado_por      uuid references sgc.usuarios(id),
  firmado_at       timestamptz,
  es_prueba        boolean not null default false,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
comment on table sgc.personal_documentos is 'EJ6 — contrato por obra, descargos y carta de renuncia generados desde plantilla Word; la copia firmada se sube como foto/PDF.';
create index if not exists idx_personal_documentos_personal on sgc.personal_documentos (personal_id, categoria, generado_at desc);

alter table sgc.personal_documentos enable row level security;
drop policy if exists personal_documentos_sel on sgc.personal_documentos;
create policy personal_documentos_sel on sgc.personal_documentos for select to authenticated using (
  exists (select 1 from sgc.personal_obra p where p.id = personal_id and sgc.puede_ver_personal_obra(p.proyecto_id))
  or sgc.puede_ver_submodulo('rrhh.aseguramiento')
);
drop policy if exists personal_documentos_ins on sgc.personal_documentos;
create policy personal_documentos_ins on sgc.personal_documentos for insert to authenticated with check (
  exists (select 1 from sgc.personal_obra p where p.id = personal_id and sgc.puede_gestionar_personal_obra(p.proyecto_id))
);
drop policy if exists personal_documentos_upd on sgc.personal_documentos;
create policy personal_documentos_upd on sgc.personal_documentos for update to authenticated using (
  exists (select 1 from sgc.personal_obra p where p.id = personal_id and sgc.puede_gestionar_personal_obra(p.proyecto_id))
) with check (
  exists (select 1 from sgc.personal_obra p where p.id = personal_id and sgc.puede_gestionar_personal_obra(p.proyecto_id))
);
grant select, insert, update on sgc.personal_documentos to authenticated;
grant all on sgc.personal_documentos to service_role;

create or replace function sgc.tg_personal_documentos_tocar() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;
drop trigger if exists trg_personal_documentos_tocar on sgc.personal_documentos;
create trigger trg_personal_documentos_tocar before update on sgc.personal_documentos for each row execute function sgc.tg_personal_documentos_tocar();

-- El bucket de personal solo aceptaba imágenes y PDF: el Word generado (.docx) era rechazado (hallado en la prueba manual).
update storage.buckets set allowed_mime_types = (
  select array(select distinct unnest(coalesce(allowed_mime_types, '{}') || array['application/vnd.openxmlformats-officedocument.wordprocessingml.document']))
) where id = 'personal-obra' and allowed_mime_types is not null;

notify pgrst, 'reload schema';
commit;
