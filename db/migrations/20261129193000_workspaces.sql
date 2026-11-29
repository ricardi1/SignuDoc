-- Stage 9: Multiple Departments / Workspaces with isolated visibility and safe backfill.

create table if not exists public.workspaces (
  id text primary key,
  name text not null,
  slug text not null unique,
  description text,
  created_at bigint not null default (extract(epoch from now())::bigint)
);

create table if not exists public.workspace_members (
  workspace_id text not null references public.workspaces(id) on delete cascade,
  user_id text not null references public."user"(id) on delete cascade,
  role text not null default 'member' check (role in ('admin', 'member')),
  created_at bigint not null default (extract(epoch from now())::bigint),
  primary key (workspace_id, user_id)
);

create index if not exists idx_workspace_members_user_id
  on public.workspace_members (user_id);

alter table public.envelopes
  add column if not exists workspace_id text references public.workspaces(id) on delete set null;

create index if not exists idx_envelopes_workspace_id
  on public.envelopes (workspace_id);

alter table public.templates
  add column if not exists workspace_id text references public.workspaces(id) on delete set null;

create index if not exists idx_templates_workspace_id
  on public.templates (workspace_id);

alter table public.folders
  add column if not exists workspace_id text references public.workspaces(id) on delete set null;

create index if not exists idx_folders_workspace_id
  on public.folders (workspace_id);

alter table public.tags
  add column if not exists workspace_id text references public.workspaces(id) on delete set null;

create index if not exists idx_tags_workspace_id
  on public.tags (workspace_id);

alter table public.public_signing_links
  add column if not exists workspace_id text references public.workspaces(id) on delete set null;

create index if not exists idx_public_signing_links_workspace_id
  on public.public_signing_links (workspace_id);

-- Backfill: ensure default workspace "Geral" (slug "geral") exists.
insert into public.workspaces (id, name, slug, description)
values ('ws_geral', 'Geral', 'geral', 'Departamento padrão do sistema')
on conflict (slug) do nothing;

-- Backfill: assign all existing users to "Geral" (global admins as 'admin', others as 'member').
insert into public.workspace_members (workspace_id, user_id, role)
select
  w.id,
  u.id,
  case when u.role = 'admin' then 'admin' else 'member' end
from public."user" u
cross join (select id from public.workspaces where slug = 'geral' limit 1) w
on conflict (workspace_id, user_id) do nothing;

-- Backfill: point existing records without workspace_id to "Geral".
update public.envelopes
set workspace_id = (select id from public.workspaces where slug = 'geral' limit 1)
where workspace_id is null;

update public.templates
set workspace_id = (select id from public.workspaces where slug = 'geral' limit 1)
where workspace_id is null;

update public.folders
set workspace_id = (select id from public.workspaces where slug = 'geral' limit 1)
where workspace_id is null;

update public.tags
set workspace_id = (select id from public.workspaces where slug = 'geral' limit 1)
where workspace_id is null;

update public.public_signing_links
set workspace_id = (select id from public.workspaces where slug = 'geral' limit 1)
where workspace_id is null;
