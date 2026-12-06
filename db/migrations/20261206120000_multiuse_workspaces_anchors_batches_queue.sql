-- Entrega 1: Evolução multiuso do SignuDoc
-- 1. Workspaces Educacional (padrão retrocompatível) e RH (isolado LGPD)
-- 2. Motor de Âncoras configurável (public.anchor_rules + signers.anchor_role + fields.mask_background)
-- 3. Lotes (batch_key/batch_label), idempotência por workspace (external_ref) e metadados pesquisáveis (metadata)
-- 4. Fila de disparo controlado via cron (status = 'queued', dispatch_mode, queued_at, dispatch_error)

-- ============================================================================
-- 1. Workspaces (active + Educacional padrão + RH isolado)
-- ============================================================================

alter table public.workspaces
  add column if not exists active boolean not null default true;

do $$
begin
  if exists (select 1 from public.workspaces where slug = 'geral')
     and not exists (select 1 from public.workspaces where slug = 'educacional') then
    update public.workspaces
    set
      slug = 'educacional',
      name = 'Educacional',
      description = 'Workspace padrão educacional (retrocompatível)',
      active = true
    where slug = 'geral';
  end if;
end $$;

insert into public.workspaces (id, name, slug, description, active)
values (
  'ws_educacional',
  'Educacional',
  'educacional',
  'Workspace padrão educacional (retrocompatível)',
  true
)
on conflict (slug) do nothing;

insert into public.workspaces (id, name, slug, description, active)
values (
  'ws_rh',
  'RH',
  'rh',
  'Workspace isolado para documentos trabalhistas de Recursos Humanos',
  true
)
on conflict (slug) do nothing;

-- Garante que administradores globais tenham acesso ao workspace RH e Educacional
insert into public.workspace_members (workspace_id, user_id, role)
select w.id, u.id, 'admin'
from public."user" u
cross join public.workspaces w
where u.role = 'admin'
  and w.slug in ('educacional', 'rh')
on conflict (workspace_id, user_id) do nothing;

-- Backfill retrocompatível: registros legados sem workspace_id apontam para Educacional
update public.envelopes
set workspace_id = (select id from public.workspaces where slug = 'educacional' limit 1)
where workspace_id is null;

update public.templates
set workspace_id = (select id from public.workspaces where slug = 'educacional' limit 1)
where workspace_id is null;

update public.folders
set workspace_id = (select id from public.workspaces where slug = 'educacional' limit 1)
where workspace_id is null;

update public.tags
set workspace_id = (select id from public.workspaces where slug = 'educacional' limit 1)
where workspace_id is null;

update public.public_signing_links
set workspace_id = (select id from public.workspaces where slug = 'educacional' limit 1)
where workspace_id is null;

update public.api_keys
set workspace_id = (select id from public.workspaces where slug = 'educacional' limit 1)
where workspace_id is null;

-- ============================================================================
-- 2. Motor de Âncoras Configurável (public.anchor_rules)
-- ============================================================================

create table if not exists public.anchor_rules (
  id text primary key,
  workspace_id text references public.workspaces(id) on delete cascade,
  prefix text not null,
  field_type text not null
    check (field_type in ('signature', 'initials', 'date', 'name', 'cpf', 'text', 'checkbox')),
  width double precision not null default 180 check (width > 0),
  height double precision not null default 48 check (height > 0),
  offset_x double precision not null default 0,
  offset_y double precision not null default 0,
  mask_background boolean not null default true,
  required boolean not null default true,
  active boolean not null default true,
  apply_all_occurrences boolean not null default false,
  created_at bigint not null default (extract(epoch from now())::bigint),
  updated_at bigint not null default (extract(epoch from now())::bigint)
);

create unique index if not exists idx_anchor_rules_scope_prefix
  on public.anchor_rules (coalesce(workspace_id, '__global__'), prefix);

create index if not exists idx_anchor_rules_workspace_id
  on public.anchor_rules (workspace_id);

-- Seed dos prefixos globais padrão (workspace_id IS NULL)
insert into public.anchor_rules (
  id, workspace_id, prefix, field_type, width, height, offset_x, offset_y,
  mask_background, required, active, apply_all_occurrences
)
values
  ('ar_global_ass', null, 'ASS', 'signature', 180, 48, 0, 0, true, true, true, false),
  ('ar_global_rub', null, 'RUB', 'initials',  72,  32, 0, 0, true, true, true, true),
  ('ar_global_dat', null, 'DAT', 'date',      95,  20, 0, 0, true, true, true, false),
  ('ar_global_nom', null, 'NOM', 'name',      180, 20, 0, 0, true, true, true, false),
  ('ar_global_cpf', null, 'CPF', 'cpf',       110, 20, 0, 0, true, true, true, false),
  ('ar_global_txt', null, 'TXT', 'text',      180, 24, 0, 0, true, true, true, false),
  ('ar_global_chk', null, 'CHK', 'checkbox',  16,  16, 0, 0, true, false, true, false)
on conflict do nothing;

alter table public.signers
  add column if not exists anchor_role text;

alter table public.fields
  add column if not exists mask_background boolean not null default false,
  add column if not exists auto_fill_source text;

-- ============================================================================
-- 3. Lotes, Idempotência por Workspace, Metadados e Fila de Disparo (queued)
-- ============================================================================

alter table public.envelopes
  add column if not exists batch_key text,
  add column if not exists batch_label text,
  add column if not exists external_ref text,
  add column if not exists metadata jsonb not null default '{}'::jsonb,
  add column if not exists dispatch_mode text not null default 'immediate',
  add column if not exists queued_at bigint,
  add column if not exists dispatch_error text,
  add column if not exists dispatch_attempts integer not null default 0;

alter table public.envelopes
  drop constraint if exists envelopes_dispatch_mode_check;

alter table public.envelopes
  add constraint envelopes_dispatch_mode_check
  check (dispatch_mode in ('immediate', 'queued'));

alter table public.envelopes
  drop constraint if exists envelopes_status_check;

alter table public.envelopes
  add constraint envelopes_status_check
  check (status in ('draft', 'queued', 'sent', 'completed', 'declined', 'voided'));

create index if not exists idx_envelopes_workspace_batch_key
  on public.envelopes (workspace_id, batch_key)
  where batch_key is not null;

create unique index if not exists idx_envelopes_workspace_external_ref
  on public.envelopes (workspace_id, external_ref)
  where external_ref is not null;

create index if not exists idx_envelopes_metadata_gin
  on public.envelopes using gin (metadata);

create index if not exists idx_envelopes_queued_dispatch
  on public.envelopes (status, queued_at, created_at)
  where status = 'queued';
