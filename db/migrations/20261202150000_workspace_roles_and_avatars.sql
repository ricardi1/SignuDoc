-- Workspace RBAC (Perfis & Alçadas) + User Profile Avatars.
-- Idempotent migration.

-- 1. Workspace Roles table
create table if not exists public.workspace_roles (
  id text primary key,
  workspace_id text not null references public.workspaces(id) on delete cascade,
  slug text not null,
  name text not null,
  description text,
  permissions jsonb not null default '[]'::jsonb,
  is_system boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (workspace_id, slug)
);

create index if not exists idx_workspace_roles_workspace_id
  on public.workspace_roles (workspace_id);

-- 2. Link workspace_members -> workspace_roles
alter table public.workspace_members
  add column if not exists role_id text references public.workspace_roles(id) on delete set null;

create index if not exists idx_workspace_members_role_id
  on public.workspace_members (role_id);

-- 3. Seed 4 default roles for every existing workspace
insert into public.workspace_roles (id, workspace_id, slug, name, description, permissions, is_system)
select
  'wrole_' || w.id || '_admin',
  w.id,
  'admin',
  'Admin da Empresa',
  'Acesso total à empresa, membros, perfis, marca e integrações.',
  '["envelopes.view_all","envelopes.create","envelopes.remind","envelopes.void","envelopes.download","templates.manage","workspace.settings","workspace.members","workspace.developers"]'::jsonb,
  true
from public.workspaces w
on conflict (workspace_id, slug) do nothing;

insert into public.workspace_roles (id, workspace_id, slug, name, description, permissions, is_system)
select
  'wrole_' || w.id || '_manager',
  w.id,
  'manager',
  'Gestor / Secretaria',
  'Gerencia todos os envelopes, lembretes, cancelamentos, downloads e modelos da empresa.',
  '["envelopes.view_all","envelopes.create","envelopes.remind","envelopes.void","envelopes.download","templates.manage"]'::jsonb,
  false
from public.workspaces w
on conflict (workspace_id, slug) do nothing;

insert into public.workspace_roles (id, workspace_id, slug, name, description, permissions, is_system)
select
  'wrole_' || w.id || '_operator',
  w.id,
  'operator',
  'Operador',
  'Cria, envia, reenvia lembretes e baixa os próprios envelopes.',
  '["envelopes.create","envelopes.remind","envelopes.download"]'::jsonb,
  false
from public.workspaces w
on conflict (workspace_id, slug) do nothing;

insert into public.workspace_roles (id, workspace_id, slug, name, description, permissions, is_system)
select
  'wrole_' || w.id || '_auditor',
  w.id,
  'auditor',
  'Auditor (Somente Leitura)',
  'Visualiza todos os envelopes, auditoria e baixa documentos em modo somente leitura.',
  '["envelopes.view_all","envelopes.download"]'::jsonb,
  false
from public.workspaces w
on conflict (workspace_id, slug) do nothing;

-- 4. Backfill existing workspace_members.role_id safely
update public.workspace_members wm
set role_id = wr.id
from public.workspace_roles wr
where wr.workspace_id = wm.workspace_id
  and wm.role_id is null
  and wr.slug = case when wm.role = 'admin' then 'admin' else 'operator' end;

-- 5. User profile avatars
alter table public."user"
  add column if not exists avatar_key text,
  add column if not exists avatar_content_type text,
  add column if not exists avatar_data bytea,
  add column if not exists avatar_updated_at timestamptz;
