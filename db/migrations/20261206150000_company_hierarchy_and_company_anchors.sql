-- Consolidação Entrega 1: Hierarquia Empresa (Company) -> Departamento (Workspace)
-- + RBAC de company_admin + AnchorRules globais e por empresa + API Keys (companyId + workspaceId)

-- ============================================================================
-- 1. Tabela public.companies + seed da Empresa Principal (default)
-- ============================================================================

create table if not exists public.companies (
  id text primary key,
  slug text not null unique,
  name text not null,
  cnpj text,
  external_code text,
  logo_url text,
  sender_name text,
  active boolean not null default true,
  created_at bigint not null default (extract(epoch from now())::bigint),
  updated_at bigint not null default (extract(epoch from now())::bigint)
);

create index if not exists idx_companies_external_code
  on public.companies (external_code)
  where external_code is not null;

insert into public.companies (id, slug, name, active)
values ('cmp_default', 'default', 'Empresa Principal', true)
on conflict (slug) do nothing;

-- ============================================================================
-- 2. Tabela public.company_members (papel company_admin)
-- ============================================================================

create table if not exists public.company_members (
  company_id text not null references public.companies(id) on delete cascade,
  user_id text not null references public."user"(id) on delete cascade,
  role text not null default 'company_admin' check (role in ('company_admin')),
  created_at bigint not null default (extract(epoch from now())::bigint),
  primary key (company_id, user_id)
);

create index if not exists idx_company_members_user_id
  on public.company_members (user_id);

-- ============================================================================
-- 3. Vincular public.workspaces à Empresa (company_id NOT NULL + unique por empresa)
-- ============================================================================

alter table public.workspaces
  add column if not exists company_id text references public.companies(id) on delete cascade;

update public.workspaces
set company_id = (select id from public.companies where slug = 'default' limit 1)
where company_id is null;

alter table public.workspaces
  alter column company_id set not null;

alter table public.workspaces
  drop constraint if exists workspaces_slug_key;

create unique index if not exists idx_workspaces_company_slug
  on public.workspaces (company_id, slug);

create index if not exists idx_workspaces_company_id
  on public.workspaces (company_id);

-- Garante que Educacional e RH existam na Empresa Principal sem duplicar
insert into public.workspaces (id, company_id, name, slug, description, active)
select
  'ws_educacional',
  c.id,
  'Educacional',
  'educacional',
  'Workspace padrão educacional (retrocompatível)',
  true
from public.companies c
where c.slug = 'default'
  and not exists (
    select 1 from public.workspaces w
    where w.company_id = c.id and w.slug = 'educacional'
  );

insert into public.workspaces (id, company_id, name, slug, description, active)
select
  'ws_rh',
  c.id,
  'RH',
  'rh',
  'Workspace isolado para documentos trabalhistas de Recursos Humanos',
  true
from public.companies c
where c.slug = 'default'
  and not exists (
    select 1 from public.workspaces w
    where w.company_id = c.id and w.slug = 'rh'
  );

-- ============================================================================
-- 4. API Keys vinculadas ao par exato company_id + workspace_id
-- ============================================================================

alter table public.api_keys
  add column if not exists company_id text references public.companies(id) on delete cascade;

update public.api_keys ak
set company_id = coalesce(
  (select w.company_id from public.workspaces w where w.id = ak.workspace_id limit 1),
  (select id from public.companies where slug = 'default' limit 1)
)
where ak.company_id is null;

create index if not exists idx_api_keys_company_workspace
  on public.api_keys (company_id, workspace_id);

-- ============================================================================
-- 5. Motor de Âncoras: company_id nullable + índices únicos parciais
-- ============================================================================

alter table public.anchor_rules
  add column if not exists company_id text references public.companies(id) on delete cascade;

-- Migra eventuais regras criadas por workspace para a empresa dona do workspace
update public.anchor_rules ar
set company_id = (
  select w.company_id from public.workspaces w where w.id = ar.workspace_id limit 1
)
where ar.workspace_id is not null
  and ar.company_id is null;

drop index if exists public.idx_anchor_rules_scope_prefix;

create unique index if not exists idx_anchor_rules_global_prefix
  on public.anchor_rules (prefix)
  where company_id is null;

create unique index if not exists idx_anchor_rules_company_prefix
  on public.anchor_rules (company_id, prefix)
  where company_id is not null;

create index if not exists idx_anchor_rules_company_id
  on public.anchor_rules (company_id);

-- Garante os 7 prefixos globais padrão (company_id IS NULL)
insert into public.anchor_rules (
  id, company_id, workspace_id, prefix, field_type, width, height, offset_x, offset_y,
  mask_background, required, active, apply_all_occurrences
)
values
  ('ar_global_ass', null, null, 'ASS', 'signature', 180, 48, 0, 0, true, true, true, false),
  ('ar_global_rub', null, null, 'RUB', 'initials',  72,  32, 0, 0, true, true, true, true),
  ('ar_global_dat', null, null, 'DAT', 'date',      95,  20, 0, 0, true, true, true, false),
  ('ar_global_nom', null, null, 'NOM', 'name',      180, 20, 0, 0, true, true, true, false),
  ('ar_global_cpf', null, null, 'CPF', 'cpf',       110, 20, 0, 0, true, true, true, false),
  ('ar_global_txt', null, null, 'TXT', 'text',      180, 24, 0, 0, true, true, true, false),
  ('ar_global_chk', null, null, 'CHK', 'checkbox',  16,  16, 0, 0, true, false, true, false)
on conflict do nothing;
